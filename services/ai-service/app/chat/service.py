from __future__ import annotations

import json
import logging
import uuid
from collections.abc import AsyncIterator
from datetime import datetime, timedelta, timezone
from typing import Any, Optional

from sqlalchemy.ext.asyncio import AsyncSession

from app.agents.prompts import system_prompt_for_agent
from app.chat.media_fetch import fetch_chat_media_url_map
from app.chat.user_message_media import (
    format_append_text_for_media_ids,
    parse_media_ids_from_append_text,
    parse_user_message_media_ids,
)
from app.chat.sse import format_sse
from app.db.models import ChatMessage, ChatMessageRole
from app.llm.gateway import AssistantTurn, complete, error_code, stream_turn
from app.llm.provider import LlmNotConfigured
from app.llm.settings_store import get_active_llm
from app.repositories.chat import ChatRepository
from app.tools.registry import find_tool, openai_tools_for_agent

logger = logging.getLogger("ai-service.chat")


async def build_openai_messages_from_rows(
    system_text: str,
    rows: list[ChatMessage],
    session: AsyncSession,
    user_id: uuid.UUID,
) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = [
        {"role": "system", "content": system_text},
    ]
    for m in rows:
        if m.role == ChatMessageRole.user:
            append_raw = getattr(m, "append_text", None)
            mids = parse_media_ids_from_append_text(
                append_raw if isinstance(append_raw, str) else None
            )
            base = (m.content or "").strip()
            if not mids:
                base_legacy, mids_legacy = parse_user_message_media_ids(m.content)
                if mids_legacy:
                    base, mids = base_legacy.strip(), mids_legacy
            if not mids:
                out.append({"role": "user", "content": m.content or ""})
                continue
            url_map = await fetch_chat_media_url_map(session, user_id, mids)
            hint = (
                "[User attached image(s). media_id values: "
                + ", ".join(mids)
                + ". Use list_chat_media_by_ids for URLs/metadata if needed.]\n\n"
            )
            user_lines = base if base else "(No text; images only.)"
            append_blk = (
                str(append_raw).strip()
                if isinstance(append_raw, str) and str(append_raw).strip()
                else ""
            )
            agent_ctx = (
                f"\n\n[Attachment metadata for agent]\n{append_blk}"
                if append_blk
                else ""
            )
            text_part = (hint + user_lines + agent_ctx).strip()
            parts: list[dict[str, Any]] = [{"type": "text", "text": text_part}]
            for mid in mids:
                u = url_map.get(mid)
                if u:
                    parts.append({"type": "image_url", "image_url": {"url": u}})
            out.append({"role": "user", "content": parts})  # type: ignore[arg-type]
        elif m.role == ChatMessageRole.assistant:
            item: dict[str, Any] = {"role": "assistant"}
            if m.content:
                item["content"] = m.content
            if m.tool_calls is not None:
                item["tool_calls"] = m.tool_calls
            out.append(item)  # type: ignore[arg-type]
        elif m.role == ChatMessageRole.tool:
            out.append(
                {
                    "role": "tool",
                    "tool_call_id": m.tool_call_id or "",
                    "content": m.content or "",
                }
            )
    return out


async def stream_chat_turn(
    repo: ChatRepository,
    user_id: uuid.UUID,
    conversation_id: uuid.UUID,
    user_text: str,
    access_token: str,
    media_ids: Optional[list[str]] = None,
    forwarded_for: Optional[str] = None,
) -> AsyncIterator[str]:
    conv = await repo.get_conversation_for_user(
        conversation_id, user_id, load_messages=False
    )
    if conv is None:
        yield format_sse("error", {"message": "Conversation not found"})
        return

    try:
        cfg = await get_active_llm()
    except LlmNotConfigured as e:
        yield format_sse("error", {"message": str(e)})
        return

    agent_id = conv.agent_id
    tools = openai_tools_for_agent(agent_id)

    append = format_append_text_for_media_ids(media_ids) or None
    await repo.add_user_message(conv.id, user_text.strip(), append)

    conv = await repo.get_conversation_for_user(
        conversation_id, user_id, load_messages=True
    )
    if conv is None:
        yield format_sse("error", {"message": "Conversation not found"})
        return

    rows = sorted(conv.messages, key=lambda m: m.created_at)
    now = datetime.now(timezone(timedelta(hours=7)))
    # Dates are spelled out because the model gets them wrong around New Year.
    saturday = now + timedelta(days=5 - now.weekday())
    system_text = (
        f"{system_prompt_for_agent(agent_id)}\n\nToday is {now:%A %Y-%m-%d} in Vietnam. "
        f"This weekend is {saturday:%Y-%m-%d} and {saturday + timedelta(days=1):%Y-%m-%d}."
    )
    api_messages = await build_openai_messages_from_rows(
        system_text, rows, repo.session, user_id
    )

    max_rounds = 8
    for _ in range(max_rounds):
        turn: Optional[AssistantTurn] = None
        try:
            async for item in stream_turn(cfg, api_messages, tools):
                if isinstance(item, AssistantTurn):
                    turn = item
                else:
                    yield format_sse("token", {"text": item})
        except Exception as e:  # noqa: BLE001
            logger.exception("[chat] %s call failed", cfg.provider)
            yield format_sse(
                "error",
                {
                    "message": "The AI assistant is unavailable right now. Please try again later.",
                    "code": error_code(e),
                },
            )
            return
        assert turn is not None

        if turn.tool_calls:
            await repo.add_assistant_with_tool_calls(
                conv.id, turn.text, turn.tool_calls
            )
            api_messages.append(turn.message)

            ctx: dict[str, Any] = {
                "chat_repo": repo,
                "user_id": str(user_id),
                "access_token": access_token,
                "forwarded_for": forwarded_for,
            }

            for call in turn.tool_calls:
                fn = call["function"]
                name = fn["name"]
                raw_args = fn.get("arguments") or "{}"
                try:
                    args = json.loads(raw_args) if isinstance(raw_args, str) else raw_args
                except json.JSONDecodeError:
                    args = {}

                yield format_sse("tool_start", {"tool_call_id": call["id"], "name": name})

                tool = find_tool(agent_id, name)
                if tool is None:
                    result = json.dumps({"error": f"Unknown tool: {name}"})
                else:
                    try:
                        result = await tool.handler(args, ctx)
                    except Exception as e:  # noqa: BLE001
                        result = json.dumps({"error": str(e)})

                yield format_sse(
                    "tool_end",
                    {
                        "tool_call_id": call["id"],
                        "name": name,
                        "result_preview": result[:500],
                    },
                )

                await repo.add_tool_result(conv.id, call["id"], result)
                api_messages.append(
                    {
                        "role": "tool",
                        "tool_call_id": call["id"],
                        "content": result,
                    }
                )

            await repo.commit()
            continue

        msg_id = await repo.add_assistant_final(conv.id, turn.text)
        yield format_sse("done", {"message_id": str(msg_id)})
        return

    yield format_sse("error", {"message": "Too many tool rounds; aborting."})


def _extract_json_object(text: str) -> str:
    """
    Pull the outer `{...}` object from a string that may contain leading prose,
    Markdown code fences (```json ... ```), or trailing commentary.

    Returns the bare JSON string, or the original text if no balanced object is
    found (the caller will then surface a parse error with full context).
    """
    if not text:
        return text

    s = text.strip()

    # Strip Markdown code fences if present (```json … ``` or ``` … ```).
    if s.startswith("```"):
        # Drop opening fence (``` or ```json + optional newline).
        first_nl = s.find("\n")
        if first_nl >= 0:
            s = s[first_nl + 1 :]
        # Drop closing fence.
        if s.rstrip().endswith("```"):
            s = s.rstrip()[:-3]
        s = s.strip()

    start = s.find("{")
    if start < 0:
        return s

    depth = 0
    in_str = False
    esc = False
    for i in range(start, len(s)):
        ch = s[i]
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
            if depth == 0:
                return s[start : i + 1]
    return s


_TRANSLATION_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "detected_language": {"type": "string", "enum": ["vi", "en"]},
        "vn": {"type": "string"},
        "en": {"type": "string"},
    },
    "required": ["detected_language", "vn", "en"],
    "additionalProperties": False,
}


async def translate_text(user_text: str) -> dict[str, str]:
    raw = await complete(
        system_prompt_for_agent("translation_assistant"),
        user_text,
        json_schema=_TRANSLATION_SCHEMA,
    )

    # MiniMax does not enforce the schema, so pull the outer JSON object out of
    # whatever came back (there may be a trailing comment or stray prose).
    cleaned = _extract_json_object(raw)

    # Truncated previews for error messages (helps debugging when the LLM
    # ignores the schema or returns a short refusal).
    raw_preview = raw[:300] if raw else "<empty>"
    cleaned_preview = cleaned[:300] if cleaned else "<empty>"

    try:
        data = json.loads(cleaned) if cleaned else {}
    except json.JSONDecodeError as e:
        raise RuntimeError(
            f"Translation assistant returned invalid JSON: cleaned={cleaned_preview!r} "
            f"raw={raw_preview!r}"
        ) from e

    detected = data.get("detected_language")
    if detected not in ("vi", "en"):
        raise RuntimeError(
            f"Translation assistant returned invalid detected_language={detected!r}; "
            f"cleaned={cleaned_preview!r}"
        )

    vn_value = data.get("vn")
    en_value = data.get("en")
    if not isinstance(vn_value, str) or not isinstance(en_value, str):
        raise RuntimeError(
            f"Translation assistant returned invalid payload (vn={type(vn_value).__name__}, "
            f"en={type(en_value).__name__}); cleaned={cleaned_preview!r}"
        )

    # Enforce exact preservation of original text in its source-language field.
    if detected == "vi":
        vn_value = user_text
    else:
        en_value = user_text

    return {
        "detected_language": detected,
        "vn": vn_value,
        "en": en_value,
    }
