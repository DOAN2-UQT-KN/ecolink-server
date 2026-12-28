"""Which LLM provider serves the AI features, and the key to call it with."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal, Optional

Provider = Literal["minimax", "claude"]
PROVIDERS: tuple[Provider, ...] = ("minimax", "claude")

CLAUDE_MODEL = "claude-haiku-5-5"


class LlmNotConfigured(RuntimeError):
    """The active provider has no API key."""


@dataclass(frozen=True)
class LlmConfig:
    provider: Provider
    model: str
    api_key: str = field(repr=False)
    base_url: Optional[str] = None
