import logging
import traceback

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import require_internal_api_key
from app.chat.service import translate_text
from app.config import settings
from app.db.session import get_session
from app.verification.duplicate_check.corpus import SqlCorpus
from app.verification.duplicate_check.models import DuplicateCheckRequest
from app.verification.duplicate_check.internet import WebDeps
from app.verification.duplicate_check.safe_fetch import SafeFetcher
from app.verification.duplicate_check.service import run_duplicate_check
from app.verification.duplicate_check.vision import VisionClient
from app.verification.duplicate_check.web_store import SqlWebStore

logger = logging.getLogger(__name__)

router = APIRouter(tags=["internal"])


class InternalTranslateBody(BaseModel):
    content: str


@router.post(
    "/translate",
    dependencies=[Depends(require_internal_api_key)],
)
async def internal_translate(body: InternalTranslateBody) -> dict:
    """
    Service-to-service translation. Same response shape as
    `POST /api/v1/chat/translate` but authenticated via the shared
    `x-internal-api-key` header instead of a per-user JWT, so background
    workers (incident-translation / reward-translation queues) can use it.
    """
    if body.content == "":
        raise HTTPException(status_code=400, detail="content is required")
    try:
        return await translate_text(body.content)
    except RuntimeError as e:
        # Most likely path: translate_text raised a known validation failure
        # (bad JSON, bad detected_language, no API key for the active provider, ...).
        logger.warning(
            "[internal/translate] RuntimeError for content=%r: %s",
            body.content[:200],
            e,
        )
        raise HTTPException(status_code=500, detail=str(e)) from e
    except Exception as e:
        # Unexpected (provider client error, network, etc). Log full traceback
        # so workers don't silently fall back to source text without us
        # knowing the upstream cause.
        logger.error(
            "[internal/translate] unexpected error for content=%r:\n%s",
            body.content[:200],
            traceback.format_exc(),
        )
        raise HTTPException(
            status_code=500,
            detail=f"{type(e).__name__}: {e}",
        ) from e


@router.post(
    "/verification/duplicate",
    dependencies=[Depends(require_internal_api_key)],
)
async def verification_duplicate(
    body: DuplicateCheckRequest,
    session: AsyncSession = Depends(get_session),
) -> dict:
    """
    DuplicateCheck of the report verification pipeline (specs/006 P06), called by
    incident-service's orchestrator. Always 200 with a CheckResult; processing errors
    come back as status FAILED (contracts/internal-duplicate-check.md).
    """
    key = settings.google_vision_api_key.strip()
    web = WebDeps(store=SqlWebStore(), vision=VisionClient(key) if key else None, fetcher=SafeFetcher())
    result = await run_duplicate_check(body, SqlCorpus(session), web)
    return result.model_dump()
