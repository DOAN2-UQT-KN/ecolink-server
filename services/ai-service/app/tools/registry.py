"""Single assistant + per-agent tool lists."""

from typing import Final, Optional

from app.tools.campaign_api import create_campaign_tool, list_my_organizations_tool
from app.tools.definitions import RegisteredTool, echo_tool, platform_faq_tool
from app.tools.lookup_api import find_campaigns_tool, get_my_points_and_gifts_tool
from app.tools.organization_api import list_organizations_tool
from app.tools.organization_application_api import (
    create_organization_application_tool,
    send_organization_email_code_tool,
)
from app.tools.chat_media_api import list_chat_media_by_ids_tool
from app.tools.report_api import create_report_tool
from app.tools.report_media_api import list_report_media_files_by_ids_tool

REGISTERED_AGENT_IDS: Final[tuple[str, ...]] = (
    "ecolink_assistant",
    "translation_assistant",
)

# Older conversations may still store these ids in the database.
_LEGACY_AGENT_IDS: Final[dict[str, str]] = {
    "ecolink_support": "ecolink_assistant",
    "campaign_helper": "ecolink_assistant",
}


def resolve_agent_id(agent_id: str) -> str:
    return _LEGACY_AGENT_IDS.get(agent_id, agent_id)


AGENT_TOOLS: dict[str, list[RegisteredTool]] = {
    "ecolink_assistant": [
        platform_faq_tool,
        list_organizations_tool,
        find_campaigns_tool,
        get_my_points_and_gifts_tool,
        create_report_tool,
        list_my_organizations_tool,
        create_campaign_tool,
        send_organization_email_code_tool,
        create_organization_application_tool,
        list_report_media_files_by_ids_tool,
        list_chat_media_by_ids_tool,
        echo_tool,
    ],
    "translation_assistant": [],
}


def tools_for_agent(agent_id: str) -> list[RegisteredTool]:
    return list(AGENT_TOOLS.get(resolve_agent_id(agent_id), ()))


def openai_tools_for_agent(agent_id: str) -> list[dict]:
    return [t.openai_schema() for t in tools_for_agent(agent_id)]


def tool_catalog() -> list[dict]:
    return [
        {
            "agent_id": aid,
            "tools": [{"name": t.name, "description": t.description} for t in tools],
        }
        for aid, tools in AGENT_TOOLS.items()
    ]


def find_tool(agent_id: str, name: str) -> Optional[RegisteredTool]:
    for t in tools_for_agent(agent_id):
        if t.name == name:
            return t
    return None
