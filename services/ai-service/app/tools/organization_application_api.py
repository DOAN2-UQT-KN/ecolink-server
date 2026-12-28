"""HTTP tools that file an organization application through incident-service.

The API only accepts an application from someone who proved they own its mailbox, so this
takes two tools: one mails a code, the other uses the code to save and submit.
"""

from __future__ import annotations

import json
from typing import Any

from app.tools.definitions import RegisteredTool, ToolContext
from app.tools.incident_client import incident_request_json
from app.tools.report_api import _resolve_chat_media_urls

_BASE = "/api/v1/organization-applications"
_ORG_TYPES = ["GOV", "SCHOOL", "CLUB", "NGO", "SOCIAL_ENTERPRISE"]
_CHANNEL_TYPES = ["FACEBOOK_PAGE", "WEBSITE", "ZALO_OA"]


async def _send_code(args: dict[str, Any], ctx: ToolContext) -> str:
    return await incident_request_json(
        "POST",
        f"{_BASE}/email-otp",
        ctx,
        json_body={"email": str(args.get("email") or "").strip()},
    )


async def _create_application(args: dict[str, Any], ctx: ToolContext) -> str:
    text = {
        k: str(args.get(k) or "").strip()
        for k in ("email", "code", "name", "description", "owner_name", "channel_url")
    }
    # Everything is checked before the code is used, because a code works only once.
    missing = [k for k, v in text.items() if not v]
    if missing:
        return json.dumps({"error": f"Missing: {', '.join(missing)}"})
    if args.get("org_type") not in _ORG_TYPES:
        return json.dumps({"error": f"org_type must be one of {_ORG_TYPES}"})
    if args.get("channel_type") not in _CHANNEL_TYPES:
        return json.dumps({"error": f"channel_type must be one of {_CHANNEL_TYPES}"})
    if not text["channel_url"].lower().startswith(("http://", "https://")):
        return json.dumps({"error": "channel_url must start with http:// or https://"})
    if args.get("consent") is not True:
        return json.dumps({"error": "Ask the user to agree to personal data processing first"})

    media_ids = args.get("image_media_ids")
    if not isinstance(media_ids, list) or not media_ids:
        return json.dumps({"error": "Ask the user to attach the organization's logo"})
    urls, err = await _resolve_chat_media_urls(ctx, media_ids)
    if err:
        return err

    raw = await incident_request_json(
        "POST",
        f"{_BASE}/email-otp/verify",
        ctx,
        json_body={"email": text["email"], "otp": text["code"]},
    )
    verified = json.loads(raw)
    if "error" in verified:
        return raw
    application_id = verified["data"]["application_id"]
    params = [("token", verified["data"]["tracking_token"])]

    profile: dict[str, Any] = {
        "name": text["name"],
        "description": text["description"],
        "logoUrl": urls[0],
    }
    if address := str(args.get("detail_address") or "").strip():
        profile["address"] = address
    if args.get("latitude") is not None and args.get("longitude") is not None:
        profile["latitude"] = float(args["latitude"])
        profile["longitude"] = float(args["longitude"])

    # The tracking token opens the application for 180 days: it stays out of the result, which
    # is kept in the chat history. The user gets their link by email.
    by_email = "The link to follow or edit the application was sent to that email address"
    saved = json.loads(
        await incident_request_json(
            "PUT",
            f"{_BASE}/{application_id}",
            ctx,
            params=params,
            json_body={
                "orgType": args["org_type"],
                "profile": profile,
                "channels": [
                    {"type": args["channel_type"], "url": text["channel_url"], "isPrimary": True}
                ],
                "owners": [
                    {"email": text["email"], "fullName": text["owner_name"], "isLegalRep": True}
                ],
                "consent": True,
            },
        )
    )
    if "error" in saved:
        return json.dumps(
            {"status": "draft opened, details NOT saved", "problems": saved, "next": by_email},
            ensure_ascii=False,
        )
    submitted = json.loads(
        await incident_request_json(
            "POST",
            f"{_BASE}/{application_id}/submit",
            ctx,
            params=params,
            json_body={"consent": True},
        )
    )
    if "error" in submitted:
        return json.dumps(
            {"status": "saved as a draft, NOT submitted", "problems": submitted, "next": by_email},
            ensure_ascii=False,
        )
    return json.dumps({"status": "submitted for admin review", "next": by_email})


send_organization_email_code_tool = RegisteredTool(
    name="send_organization_email_code",
    description=(
        "Mails a 6-digit code to the address the user gave for their organization application. "
        "At most 3 per address per hour, so call it once, when every other detail is ready."
    ),
    parameters={
        "type": "object",
        "properties": {"email": {"type": "string"}},
        "required": ["email"],
    },
    handler=_send_code,
)

create_organization_application_tool = RegisteredTool(
    name="create_organization_application",
    description=(
        "Submits the application to register an organization, with the user as its owner and "
        "legal representative. An admin reviews it. Needs the code the user received by email."
    ),
    parameters={
        "type": "object",
        "properties": {
            "email": {"type": "string", "description": "The address the code was sent to"},
            "code": {"type": "string", "description": "The code the user typed in the chat"},
            "name": {"type": "string", "description": "Organization name"},
            "org_type": {"type": "string", "enum": _ORG_TYPES},
            "description": {"type": "string", "description": "What the organization does"},
            "owner_name": {"type": "string", "description": "The user's full name"},
            "channel_type": {"type": "string", "enum": _CHANNEL_TYPES},
            "channel_url": {"type": "string", "description": "Official page, with https://"},
            "image_media_ids": {
                "type": "array",
                "items": {"type": "string"},
                "maxItems": 1,
                "description": "The logo, from the chat attachments",
            },
            "detail_address": {"type": "string"},
            "latitude": {"type": "number", "description": "Only from the map"},
            "longitude": {"type": "number", "description": "Only from the map"},
            "consent": {
                "type": "boolean",
                "description": "True only if the user agreed to the processing of their personal data",
            },
        },
        "required": [
            "email",
            "code",
            "name",
            "org_type",
            "description",
            "owner_name",
            "channel_type",
            "channel_url",
            "image_media_ids",
            "consent",
        ],
    },
    handler=_create_application,
)
