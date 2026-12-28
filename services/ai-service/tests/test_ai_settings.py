"""Admin AI settings. The DB tests need a real Postgres and are skipped without TEST_DATABASE_URL
(see test_duplicate_check_corpus_db.py)."""

from __future__ import annotations

import asyncio
import os

import jwt
import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.config import settings
from app.db.models import AiActiveProvider, AiProviderKey, Base
from app.llm import gateway, settings_store
from app.llm.provider import CLAUDE_MODEL, LlmNotConfigured
from app.main import app

URL = os.getenv("TEST_DATABASE_URL")
BASE = "/api/v1/admin/ai-settings"
SECRET = "test-jwt-secret-that-is-long-enough-for-hs256"
KEY = "sk-ant-test-0123456789-WXYZ"
ENV_KEY = "env-minimax-key-0123456789"


def _headers(**claims: str) -> dict[str, str]:
    token = jwt.encode({"userId": "u-1", **claims}, SECRET, algorithm="HS256")
    return {"Authorization": f"Bearer {token}"}


ADMIN = _headers(role="ADMIN")


@pytest.fixture(autouse=True)
def _settings(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "jwt_secret", SECRET)
    monkeypatch.setattr(settings, "openai_api_key", ENV_KEY)
    monkeypatch.setattr(settings, "openai_base_url", "https://minimax.test/v1")
    monkeypatch.setattr(settings, "openai_chat_model", "MiniMax-Test")
    monkeypatch.setattr(settings, "ai_settings_encryption_key", Fernet.generate_key().decode())


@pytest.fixture
def client() -> TestClient:
    return TestClient(app, headers=ADMIN, follow_redirects=False)


@pytest.fixture
def db(monkeypatch: pytest.MonkeyPatch):
    """Empty tables; returns a function that runs one SQL statement."""
    if not URL:
        pytest.skip("TEST_DATABASE_URL not set")
    engine = create_async_engine(URL, poolclass=NullPool)
    tables = [AiProviderKey.__table__, AiActiveProvider.__table__]

    async def reset() -> None:
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all, tables=tables)
            await conn.run_sync(Base.metadata.create_all, tables=tables)

    async def run(sql: str):
        async with engine.begin() as conn:
            return (await conn.execute(text(sql))).all()

    asyncio.run(reset())
    monkeypatch.setattr(settings_store, "SessionLocal", async_sessionmaker(engine, expire_on_commit=False))
    return lambda sql: asyncio.run(run(sql))


def _provider(body: dict, provider: str) -> dict:
    return next(p for p in body["providers"] if p["id"] == provider)


def _save(client: TestClient, provider: str = "claude", key: str = KEY):
    return client.put(f"{BASE}/providers/{provider}/key", json={"api_key": key})


ROUTES = [
    ("GET", "", None),
    ("PUT", "/providers/claude/key", {"api_key": KEY}),
    ("DELETE", "/providers/claude/key", None),
    ("POST", "/providers/claude/test", None),
    ("PUT", "/active", {"provider": "claude"}),
]


@pytest.mark.parametrize("method,path,body", ROUTES)
def test_every_route_is_admin_only(method: str, path: str, body: dict | None) -> None:
    anonymous = TestClient(app)
    other_secret = jwt.encode({"userId": "u-1", "role": "ADMIN"}, "x" * 40, algorithm="HS256")
    cases = [
        ({}, 401),
        ({"Authorization": f"Bearer {other_secret}"}, 401),
        (_headers(role="USER"), 403),
        (_headers(role="SUPER_ADMIN"), 403),
        (_headers(), 403),
    ]
    for headers, status in cases:
        res = anonymous.request(method, BASE + path, json=body, headers=headers)
        assert res.status_code == status
        assert KEY not in res.text


@pytest.mark.parametrize("body", [
    {"api_key": f"{KEY} {KEY}"},
    {"api_key": KEY * 40},
    {"api_key": f"{KEY}\u201d"},
    {"api_key": "   "},
    {"api_key": [KEY]},
    {"apiKey": KEY},
    [KEY],
    KEY,
])
def test_validation_error_does_not_echo_the_key(client: TestClient, body: object) -> None:
    res = client.put(f"{BASE}/providers/claude/key", json=body)
    assert res.status_code == 422
    assert KEY not in res.text


def test_malformed_json_and_unknown_provider_do_not_echo_the_key(client: TestClient) -> None:
    res = client.put(f"{BASE}/providers/claude/key", content=f'{{"api_key": "{KEY}"',
                     headers={"Content-Type": "application/json"})
    assert res.status_code == 422 and KEY not in res.text
    res = _save(client, "openai")
    assert res.status_code == 422 and KEY not in res.text


def test_defaults_to_minimax_with_the_env_key(client: TestClient, db) -> None:
    for path in (BASE, BASE + "/"):  # the api-gateway sends the second form
        for role in ("ADMIN", "admin"):
            res = client.get(path, headers=_headers(role=role))
            assert res.status_code == 200
    assert res.json() == {
        "active_provider": "minimax",
        "encryption_ready": True,
        "providers": [
            {"id": "minimax", "model": "MiniMax-Test", "configured": True,
             "key_last4": None, "key_source": "server", "updated_at": None},
            {"id": "claude", "model": CLAUDE_MODEL, "configured": False,
             "key_last4": None, "key_source": None, "updated_at": None},
        ],
    }
    assert ENV_KEY not in res.text
    cfg = asyncio.run(settings_store.get_active_llm())
    assert (cfg.provider, cfg.api_key, cfg.base_url) == ("minimax", ENV_KEY, "https://minimax.test/v1")


def test_saved_key_is_encrypted_and_only_last4_is_returned(client: TestClient, db) -> None:
    res = _save(client, key=f"  {KEY}\n")
    assert res.status_code == 200 and KEY not in res.text
    claude = _provider(res.json(), "claude")
    assert claude["configured"] is True and claude["updated_at"]
    assert (claude["key_last4"], claude["key_source"]) == ("WXYZ", "admin")

    [row] = db("SELECT * FROM ai_provider_keys")
    assert KEY not in str(row)
    assert row.updated_by == "u-1"
    cfg = asyncio.run(settings_store.get_llm("claude"))
    assert (cfg.api_key, cfg.model, cfg.base_url) == (KEY, CLAUDE_MODEL, None)
    assert KEY not in repr(cfg)

    _save(client, key="replacement-key-9876")
    assert asyncio.run(settings_store.get_llm("claude")).api_key == "replacement-key-9876"

    res = _save(client, key="abcd")
    assert _provider(res.json(), "claude")["key_last4"] is None


def test_admin_key_wins_over_env_and_delete_returns_to_env(client: TestClient, db) -> None:
    _save(client, "minimax")
    assert asyncio.run(settings_store.get_active_llm()).api_key == KEY
    res = client.delete(f"{BASE}/providers/minimax/key")
    assert res.status_code == 200
    assert _provider(res.json(), "minimax")["key_source"] == "server"
    assert asyncio.run(settings_store.get_active_llm()).api_key == ENV_KEY


@pytest.mark.parametrize("bad", ["", "not-a-fernet-key"])
def test_without_encryption_key_saving_is_refused_and_the_rest_works(
    client: TestClient, db, monkeypatch: pytest.MonkeyPatch, bad: str
) -> None:
    monkeypatch.setattr(settings, "ai_settings_encryption_key", bad)
    res = _save(client)
    assert res.status_code == 503 and KEY not in res.text
    assert db("SELECT * FROM ai_provider_keys") == []
    res = client.get(BASE)
    assert res.status_code == 200 and res.json()["encryption_ready"] is False
    assert asyncio.run(settings_store.get_active_llm()).api_key == ENV_KEY


def test_undecryptable_key_must_be_entered_again(
    client: TestClient, db, monkeypatch: pytest.MonkeyPatch
) -> None:
    _save(client, "minimax")
    monkeypatch.setattr(settings, "ai_settings_encryption_key", Fernet.generate_key().decode())
    with pytest.raises(LlmNotConfigured, match="MiniMax.*enter it again"):  # no fallback to env
        asyncio.run(settings_store.get_active_llm())
    minimax = _provider(client.get(BASE).json(), "minimax")
    assert (minimax["configured"], minimax["key_source"]) == (False, "admin")
    assert client.put(f"{BASE}/active", json={"provider": "minimax"}).status_code == 409
    _save(client, "minimax")
    assert asyncio.run(settings_store.get_active_llm()).api_key == KEY


def test_switching_and_conflicts(client: TestClient, db, monkeypatch: pytest.MonkeyPatch) -> None:
    res = client.put(f"{BASE}/active", json={"provider": "claude"})
    assert res.status_code == 409 and "Claude" in res.json()["detail"]

    _save(client)
    res = client.put(f"{BASE}/active", json={"provider": "claude"})
    assert res.status_code == 200 and res.json()["active_provider"] == "claude"
    assert asyncio.run(settings_store.get_active_llm()).api_key == KEY

    assert client.delete(f"{BASE}/providers/claude/key").status_code == 409
    assert asyncio.run(settings_store.get_active_llm()).api_key == KEY

    res = client.put(f"{BASE}/active", json={"provider": "minimax"})
    assert res.json()["active_provider"] == "minimax"
    assert len(db("SELECT * FROM ai_active_provider")) == 1
    res = client.delete(f"{BASE}/providers/claude/key")
    assert res.status_code == 200 and _provider(res.json(), "claude")["configured"] is False

    _save(client, "minimax")
    monkeypatch.setattr(settings, "openai_api_key", "")
    assert client.delete(f"{BASE}/providers/minimax/key").status_code == 409


def test_provider_check(client: TestClient, db, monkeypatch: pytest.MonkeyPatch) -> None:
    seen = []
    result = "ok"

    async def fake_check(cfg) -> str:
        seen.append((cfg.provider, cfg.api_key))
        return result

    monkeypatch.setattr(gateway, "check_provider", fake_check)
    url = f"{BASE}/providers/claude/test"
    assert client.post(url).json() == {"ok": False, "code": "not_configured"}
    assert seen == []
    _save(client)
    assert client.post(url).json() == {"ok": True, "code": "ok"}
    assert seen == [("claude", KEY)]
    result = "invalid_key"
    assert client.post(url).json() == {"ok": False, "code": "invalid_key"}
