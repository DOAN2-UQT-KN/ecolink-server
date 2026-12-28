"""HTTP tools against incident-service organization APIs (user JWT forwarded)."""

from __future__ import annotations

import json
from typing import Any

from app.tools.definitions import RegisteredTool, ToolContext
from app.tools.incident_client import incident_request_json


async def _list_organizations(args: dict[str, Any], ctx: ToolContext) -> str:
    params: list[tuple[str, str]] = []

    if search := (args.get("search") or "").strip():
        params.append(("search", search))

    def _int_statuses(value: Any) -> list[int]:
        if value is None:
            return []
        if isinstance(value, list):
            return [int(x) for x in value]
        return [int(value)]

    for st in _int_statuses(args.get("status")):
        params.append(("status", str(st)))

    if args.get("is_email_verified") is not None:
        v = args["is_email_verified"]
        if isinstance(v, bool):
            params.append(("is_email_verified", "true" if v else "false"))
        else:
            params.append(("is_email_verified", str(v).lower()))

    for st in _int_statuses(args.get("request_status")):
        params.append(("request_status", str(st)))

    if args.get("page") is not None:
        params.append(("page", str(int(args["page"]))))
    if args.get("limit") is not None:
        params.append(("limit", str(int(args["limit"]))))

    if sb := args.get("sort_by"):
        params.append(("sortBy", str(sb)))
    if so := args.get("sort_order"):
        params.append(("sortOrder", str(so)))

    return await incident_request_json(
        "GET",
        "/api/v1/organizations",
        ctx,
        params=params or None,
    )


list_organizations_tool = RegisteredTool(
    name="list_organizations",
    description=(
        "Lists organizations the user can discover (same as website directory). "
        "Supports optional filters: search text, status (org lifecycle int or array of ints), "
        "is_email_verified, request_status (join-request filter int or array), pagination "
        "(page, limit), sort_by (createdAt|updatedAt|name), sort_order (asc|desc)."
    ),
    parameters={
        "type": "object",
        "properties": {
            "search": {"type": "string"},
            "status": {
                "type": "array",
                "items": {"type": "integer"},
                "description": "Optional status codes to filter (repeat as HTTP status=); e.g. [12]",
            },
            "is_email_verified": {"type": "boolean"},
            "request_status": {
                "type": "array",
                "items": {"type": "integer"},
                "description": "Optional join-request status filter for the viewer",
            },
            "page": {"type": "integer", "minimum": 1},
            "limit": {"type": "integer", "minimum": 1, "maximum": 100},
            "sort_by": {
                "type": "string",
                "enum": ["createdAt", "updatedAt", "name"],
            },
            "sort_order": {"type": "string", "enum": ["asc", "desc"]},
        },
        "required": [],
    },
    handler=_list_organizations,
)
