"""Read-only tools: campaigns people can join, and the user's green points and gifts."""

from __future__ import annotations

import json
import re
from datetime import datetime, timedelta, timezone
from typing import Any

from app.config import settings
from app.tools.definitions import RegisteredTool, ToolContext
from app.tools.incident_client import incident_request_json

_VIETNAM = timezone(timedelta(hours=7))
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
# UPCOMING and ACTIVE in shared/da2-constants/src/campaign-lifecycle.ts
_OPEN_CAMPAIGN_STATUSES = "27,1"


def _local(iso: str) -> datetime:
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone(_VIETNAM)


async def _find_campaigns(args: dict[str, Any], ctx: ToolContext) -> str:
    today = f"{datetime.now(_VIETNAM):%Y-%m-%d}"
    start = str(args.get("from_date") or today)
    end = str(args.get("to_date") or "9999-12-31")
    if not (_DATE_RE.match(start) and _DATE_RE.match(end)):
        return json.dumps({"error": "from_date and to_date must be YYYY-MM-DD"})

    raw = await incident_request_json(
        "GET",
        "/api/v1/campaigns",
        ctx,
        params=[("statuses", _OPEN_CAMPAIGN_STATUSES), ("limit", "100")],
    )
    body = json.loads(raw)
    if "error" in body:
        return raw

    found = []
    for c in body["data"]["campaigns"]:
        days = sorted(
            (_local(d["start_at"]), _local(d["end_at"])) for d in c.get("days") or []
        )
        days = [d for d in days if start <= f"{d[0]:%Y-%m-%d}" <= end]
        if not days:
            continue
        found.append(
            {
                "title": c.get("title_vi") or c.get("title"),
                "link": f"/campaigns/{c['id']}",
                "days": [f"{s:%A %Y-%m-%d %H:%M}-{e:%H:%M}" for s, e in days],
                "meeting_points": [
                    p.get("detail_address") or p.get("name")
                    for p in c.get("meeting_points") or []
                ],
            }
        )
    found.sort(key=lambda c: c["days"][0].split(" ", 1)[1])
    return json.dumps({"campaigns": found}, ensure_ascii=False)


async def _get_my_points_and_gifts(_args: dict[str, Any], ctx: ToolContext) -> str:
    base_url = settings.reward_api_base_url
    raw_points = await incident_request_json(
        "GET", "/api/v1/me/points", ctx, base_url=base_url
    )
    points = json.loads(raw_points)
    if "error" in points:
        return raw_points
    raw_gifts = await incident_request_json(
        "GET",
        "/api/v1/gifts",
        ctx,
        params=[
            ("inStock", "true"),
            ("limit", "100"),
            ("sortBy", "greenPoints"),
            ("sortOrder", "asc"),
        ],
        base_url=base_url,
    )
    gifts = json.loads(raw_gifts)
    if "error" in gifts:
        return raw_gifts

    balance = points["data"]["balance"]
    return json.dumps(
        {
            "green_points": balance,
            "expiring_within_7_days": points["data"]["expiringSoon"]["amount"],
            "gifts": [
                {
                    "name": g.get("nameVi") or g.get("nameEn") or g.get("name"),
                    "green_points": g["greenPoints"],
                    "enough_points": g["greenPoints"] <= balance,
                }
                for g in gifts["data"]["gifts"]
                if g["isActive"]
            ],
            "link": "/gifts",
        },
        ensure_ascii=False,
    )


find_campaigns_tool = RegisteredTool(
    name="find_campaigns",
    description=(
        "Lists the cleanup campaigns people can still join, with days in Vietnam time and "
        "meeting points. Filter by date here; pick the area yourself from the meeting points."
    ),
    parameters={
        "type": "object",
        "properties": {
            "from_date": {"type": "string", "description": "YYYY-MM-DD; today by default"},
            "to_date": {"type": "string", "description": "YYYY-MM-DD, inclusive; no end by default"},
        },
        "required": [],
    },
    handler=_find_campaigns,
)

get_my_points_and_gifts_tool = RegisteredTool(
    name="get_my_points_and_gifts",
    description="The user's green point balance and the gifts in stock, with their price in points.",
    parameters={"type": "object", "properties": {}, "required": []},
    handler=_get_my_points_and_gifts,
)
