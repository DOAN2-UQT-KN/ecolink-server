"""Active LLM provider and the providers' API keys, set from the admin page."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert

from app.config import settings
from app.db.models import AiActiveProvider, AiProviderKey
from app.db.session import SessionLocal
from app.llm.provider import (
    CLAUDE_MODEL,
    PROVIDERS,
    LlmConfig,
    LlmNotConfigured,
    Provider,
)

_LABELS: dict[Provider, str] = {"minimax": "MiniMax", "claude": "Claude"}


class EncryptionNotReady(RuntimeError):
    """AI_SETTINGS_ENCRYPTION_KEY is missing or not a Fernet key."""


def _fernet() -> Optional[Fernet]:
    try:
        return Fernet(settings.ai_settings_encryption_key.strip())
    except ValueError:
        return None


def _env_key(provider: Provider) -> str:
    return settings.openai_api_key.strip() if provider == "minimax" else ""


def _model(provider: Provider) -> str:
    return CLAUDE_MODEL if provider == "claude" else settings.openai_chat_model


def _build_config(provider: Provider, row: Optional[AiProviderKey]) -> LlmConfig:
    if row is None:
        api_key = _env_key(provider)
        if not api_key:
            raise LlmNotConfigured(f"{_LABELS[provider]} has no API key")
    else:
        fernet = _fernet()
        try:
            if fernet is None:
                raise InvalidToken
            api_key = fernet.decrypt(row.encrypted_key).decode()
        except InvalidToken:
            raise LlmNotConfigured(
                f"The saved {_LABELS[provider]} API key cannot be decrypted; enter it again"
            ) from None
    return LlmConfig(
        provider=provider,
        model=_model(provider),
        api_key=api_key,
        base_url=(settings.openai_base_url or None) if provider == "minimax" else None,
    )


async def _get_active_provider() -> Provider:
    async with SessionLocal() as session:
        row = await session.get(AiActiveProvider, 1)
    return row.provider if row else "minimax"


async def get_llm(provider: Provider) -> LlmConfig:
    async with SessionLocal() as session:
        row = await session.get(AiProviderKey, provider)
    return _build_config(provider, row)


async def get_active_llm() -> LlmConfig:
    return await get_llm(await _get_active_provider())


async def describe() -> dict[str, Any]:
    """Settings for the admin page; never contains a key."""
    async with SessionLocal() as session:
        rows = {r.provider: r for r in await session.scalars(select(AiProviderKey))}
    providers = []
    for provider in PROVIDERS:
        row = rows.get(provider)
        try:
            _build_config(provider, row)
            configured = True
        except LlmNotConfigured:
            configured = False
        providers.append(
            {
                "id": provider,
                "model": _model(provider),
                "configured": configured,
                "key_last4": row.key_last4 if row else None,
                "key_source": "admin" if row else "server" if configured else None,
                "updated_at": row.updated_at if row else None,
            }
        )
    return {
        "active_provider": await _get_active_provider(),
        "encryption_ready": _fernet() is not None,
        "providers": providers,
    }


async def save_key(provider: Provider, api_key: str, user_id: str) -> None:
    fernet = _fernet()
    if fernet is None:
        raise EncryptionNotReady(
            "AI_SETTINGS_ENCRYPTION_KEY is missing or invalid on the server; the key was not saved"
        )
    values = {
        "encrypted_key": fernet.encrypt(api_key.encode()).decode(),
        "key_last4": api_key[-4:] if len(api_key) >= 12 else None,
        "updated_at": datetime.now(timezone.utc),
        "updated_by": user_id,
    }
    stmt = insert(AiProviderKey).values(provider=provider, **values)
    async with SessionLocal.begin() as session:
        await session.execute(
            stmt.on_conflict_do_update(index_elements=["provider"], set_=values)
        )


async def delete_key(provider: Provider) -> None:
    """Raises LlmNotConfigured if the active provider would be left without a key."""
    if provider == await _get_active_provider():
        _build_config(provider, None)
    async with SessionLocal.begin() as session:
        await session.execute(
            delete(AiProviderKey).where(AiProviderKey.provider == provider)
        )


async def set_active(provider: Provider) -> None:
    """Raises LlmNotConfigured if the provider has no usable key."""
    await get_llm(provider)
    stmt = insert(AiActiveProvider).values(id=1, provider=provider)
    async with SessionLocal.begin() as session:
        await session.execute(
            stmt.on_conflict_do_update(
                index_elements=["id"], set_={"provider": provider}
            )
        )
