"""Both providers behind one interface, against a fake HTTP server (no real calls)."""

from __future__ import annotations

import asyncio
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Any

import pytest

from app.chat import service as chat_service
from app.llm import gateway
from app.llm.provider import CLAUDE_MODEL, LlmConfig


class FakeApi:
    """Answers each request with the next (status, body) and records what it got."""

    def __init__(self) -> None:
        self.replies: list[tuple[int, Any]] = []
        self.requests: list[tuple[str, dict[str, Any]]] = []
        api = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self) -> None:  # noqa: N802
                body = json.loads(self.rfile.read(int(self.headers["content-length"])))
                api.requests.append((self.path, body))
                status, reply = api.replies.pop(0)
                sse = isinstance(reply, list)
                raw = (
                    "".join(
                        (f"event: {e['type']}\n" if "type" in e else "")
                        + f"data: {json.dumps(e)}\n\n"
                        for e in reply
                    )
                    if sse
                    else json.dumps(reply)
                ).encode()
                self.send_response(status)
                self.send_header(
                    "content-type", "text/event-stream" if sse else "application/json"
                )
                self.send_header("content-length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)

            def log_message(self, *_: Any) -> None:
                pass

        self.server = HTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_port}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()


@pytest.fixture
def api(monkeypatch: pytest.MonkeyPatch):
    fake = FakeApi()
    monkeypatch.setenv("ANTHROPIC_BASE_URL", fake.url)
    yield fake
    fake.server.shutdown()
    fake.server.server_close()


def claude() -> LlmConfig:
    return LlmConfig("claude", CLAUDE_MODEL, "k")


def minimax(api: FakeApi) -> LlmConfig:
    return LlmConfig("minimax", "MiniMax-M2.7", "k", api.url)


def use(monkeypatch: pytest.MonkeyPatch, cfg: LlmConfig) -> None:
    async def active() -> LlmConfig:
        return cfg

    monkeypatch.setattr(gateway, "get_active_llm", active)
    monkeypatch.setattr(chat_service, "get_active_llm", active)


def claude_msg(content: list[dict[str, Any]], stop: str = "end_turn") -> dict[str, Any]:
    return {
        "id": "msg_1", "type": "message", "role": "assistant", "model": CLAUDE_MODEL,
        "content": content, "stop_reason": stop, "stop_sequence": None,
        "usage": {"input_tokens": 1, "output_tokens": 1},
    }  # fmt: skip


def claude_stream(content: list[dict[str, Any]], stop: str) -> list[dict[str, Any]]:
    events: list[dict[str, Any]] = [
        {"type": "message_start", "message": claude_msg([], stop) | {"stop_reason": None}}
    ]
    for i, b in enumerate(content):
        if b["type"] == "text":
            start, deltas = {"type": "text", "text": ""}, [{"type": "text_delta", "text": b["text"]}]
        elif b["type"] == "thinking":
            start = {"type": "thinking", "thinking": "", "signature": ""}
            deltas = [{"type": "signature_delta", "signature": b["signature"]}]
        else:
            start = b | {"input": {}}
            deltas = [{"type": "input_json_delta", "partial_json": json.dumps(b["input"])}]
        events.append({"type": "content_block_start", "index": i, "content_block": start})
        events += [{"type": "content_block_delta", "index": i, "delta": d} for d in deltas]
        events.append({"type": "content_block_stop", "index": i})
    events.append(
        {"type": "message_delta", "delta": {"stop_reason": stop, "stop_sequence": None}, "usage": {"output_tokens": 1}}
    )
    return events + [{"type": "message_stop"}]


TRANSLATION = {"detected_language": "vi", "vn": "changed", "en": "Trash pile"}


def test_translate_with_claude(api: FakeApi, monkeypatch: pytest.MonkeyPatch) -> None:
    use(monkeypatch, claude())
    api.replies = [
        (200, claude_msg([
            {"type": "thinking", "thinking": "", "signature": "s"},
            {"type": "text", "text": json.dumps(TRANSLATION)},
        ]))
    ]  # fmt: skip
    out = asyncio.run(chat_service.translate_text("Đống rác"))
    assert out == {"detected_language": "vi", "vn": "Đống rác", "en": "Trash pile"}
    path, body = api.requests[0]
    assert path.startswith("/v1/messages")
    assert body["model"] == "claude-haiku-5-5"
    assert body["output_config"]["format"]["type"] == "json_schema"
    assert "temperature" not in body


def test_translate_with_minimax(api: FakeApi, monkeypatch: pytest.MonkeyPatch) -> None:
    use(monkeypatch, minimax(api))
    text = "<think>hmm {}</think>" + json.dumps(TRANSLATION)
    api.replies = [(200, {"id": "1", "object": "chat.completion", "created": 1, "model": "m", "choices": [
        {"index": 0, "finish_reason": "stop", "message": {"role": "assistant", "content": text}}]})]  # fmt: skip
    assert asyncio.run(chat_service.translate_text("Đống rác"))["en"] == "Trash pile"
    assert api.requests[0][1]["response_format"] == {"type": "json_object"}


@pytest.mark.parametrize("stop", ["refusal", "max_tokens"])
def test_claude_answer_that_stopped_early_is_an_error(
    api: FakeApi, monkeypatch: pytest.MonkeyPatch, stop: str
) -> None:
    use(monkeypatch, claude())
    api.replies = [(200, claude_msg([{"type": "text", "text": "half"}], stop))]
    with pytest.raises(RuntimeError, match=stop):
        asyncio.run(gateway.complete("s", "u"))


TOOLS = [{"type": "function", "function": {"name": "faq", "description": "d", "parameters": {"type": "object", "properties": {}}}}]


async def _collect(cfg: LlmConfig, messages: list[dict[str, Any]]):
    items = [i async for i in gateway.stream_turn(cfg, messages, TOOLS)]
    return items[:-1], items[-1]


def test_claude_tool_round_sends_its_own_blocks_back(api: FakeApi) -> None:
    api.replies = [
        (200, claude_stream([
            {"type": "thinking", "signature": "sig"},
            {"type": "text", "text": "Để mình xem"},
            {"type": "tool_use", "id": "toolu_1", "name": "faq", "input": {"topic": "reports"}},
            {"type": "tool_use", "id": "toolu_2", "name": "faq", "input": {}},
        ], "tool_use")),
        (200, claude_stream([{"type": "text", "text": "Xong"}], "end_turn")),
    ]  # fmt: skip
    history: list[dict[str, Any]] = [
        {"role": "system", "content": "sys"},
        {"role": "user", "content": "hi"},
    ]
    text, turn = asyncio.run(_collect(claude(), history))
    assert "".join(text) == "Để mình xem" == turn.text
    assert [c["id"] for c in turn.tool_calls] == ["toolu_1", "toolu_2"]
    assert json.loads(turn.tool_calls[0]["function"]["arguments"]) == {"topic": "reports"}

    history.append(turn.message)
    history += [{"role": "tool", "tool_call_id": i, "content": "r"} for i in ("toolu_1", "toolu_2")]
    text, turn = asyncio.run(_collect(claude(), history))
    assert text == ["Xong"] and turn.tool_calls == []
    sent = api.requests[1][1]
    assert sent["system"] == "sys"
    assert [m["role"] for m in sent["messages"]] == ["user", "assistant", "user"]
    assert sent["messages"][1]["content"][0]["signature"] == "sig"
    assert [b["tool_use_id"] for b in sent["messages"][2]["content"]] == ["toolu_1", "toolu_2"]


def test_claude_does_not_run_a_tool_call_cut_off_by_max_tokens(api: FakeApi) -> None:
    api.replies = [(200, claude_stream([{"type": "tool_use", "id": "t", "name": "faq", "input": {}}], "max_tokens"))]
    _, turn = asyncio.run(_collect(claude(), [{"role": "user", "content": "hi"}]))
    assert turn.tool_calls == []


def test_minimax_stream_hides_thinking_and_joins_tool_arguments(api: FakeApi) -> None:
    def chunk(delta: dict[str, Any], finish: Any = None) -> dict[str, Any]:
        return {"id": "1", "object": "chat.completion.chunk", "created": 1, "model": "m",
                "choices": [{"index": 0, "delta": delta, "finish_reason": finish}]}  # fmt: skip

    api.replies = [(200, [
        chunk({"content": "<think>secret</think>Chào"}),
        chunk({"tool_calls": [{"index": 0, "id": "c1", "type": "function", "function": {"name": "faq", "arguments": '{"a"'}}]}),
        chunk({"tool_calls": [{"index": 0, "function": {"arguments": ":1}"}}]}),
        chunk({}, "tool_calls"),
    ])]  # fmt: skip
    text, turn = asyncio.run(_collect(minimax(api), [{"role": "user", "content": "hi"}]))
    assert "".join(text) == "Chào"
    assert turn.tool_calls[0]["function"] == {"name": "faq", "arguments": '{"a":1}'}
    assert turn.message["tool_calls"] == turn.tool_calls


def test_history_saved_by_minimax_is_readable_by_claude() -> None:
    call = {"type": "function", "function": {"name": "faq", "arguments": "{}"}}
    _, out = gateway.to_claude_messages([
        {"role": "system", "content": "s"},
        {"role": "user", "content": [
            {"type": "text", "text": "ảnh"},
            {"type": "image_url", "image_url": {"url": "https://x/y.jpg"}}]},
        {"role": "assistant", "content": None, "tool_calls": [call | {"id": "a"}, call | {"id": "lost"}]},
        {"role": "tool", "tool_call_id": "a", "content": "r"},
        {"role": "assistant"},
        {"role": "user", "content": "tiếp"},
    ])  # fmt: skip
    assert [m["role"] for m in out] == ["user", "assistant", "user", "user"]
    assert out[0]["content"][1]["source"] == {"type": "url", "url": "https://x/y.jpg"}
    # The chat was closed while "lost" was running: Claude rejects a call with no result.
    assert [b["id"] for b in out[1]["content"]] == ["a"]


@pytest.mark.parametrize(
    ("status", "message", "code"),
    [
        (401, "bad key", "invalid_key"),
        (402, "insufficient balance (1008)", "no_credit"),
        (400, "Your credit balance is too low to access the API", "no_credit"),
        (429, "slow down", "rate_limited"),
        (529, "overloaded", "unavailable"),
        (400, "bad request", "error"),
    ],
)
@pytest.mark.parametrize("provider", ["claude", "minimax"])
def test_check_provider_explains_failures(
    api: FakeApi, provider: str, status: int, message: str, code: str
) -> None:
    api.replies = [(status, {"type": "error", "error": {"type": "x", "message": message}})]
    cfg = claude() if provider == "claude" else minimax(api)
    assert asyncio.run(gateway.check_provider(cfg)) == code
