"""The chat tools that look up campaigns, points and gifts."""

from __future__ import annotations

import asyncio
import json
from typing import Any

import pytest

from app.tools import lookup_api

CTX = {"user_id": "u1", "access_token": "t"}


def answer(monkeypatch: pytest.MonkeyPatch, answers: dict[str, Any]) -> list[Any]:
    calls: list[Any] = []

    async def api(method: str, path: str, ctx: Any, **kwargs: Any) -> str:
        calls.append((path, kwargs))
        return json.dumps(answers[path])

    monkeypatch.setattr(lookup_api, "incident_request_json", api)
    return calls


def run(tool: Any, args: dict[str, Any]) -> dict[str, Any]:
    return json.loads(asyncio.run(tool.handler(args, CTX)))


def campaign(cid: str, start: str, end: str) -> dict[str, Any]:
    return {
        "id": cid,
        "title": None,
        "title_vi": f"Chiến dịch {cid}",
        "days": [{"start_at": start, "end_at": end}],
        "meeting_points": [{"name": None, "detail_address": "Thủ Đức"}],
    }


def test_campaigns_are_filtered_by_vietnam_date(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = answer(
        monkeypatch,
        {
            "/api/v1/campaigns": {
                "data": {
                    "campaigns": [
                        campaign("sun", "2027-01-03T00:00:00.000Z", "2027-01-03T03:00:00.000Z"),
                        # 23:30 UTC on Friday is Saturday morning in Vietnam.
                        campaign("sat", "2027-01-01T23:30:00.000Z", "2027-01-02T03:00:00.000Z"),
                        campaign("later", "2027-01-10T00:00:00.000Z", "2027-01-10T03:00:00.000Z"),
                    ]
                }
            }
        },
    )
    result = run(
        lookup_api.find_campaigns_tool, {"from_date": "2027-01-02", "to_date": "2027-01-03"}
    )
    assert [c["link"] for c in result["campaigns"]] == ["/campaigns/sat", "/campaigns/sun"]
    assert result["campaigns"][0] == {
        "title": "Chiến dịch sat",
        "link": "/campaigns/sat",
        "days": ["Saturday 2027-01-02 06:30-10:00"],
        "meeting_points": ["Thủ Đức"],
    }
    assert ("statuses", "27,1") in calls[0][1]["params"]


def test_malformed_date_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = answer(monkeypatch, {})
    assert "error" in run(lookup_api.find_campaigns_tool, {"from_date": "cuối tuần"})
    assert calls == []


def test_points_say_which_gifts_are_affordable(monkeypatch: pytest.MonkeyPatch) -> None:
    answer(
        monkeypatch,
        {
            "/api/v1/me/points": {"data": {"balance": 70, "expiringSoon": {"amount": 5}}},
            "/api/v1/gifts": {
                "data": {
                    "gifts": [
                        {"nameVi": "Cây", "greenPoints": 70, "isActive": True},
                        {"nameVi": "Giỏ", "greenPoints": 150, "isActive": True},
                        {"nameVi": "Ẩn", "greenPoints": 1, "isActive": False},
                    ]
                }
            },
        },
    )
    result = run(lookup_api.get_my_points_and_gifts_tool, {})
    assert result["green_points"] == 70
    assert result["expiring_within_7_days"] == 5
    assert [(g["name"], g["enough_points"]) for g in result["gifts"]] == [
        ("Cây", True),
        ("Giỏ", False),
    ]
