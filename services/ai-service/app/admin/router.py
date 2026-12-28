from __future__ import annotations

import re
from collections.abc import Callable
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.routing import APIRoute
from pydantic import BaseModel, field_validator

from app.auth import require_admin
from app.llm import gateway, settings_store
from app.llm.provider import LlmNotConfigured, Provider


class _NoInputEchoRoute(APIRoute):
    """FastAPI's 422 body repeats the submitted value, which here can be an API key."""

    def get_route_handler(self) -> Callable[[Request], Any]:
        handler = super().get_route_handler()

        async def wrapped(request: Request) -> Any:
            try:
                return await handler(request)
            except RequestValidationError as e:
                detail = [{k: err[k] for k in ("type", "loc", "msg")} for err in e.errors()]
                raise HTTPException(status_code=422, detail=detail) from None

        return wrapped


router = APIRouter(
    tags=["admin"],
    route_class=_NoInputEchoRoute,
    dependencies=[Depends(require_admin)],
)


class KeyBody(BaseModel):
    api_key: str

    @field_validator("api_key")
    @classmethod
    def _check(cls, value: str) -> str:
        value = value.strip()
        # Visible ASCII only: the key goes into an HTTP header.
        if not re.fullmatch(r"[!-~]{1,512}", value):
            raise ValueError("must be 1-512 visible ASCII characters without spaces")
        return value


class ActiveBody(BaseModel):
    provider: Provider


@router.get("")
@router.get("/", include_in_schema=False)  # api-gateway adds the trailing slash
async def get_settings() -> dict[str, Any]:
    return await settings_store.describe()


@router.put("/providers/{provider}/key")
async def put_key(
    provider: Provider, body: KeyBody, user_id: Annotated[str, Depends(require_admin)]
) -> dict[str, Any]:
    try:
        await settings_store.save_key(provider, body.api_key, user_id)
    except settings_store.EncryptionNotReady as e:
        raise HTTPException(status_code=503, detail=str(e)) from e
    return await settings_store.describe()


@router.delete("/providers/{provider}/key")
async def delete_key(provider: Provider) -> dict[str, Any]:
    try:
        await settings_store.delete_key(provider)
    except LlmNotConfigured as e:
        raise HTTPException(
            status_code=409,
            detail="This provider is active and would have no key; switch provider first",
        ) from e
    return await settings_store.describe()


@router.post("/providers/{provider}/test")
async def test_provider(provider: Provider) -> dict[str, Any]:
    try:
        cfg = await settings_store.get_llm(provider)
    except LlmNotConfigured:
        return {"ok": False, "code": "not_configured"}
    code = await gateway.check_provider(cfg)
    return {"ok": code == "ok", "code": code}


@router.put("/active")
async def put_active(body: ActiveBody) -> dict[str, Any]:
    try:
        await settings_store.set_active(body.provider)
    except LlmNotConfigured as e:
        raise HTTPException(status_code=409, detail=str(e)) from e
    return await settings_store.describe()
