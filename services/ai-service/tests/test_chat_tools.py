"""The report tool files a report only at a location the user picked."""

from __future__ import annotations

import asyncio
import json
from typing import Any

import pytest

from app.tools import report_api

PHOTO = {"image_urls": ["https://example.com/a.jpg"]}


@pytest.fixture
def sent(monkeypatch: pytest.MonkeyPatch) -> list[dict[str, Any]]:
    calls: list[dict[str, Any]] = []

    async def fake_request(method: str, path: str, ctx: Any, *, json_body: Any = None) -> str:
        calls.append(json_body)
        return "{}"

    monkeypatch.setattr(report_api, "incident_request_json", fake_request)
    return calls


@pytest.mark.parametrize("args", [{}, {"latitude": 10.8}, {"latitude": None, "longitude": None}])
def test_no_report_without_a_location(args: dict[str, Any], sent: list[dict[str, Any]]) -> None:
    result = asyncio.run(report_api.create_report_tool.handler({**PHOTO, **args}, {}))
    assert "pick the location" in json.loads(result)["error"]
    assert sent == []


def test_report_uses_the_picked_location(sent: list[dict[str, Any]]) -> None:
    args = {**PHOTO, "latitude": 10.8231, "longitude": 106.6297, "detail_address": "Quận 12"}
    asyncio.run(report_api.create_report_tool.handler(args, {}))
    assert (sent[0]["latitude"], sent[0]["longitude"]) == (10.8231, 106.6297)
    assert sent[0]["detailAddress"] == "Quận 12"


@pytest.mark.parametrize("level,accepted", [(1, True), (5, True), (0, False), (6, False)])
def test_severity_uses_the_same_scale_as_the_website(
    level: int, accepted: bool, sent: list[dict[str, Any]]
) -> None:
    args = {**PHOTO, "latitude": 10.8, "longitude": 106.6, "severity_level": level}
    asyncio.run(report_api.create_report_tool.handler(args, {}))
    assert [c["severityLevel"] for c in sent] == ([level] if accepted else [])
