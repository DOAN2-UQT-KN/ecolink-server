"""HTTP tools that create a campaign through incident-service (user JWT forwarded)."""

from __future__ import annotations

import html
import json
import re
from typing import Any

from app.tools.definitions import RegisteredTool, ToolContext
from app.tools.incident_client import incident_request_json
from app.tools.report_api import _resolve_chat_media_urls

_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
_RADIUS_KM = 1


async def _list_my_organizations(_args: dict[str, Any], ctx: ToolContext) -> str:
    raw = await incident_request_json(
        "GET",
        "/api/v1/organizations/my",
        ctx,
        params=[("is_owner", "true"), ("limit", "50")],
    )
    body = json.loads(raw)
    if "error" in body:
        return raw
    return json.dumps(
        {
            "organizations": [
                {"id": o["id"], "name": o["name"]} for o in body["data"]["organizations"]
            ]
        },
        ensure_ascii=False,
    )


def _to_html(text: str) -> str:
    """The website shows the description as HTML."""
    paragraphs = [p.strip() for p in text.split("\n") if p.strip()]
    return "".join(f"<p>{html.escape(p, quote=False)}</p>" for p in paragraphs)


def _days(raw: Any) -> list[dict[str, str]] | None:
    """Vietnam dates and hours as ISO datetimes; None when any of them is malformed."""
    if not isinstance(raw, list) or not raw:
        return None
    days = []
    for d in raw:
        if not isinstance(d, dict):
            return None
        date, start, end = (str(d.get(k) or "") for k in ("date", "start_time", "end_time"))
        if not (_DATE_RE.match(date) and _TIME_RE.match(start) and _TIME_RE.match(end)):
            return None
        days.append(
            {"startAt": f"{date}T{start}:00+07:00", "endAt": f"{date}T{end}:00+07:00"}
        )
    return sorted(days, key=lambda d: d["startAt"])


async def _organization_cover(organization_id: str, ctx: ToolContext) -> str | None:
    raw = await incident_request_json("GET", f"/api/v1/organizations/{organization_id}", ctx)
    org = (json.loads(raw).get("data") or {}).get("organization") or {}
    return org.get("background_url") or org.get("logo_url")


async def _create_campaign(args: dict[str, Any], ctx: ToolContext) -> str:
    organization_id = str(args.get("organization_id") or "").strip()
    if not organization_id:
        return json.dumps({"error": "organization_id is required; see list_my_organizations"})

    try:
        latitude = float(args["latitude"])
        longitude = float(args["longitude"])
    except (KeyError, TypeError, ValueError):
        return json.dumps(
            {"error": "latitude and longitude are required; ask the user to pick the meeting point"}
        )

    days = _days(args.get("days"))
    if days is None:
        return json.dumps(
            {"error": "days needs at least one {date: YYYY-MM-DD, start_time: HH:MM, end_time: HH:MM}"}
        )

    media_ids = args.get("image_media_ids")
    if isinstance(media_ids, list) and media_ids:
        urls, err = await _resolve_chat_media_urls(ctx, media_ids)
        if err:
            return err
        banner = urls[0]
    else:
        banner = await _organization_cover(organization_id, ctx)

    address = str(args.get("detail_address") or "").strip() or None
    payload: dict[str, Any] = {
        "organizationId": organization_id,
        "title": str(args.get("title") or "").strip(),
        "description": _to_html(str(args.get("description") or "")),
        "contactName": str(args.get("contact_name") or "").strip(),
        "contactPhone": str(args.get("contact_phone") or "").strip(),
        "days": days,
        "meetingPoints": [
            {
                "name": address[:120] if address else None,
                "latitude": latitude,
                "longitude": longitude,
                "radiusKm": _RADIUS_KM,
                "detailAddress": address[:255] if address else None,
            }
        ],
        "shifts": [
            {
                "dayIndex": i,
                "meetingPointIndex": 0,
                "minVolunteers": args.get("min_volunteers"),
                "leaderUserId": ctx["user_id"],
            }
            for i in range(len(days))
        ],
    }
    if banner:
        payload["banner"] = banner
    if safety_notes := str(args.get("safety_notes") or "").strip():
        payload["safetyNotes"] = safety_notes

    # A draft that was refused for review is corrected, not created a second time.
    campaign_id = str(args.get("campaign_id") or "").strip()
    if campaign_id:
        saved = await incident_request_json(
            "PUT", f"/api/v1/campaigns/{campaign_id}", ctx, json_body=payload
        )
    else:
        saved = await incident_request_json("POST", "/api/v1/campaigns", ctx, json_body=payload)
    body = json.loads(saved)
    if "error" in body:
        return saved
    campaign_id = body["data"]["campaign"]["id"]
    result = {"campaign_id": campaign_id, "link": f"[Xem chiến dịch](/campaigns/{campaign_id})"}

    submitted = json.loads(
        await incident_request_json("POST", f"/api/v1/campaigns/{campaign_id}/submit", ctx)
    )
    if "error" in submitted:
        return json.dumps(
            {
                **result,
                "status": "saved as a draft, NOT sent for review",
                "problems": submitted,
                "next": "Fix the problems with the user, then call create_campaign with this campaign_id",
            },
            ensure_ascii=False,
        )
    return json.dumps({**result, "status": "sent for admin review"}, ensure_ascii=False)


list_my_organizations_tool = RegisteredTool(
    name="list_my_organizations",
    description="Lists the organizations the user owns, the only ones they can create campaigns for.",
    parameters={"type": "object", "properties": {}, "required": []},
    handler=_list_my_organizations,
)

create_campaign_tool = RegisteredTool(
    name="create_campaign",
    description=(
        "Creates a cleanup campaign for an organization the user owns and sends it for admin "
        "review. Call it only after the user confirmed all the details. If it answers that the "
        "campaign stayed a draft, fix the problems and call it again with campaign_id."
    ),
    parameters={
        "type": "object",
        "properties": {
            "organization_id": {"type": "string", "description": "From list_my_organizations"},
            "title": {"type": "string", "description": "10 to 120 characters"},
            "description": {
                "type": "string",
                "description": "At least 100 characters of plain text; one paragraph per line",
            },
            "days": {
                "type": "array",
                "minItems": 1,
                "maxItems": 7,
                "description": "Vietnam time. The first day starts at least 48 hours from now",
                "items": {
                    "type": "object",
                    "properties": {
                        "date": {"type": "string", "description": "YYYY-MM-DD"},
                        "start_time": {"type": "string", "description": "HH:MM, 24-hour"},
                        "end_time": {
                            "type": "string",
                            "description": "HH:MM, same date, at most 12 hours after the start",
                        },
                    },
                    "required": ["date", "start_time", "end_time"],
                },
            },
            "min_volunteers": {
                "type": "integer",
                "minimum": 1,
                "description": "Volunteers needed each day",
            },
            "contact_name": {"type": "string"},
            "contact_phone": {"type": "string", "description": "Vietnamese phone number"},
            "latitude": {
                "type": "number",
                "description": "Meeting point the user picked on the map",
            },
            "longitude": {
                "type": "number",
                "description": "Meeting point the user picked on the map",
            },
            "detail_address": {"type": "string", "description": "Address of the meeting point"},
            "safety_notes": {"type": "string"},
            "image_media_ids": {
                "type": "array",
                "items": {"type": "string"},
                "maxItems": 1,
                "description": (
                    "Cover image from the chat attachments. Without one, the "
                    "organization's cover is used"
                ),
            },
            "campaign_id": {
                "type": "string",
                "description": "Only to correct a draft this tool created earlier",
            },
        },
        "required": [
            "organization_id",
            "title",
            "description",
            "days",
            "min_volunteers",
            "contact_name",
            "contact_phone",
            "latitude",
            "longitude",
        ],
    },
    handler=_create_campaign,
)
