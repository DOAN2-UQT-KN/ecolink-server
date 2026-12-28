from typing import Annotated, Any, NamedTuple, Optional

import jwt
from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import settings

security = HTTPBearer(auto_error=False)


class AuthContext(NamedTuple):
    user_id: str
    access_token: str


def extract_access_token(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials],
) -> Optional[str]:
    if credentials and credentials.scheme.lower() == "bearer":
        return credentials.credentials
    return request.cookies.get("accessToken")


def _decode_token(token: str) -> dict[str, Any]:
    if not settings.jwt_secret:
        raise HTTPException(
            status_code=500, detail="AI service JWT_SECRET is not configured"
        )
    try:
        return jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=["HS256"],
        )
    except jwt.PyJWTError as e:
        raise HTTPException(status_code=401, detail="Invalid or expired token") from e


def _user_id_from(payload: dict[str, Any]) -> str:
    user_id = payload.get("userId") or payload.get("user_id")
    if not user_id or not isinstance(user_id, str):
        raise HTTPException(status_code=401, detail="Token missing user id")
    return user_id


async def get_auth_context(
    request: Request,
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security),
) -> AuthContext:
    token = extract_access_token(request, credentials)
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    user_id = _user_id_from(_decode_token(token))
    return AuthContext(user_id=user_id, access_token=token)


async def get_current_user_id(
    auth: Annotated[AuthContext, Depends(get_auth_context)],
) -> str:
    return auth.user_id


async def require_admin(
    auth: Annotated[AuthContext, Depends(get_auth_context)],
) -> str:
    """Platform admin only; same rule as `isPlatformAdmin` in incident-service. Returns the user id."""
    role = _decode_token(auth.access_token).get("role")
    if not isinstance(role, str) or role.lower() != "admin":
        raise HTTPException(status_code=403, detail="Admin role required")
    return auth.user_id


async def require_internal_api_key(request: Request) -> None:
    """
    Guards `/internal/v1/...` routes for service-to-service calls.

    Callers (other backend services) send the shared secret in the
    `x-internal-api-key` header instead of a per-user JWT, so background
    workers can hit the AI service without a user context.
    """
    expected = (settings.internal_ai_api_key or "").strip()
    if not expected:
        raise HTTPException(
            status_code=500,
            detail="AI service INTERNAL_AI_API_KEY is not configured",
        )
    provided = request.headers.get("x-internal-api-key")
    if not provided or provided != expected:
        raise HTTPException(status_code=401, detail="Invalid internal API key")
