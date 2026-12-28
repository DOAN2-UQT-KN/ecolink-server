"""One interface over the two LLM providers.

Conversation history is stored and passed around in the OpenAI message format
(MiniMax speaks it natively); it is converted here when Claude is active.
"""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any, Optional, Union

import anthropic
import openai

from app.chat.thinking_strip import ThinkingStreamFilter, strip_thinking
from app.llm.provider import LlmConfig
from app.llm.settings_store import get_active_llm

# Thinking counts toward the cap, so keep it well above the longest answer.
_CLAUDE_MAX_TOKENS = 16000
_CLAUDE_EFFORT = "low"


@dataclass
class AssistantTurn:
    """Yielded last by `stream_turn`. Append `message` to the history as is."""

    text: Optional[str]
    tool_calls: list[dict[str, Any]] = field(default_factory=list)
    message: dict[str, Any] = field(default_factory=dict)


def _openai_client(cfg: LlmConfig, **kwargs: Any) -> openai.AsyncOpenAI:
    return openai.AsyncOpenAI(api_key=cfg.api_key, base_url=cfg.base_url, **kwargs)


async def complete(
    system: str,
    user: str,
    *,
    json_schema: Optional[dict[str, Any]] = None,
    temperature: Optional[float] = None,
) -> str:
    """One question, one answer. `temperature` is MiniMax-only: Claude rejects it."""
    cfg = await get_active_llm()
    if cfg.provider == "claude":
        output_config: dict[str, Any] = {"effort": _CLAUDE_EFFORT}
        if json_schema:
            output_config["format"] = {"type": "json_schema", "schema": json_schema}
        async with anthropic.AsyncAnthropic(api_key=cfg.api_key) as client:
            msg = await client.messages.create(
                model=cfg.model,
                max_tokens=_CLAUDE_MAX_TOKENS,
                system=system,
                messages=[{"role": "user", "content": user}],
                output_config=output_config,  # type: ignore[arg-type]
            )
        if msg.stop_reason != "end_turn":
            raise RuntimeError(f"Claude stopped early: {msg.stop_reason}")
        return "".join(b.text for b in msg.content if b.type == "text").strip()

    kwargs: dict[str, Any] = {}
    if json_schema:
        kwargs["response_format"] = {"type": "json_object"}
    if temperature is not None:
        kwargs["temperature"] = temperature
    async with _openai_client(cfg) as client:
        resp = await client.chat.completions.create(
            model=cfg.model,
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            **kwargs,
        )
    return strip_thinking((resp.choices[0].message.content or "").strip())


def stream_turn(
    cfg: LlmConfig, messages: list[dict[str, Any]], tools: list[dict[str, Any]]
) -> AsyncIterator[Union[str, AssistantTurn]]:
    """Yield text as it arrives, then one `AssistantTurn`."""
    if cfg.provider == "claude":
        return _stream_claude(cfg, messages, tools)
    return _stream_openai(cfg, messages, tools)


async def _stream_openai(
    cfg: LlmConfig, messages: list[dict[str, Any]], tools: list[dict[str, Any]]
) -> AsyncIterator[Union[str, AssistantTurn]]:
    kwargs: dict[str, Any] = {"tools": tools} if tools else {}
    acc: dict[int, dict[str, Any]] = {}
    content_buf: list[str] = []
    think_filter = ThinkingStreamFilter()
    finish_reason: Optional[str] = None

    async with _openai_client(cfg) as client:
        stream = await client.chat.completions.create(
            model=cfg.model,
            messages=messages,  # type: ignore[arg-type]
            stream=True,
            **kwargs,
        )
        async for chunk in stream:
            ch = chunk.choices[0]
            if ch.finish_reason:
                finish_reason = ch.finish_reason
            delta = ch.delta
            if delta and delta.content:
                content_buf.append(delta.content)
                filtered = think_filter.feed(delta.content)
                if filtered:
                    yield filtered
            if delta and delta.tool_calls:
                for tc in delta.tool_calls:
                    slot = acc.setdefault(
                        tc.index,
                        {
                            "id": "",
                            "type": "function",
                            "function": {"name": "", "arguments": ""},
                        },
                    )
                    if tc.id:
                        slot["id"] = tc.id
                    if tc.function:
                        if tc.function.name:
                            slot["function"]["name"] = tc.function.name
                        if tc.function.arguments:
                            slot["function"]["arguments"] += tc.function.arguments

    tail = think_filter.flush()
    if tail:
        yield tail

    text = strip_thinking("".join(content_buf)) or None
    calls = [acc[i] for i in sorted(acc) if acc[i]["id"]]
    if finish_reason != "tool_calls":
        calls = []
    message: dict[str, Any] = {"role": "assistant", "content": text}
    if calls:
        message["tool_calls"] = calls
    yield AssistantTurn(text=text, tool_calls=calls, message=message)


async def _stream_claude(
    cfg: LlmConfig, messages: list[dict[str, Any]], tools: list[dict[str, Any]]
) -> AsyncIterator[Union[str, AssistantTurn]]:
    system, claude_messages = to_claude_messages(messages)
    kwargs: dict[str, Any] = {}
    if tools:
        kwargs["tools"] = [
            {
                "name": t["function"]["name"],
                "description": t["function"]["description"],
                "input_schema": t["function"]["parameters"],
            }
            for t in tools
        ]
    async with anthropic.AsyncAnthropic(api_key=cfg.api_key) as client:
        async with client.messages.stream(
            model=cfg.model,
            max_tokens=_CLAUDE_MAX_TOKENS,
            system=system,
            messages=claude_messages,  # type: ignore[arg-type]
            output_config={"effort": _CLAUDE_EFFORT},
            **kwargs,
        ) as stream:
            async for piece in stream.text_stream:
                yield piece
            final = await stream.get_final_message()

    if final.stop_reason not in ("end_turn", "tool_use", "max_tokens"):
        raise RuntimeError(f"Claude stopped early: {final.stop_reason}")

    text = "".join(b.text for b in final.content if b.type == "text").strip() or None
    # A tool input cut off by max_tokens still parses, so only run complete ones.
    calls = [
        {
            "id": b.id,
            "type": "function",
            "function": {
                "name": b.name,
                "arguments": json.dumps(b.input, ensure_ascii=False),
            },
        }
        for b in final.content
        if b.type == "tool_use" and final.stop_reason == "tool_use"
    ]
    yield AssistantTurn(
        text=text,
        tool_calls=calls,
        # Within a turn Claude needs its own blocks back unchanged (signed thinking).
        message={"role": "assistant", "claude_content": final.content},
    )


def to_claude_messages(
    messages: list[dict[str, Any]],
) -> tuple[str, list[dict[str, Any]]]:
    """OpenAI-format history -> (system, Claude messages)."""
    system = ""
    out: list[dict[str, Any]] = []
    # Claude rejects a tool call without a result, which is what a chat closed
    # while a tool was running leaves in the database.
    answered = {m["tool_call_id"] for m in messages if m["role"] == "tool"}
    known: set[str] = set()

    for m in messages:
        role = m["role"]
        if role == "system":
            system = m["content"]
        elif role == "user":
            out.append({"role": "user", "content": _user_content(m["content"])})
        elif role == "assistant":
            if "claude_content" in m:
                blocks = m["claude_content"]
                known.update(b.id for b in blocks if b.type == "tool_use")
            else:
                blocks = []
                if m.get("content"):
                    blocks.append({"type": "text", "text": m["content"]})
                for call in m.get("tool_calls") or []:
                    if call["id"] not in answered:
                        continue
                    known.add(call["id"])
                    blocks.append(
                        {
                            "type": "tool_use",
                            "id": call["id"],
                            "name": call["function"]["name"],
                            "input": _tool_input(call["function"]["arguments"]),
                        }
                    )
            if blocks:
                out.append({"role": "assistant", "content": blocks})
        elif role == "tool" and m["tool_call_id"] in known:
            result = {
                "type": "tool_result",
                "tool_use_id": m["tool_call_id"],
                "content": m["content"],
            }
            # Results of parallel calls must share one user message.
            if out[-1]["role"] == "user":
                out[-1]["content"].append(result)
            else:
                out.append({"role": "user", "content": [result]})
    return system, out


def _user_content(content: Union[str, list[dict[str, Any]]]) -> list[dict[str, Any]]:
    if isinstance(content, str):
        return [{"type": "text", "text": content}]
    return [
        {"type": "image", "source": {"type": "url", "url": p["image_url"]["url"]}}
        if p["type"] == "image_url"
        else p
        for p in content
    ]


def _tool_input(arguments: str) -> dict[str, Any]:
    try:
        parsed = json.loads(arguments or "{}")
    except json.JSONDecodeError:
        return {}
    return parsed if isinstance(parsed, dict) else {}


def error_code(e: Exception) -> str:
    """Why a provider call failed, as a code the admin page can translate."""
    if isinstance(e, (openai.APIConnectionError, anthropic.APIConnectionError)):
        return "unavailable"
    if not isinstance(e, (openai.APIStatusError, anthropic.APIStatusError)):
        return "error"
    status = e.status_code
    # Claude reports an empty balance as a 400 with this text.
    if status == 402 or "credit balance is too low" in str(e):
        return "no_credit"
    if status in (401, 403):
        return "invalid_key"
    if status == 429:
        return "rate_limited"
    return "unavailable" if status >= 500 else "error"


async def check_provider(cfg: LlmConfig) -> str:
    """Make one tiny real call; the only way to notice an empty balance."""
    prompt: list[Any] = [{"role": "user", "content": "Reply with OK."}]
    try:
        if cfg.provider == "claude":
            async with anthropic.AsyncAnthropic(
                api_key=cfg.api_key, timeout=20, max_retries=0
            ) as client:
                await client.messages.create(
                    model=cfg.model,
                    max_tokens=1024,
                    messages=prompt,
                    output_config={"effort": _CLAUDE_EFFORT},
                )
        else:
            async with _openai_client(cfg, timeout=20, max_retries=0) as client:
                await client.chat.completions.create(
                    model=cfg.model, max_tokens=16, messages=prompt
                )
    except (openai.APIError, anthropic.APIError) as e:
        return error_code(e)
    return "ok"
