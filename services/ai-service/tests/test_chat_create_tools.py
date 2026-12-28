"""The chat tools that create a campaign and an organization application."""

from __future__ import annotations

import asyncio
import json
from typing import Any

import pytest

from app.tools import campaign_api, incident_client, organization_application_api

CTX = {"user_id": "u1", "access_token": "t"}
CAMPAIGN = {
    "organization_id": "o1",
    "title": "Dọn rác bờ kênh",
    "description": "Dòng một\nDòng <hai>",
    "days": [{"date": "2027-01-10", "start_time": "07:00", "end_time": "10:30"}],
    "min_volunteers": 20,
    "contact_name": "An",
    "contact_phone": "0900000000",
    "latitude": 10.8,
    "longitude": 106.6,
}
APPLICATION = {
    "email": "a@example.com",
    "code": "123456",
    "name": "CLB Xanh",
    "org_type": "CLUB",
    "description": "Nhặt rác cuối tuần",
    "owner_name": "An",
    "channel_type": "WEBSITE",
    "channel_url": "https://example.com",
    "image_media_ids": ["m1"],
    "consent": True,
}


class Api:
    """Records the calls and answers by the end of the path."""

    def __init__(self, answers: dict[str, Any]) -> None:
        self.answers = answers
        self.calls: list[tuple[str, str, Any]] = []

    async def __call__(
        self, method: str, path: str, ctx: Any, *, json_body: Any = None, params: Any = None
    ) -> str:
        self.calls.append((method, path, json_body))
        key = next(k for k in self.answers if path.endswith(k))
        return json.dumps(self.answers[key])

    @property
    def paths(self) -> list[str]:
        return [f"{m} {p}" for m, p, _ in self.calls]


async def fake_media(ctx: Any, ids: list[str]) -> tuple[list[str], None]:
    return [f"https://cdn.example.com/{i}.jpg" for i in ids], None


def use(monkeypatch: pytest.MonkeyPatch, module: Any, answers: dict[str, Any]) -> Api:
    api = Api(answers)
    monkeypatch.setattr(module, "incident_request_json", api)
    monkeypatch.setattr(module, "_resolve_chat_media_urls", fake_media)
    return api


def campaign_api_answers(**submit: Any) -> dict[str, Any]:
    return {
        "/submit": submit or {"data": {}},
        "/organizations/o1": {"data": {"organization": {"background_url": "https://x/bg.jpg"}}},
        "/campaigns": {"data": {"campaign": {"id": "c1"}}},
        "/campaigns/c1": {"data": {"campaign": {"id": "c1"}}},
    }


def run(tool: Any, args: dict[str, Any]) -> dict[str, Any]:
    return json.loads(asyncio.run(tool.handler(args, CTX)))


def test_campaign_is_created_and_sent_for_review(monkeypatch: pytest.MonkeyPatch) -> None:
    api = use(monkeypatch, campaign_api, campaign_api_answers())
    result = run(campaign_api.create_campaign_tool, CAMPAIGN)

    assert result == {
        "campaign_id": "c1",
        "link": "[Xem chiến dịch](/campaigns/c1)",
        "status": "sent for admin review",
    }
    body = api.calls[1][2]
    assert body["days"] == [
        {"startAt": "2027-01-10T07:00:00+07:00", "endAt": "2027-01-10T10:30:00+07:00"}
    ]
    assert body["shifts"] == [
        {"dayIndex": 0, "meetingPointIndex": 0, "minVolunteers": 20, "leaderUserId": "u1"}
    ]
    assert body["description"] == "<p>Dòng một</p><p>Dòng &lt;hai&gt;</p>"
    assert body["banner"] == "https://x/bg.jpg"


def test_campaign_uses_the_attached_cover(monkeypatch: pytest.MonkeyPatch) -> None:
    api = use(monkeypatch, campaign_api, campaign_api_answers())
    run(campaign_api.create_campaign_tool, {**CAMPAIGN, "image_media_ids": ["m1"]})
    assert api.calls[0][2]["banner"] == "https://cdn.example.com/m1.jpg"


def test_refused_campaign_is_corrected_in_place(monkeypatch: pytest.MonkeyPatch) -> None:
    api = use(monkeypatch, campaign_api, campaign_api_answers(error="Upstream error"))
    result = run(campaign_api.create_campaign_tool, CAMPAIGN)
    assert "draft" in result["status"] and result["campaign_id"] == "c1"

    api.calls.clear()
    run(campaign_api.create_campaign_tool, {**CAMPAIGN, "campaign_id": "c1"})
    assert "PUT /api/v1/campaigns/c1" in api.paths
    assert "POST /api/v1/campaigns" not in api.paths


@pytest.mark.parametrize(
    "change",
    [
        {"latitude": None},
        {"days": []},
        {"days": [{"date": "10/01/2027", "start_time": "07:00", "end_time": "10:00"}]},
        {"organization_id": ""},
    ],
)
def test_incomplete_campaign_is_not_sent(
    change: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    api = use(monkeypatch, campaign_api, campaign_api_answers())
    assert "error" in run(campaign_api.create_campaign_tool, {**CAMPAIGN, **change})
    assert api.calls == []


def application_answers() -> dict[str, Any]:
    return {
        "/verify": {"data": {"application_id": "a1", "tracking_token": "secret-token"}},
        "/a1": {"data": {}},
        "/submit": {"data": {}},
    }


def test_application_is_saved_and_submitted(monkeypatch: pytest.MonkeyPatch) -> None:
    api = use(monkeypatch, organization_application_api, application_answers())
    result = run(organization_application_api.create_organization_application_tool, APPLICATION)

    assert result["status"] == "submitted for admin review"
    assert "secret-token" not in json.dumps(result)
    assert [p.rsplit("/", 1)[1] for p in api.paths] == ["verify", "a1", "submit"]
    saved = api.calls[1][2]
    assert saved["profile"]["logoUrl"] == "https://cdn.example.com/m1.jpg"
    assert saved["owners"] == [{"email": "a@example.com", "fullName": "An", "isLegalRep": True}]


@pytest.mark.parametrize(
    "change",
    [
        {"consent": False},
        {"image_media_ids": []},
        {"org_type": "COMPANY"},
        {"channel_url": "example.com"},
        {"owner_name": " "},
    ],
)
def test_code_is_not_used_up_by_an_incomplete_application(
    change: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    api = use(monkeypatch, organization_application_api, application_answers())
    tool = organization_application_api.create_organization_application_tool
    assert "error" in run(tool, {**APPLICATION, **change})
    assert api.calls == []


def test_client_address_is_forwarded(monkeypatch: pytest.MonkeyPatch) -> None:
    seen: dict[str, str] = {}

    class Response:
        status_code = 200

        def json(self) -> dict[str, Any]:
            return {}

    async def fake_request(self: Any, *_args: Any, headers: dict[str, str], **_kw: Any) -> Response:
        seen.update(headers)
        return Response()

    monkeypatch.setattr(incident_client.httpx.AsyncClient, "request", fake_request)
    ctx = {**CTX, "forwarded_for": "203.0.113.7"}
    asyncio.run(incident_client.incident_request_json("GET", "/x", ctx))
    assert seen["X-Forwarded-For"] == "203.0.113.7"
