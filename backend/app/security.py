"""
Security, RBAC, Case-Level Authorization, and API Rate Limiting.

Preserves:
* `require_admin` for destructive/expensive admin endpoints.
* `SecurityHeadersMiddleware` for defensive HTTP headers.
* `cors_settings` for safe CORS configuration.

Adds:
* Role-based access control (`ADMINISTRATOR`, `SENIOR_INVESTIGATOR`, `INVESTIGATOR`, `ANALYST`, `READ_ONLY_REVIEWER`).
* Case-level access boundaries (`X-Allowed-Cases` + per-case `allowed_roles_json`).
* Sliding-window per-client API rate limiting (`RateLimitMiddleware`).
"""
import hmac
import time
from collections import defaultdict, deque
from dataclasses import dataclass
from typing import Deque, Dict, Iterable, Optional, Set

from fastapi import Depends, Header, HTTPException
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from app.config import settings


VALID_ROLES = {
    "ADMINISTRATOR",
    "SENIOR_INVESTIGATOR",
    "INVESTIGATOR",
    "ANALYST",
    "READ_ONLY_REVIEWER",
}

# Map human-readable bank designations (from Susheva Bank UI) to canonical RBAC roles.
ROLE_ALIASES = {
    "PRINCIPAL OFFICER": "ADMINISTRATOR",
    "ADMIN": "ADMINISTRATOR",
    "SENIOR AML ANALYST": "SENIOR_INVESTIGATOR",
    "COMPLIANCE AUDITOR": "READ_ONLY_REVIEWER",
    "REVIEWER": "READ_ONLY_REVIEWER",
}


def normalize_role(raw: Optional[str]) -> str:
    if not raw or not raw.strip():
        # Local dev & existing tests default to INVESTIGATOR when no role header is supplied.
        return "INVESTIGATOR"
    upper = raw.strip().upper()
    if upper in VALID_ROLES:
        return upper
    if upper in ROLE_ALIASES:
        return ROLE_ALIASES[upper]
    return "READ_ONLY_REVIEWER"


@dataclass(frozen=True)
class UserContext:
    user_id: str
    role: str
    allowed_cases: Optional[Set[str]] = None  # None = unrestricted within role

    @property
    def can_write(self) -> bool:
        return self.role != "READ_ONLY_REVIEWER"

    def can_access_case(self, case_id: str, case_allowed_roles: Optional[Iterable[str]] = None) -> bool:
        if self.role == "ADMINISTRATOR":
            return True
        if self.allowed_cases is not None and case_id not in self.allowed_cases:
            return False
        if case_allowed_roles:
            normalized = {normalize_role(r) for r in case_allowed_roles}
            if self.role not in normalized:
                return False
        return True


def get_user_context(
    x_user_id: Optional[str] = Header(default=None),
    x_user_role: Optional[str] = Header(default=None),
    x_allowed_cases: Optional[str] = Header(default=None),
) -> UserContext:
    user_id = (x_user_id or "analyst").strip() or "analyst"
    role = normalize_role(x_user_role)
    allowed: Optional[Set[str]] = None
    if x_allowed_cases is not None:
        allowed = {c.strip() for c in x_allowed_cases.split(",") if c.strip()}
    return UserContext(user_id=user_id, role=role, allowed_cases=allowed)


def require_roles(*allowed_roles: str):
    allowed_set = {normalize_role(r) for r in allowed_roles}

    def _checker(user: UserContext = Depends(get_user_context)) -> UserContext:
        if user.role not in allowed_set:
            raise HTTPException(
                status_code=403,
                detail=f"Role '{user.role}' is not authorized for this action. Required: {', '.join(sorted(allowed_set))}.",
            )
        return user

    return _checker


def require_write_access(user: UserContext = Depends(get_user_context)) -> UserContext:
    if not user.can_write:
        raise HTTPException(
            status_code=403,
            detail="Read-only reviewers cannot modify cases, upload evidence, or alter financial records.",
        )
    return user


def assert_case_access(user: UserContext, case_id: str, case_allowed_roles: Optional[Iterable[str]] = None) -> None:
    if not user.can_access_case(case_id, case_allowed_roles):
        raise HTTPException(
            status_code=403,
            detail=f"Access denied for investigation case {case_id}.",
        )


def require_admin(x_admin_token: Optional[str] = Header(default=None)) -> None:
    expected = settings.ADMIN_TOKEN
    if not expected:
        return  # local development: no token configured
    if not x_admin_token or not hmac.compare_digest(x_admin_token.encode(), expected.encode()):
        raise HTTPException(
            status_code=401,
            detail="This action needs the admin token (Demo controls → Admin token).",
        )


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        if request.url.scheme == "https":
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        return response


class RateLimitMiddleware(BaseHTTPMiddleware):
    """Lightweight sliding-window per-client rate limiter for API routes."""

    def __init__(self, app):
        super().__init__(app)
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)

    async def dispatch(self, request, call_next):
        if (
            not settings.ENABLE_RATE_LIMIT
            or not request.url.path.startswith(settings.API_PREFIX)
            or request.url.path.startswith(f"{settings.API_PREFIX}/health")
            or request.method == "OPTIONS"
        ):
            return await call_next(request)

        client_ip = request.client.host if request.client else "local"
        now = time.monotonic()
        window = 60.0
        bucket = self._hits[client_ip]
        while bucket and now - bucket[0] > window:
            bucket.popleft()
        if len(bucket) >= settings.RATE_LIMIT_PER_MINUTE:
            return JSONResponse(
                {"detail": "Rate limit exceeded. Slow down and retry shortly."},
                status_code=429,
                headers={"Retry-After": "10"},
            )
        bucket.append(now)
        return await call_next(request)


def cors_settings() -> dict:
    origins = [o.strip() for o in settings.ALLOWED_ORIGINS.split(",") if o.strip()] or ["*"]
    wildcard = origins == ["*"]
    return {
        "allow_origins": origins,
        # Credentials are never combined with a wildcard origin (that would let any site act as the user).
        "allow_credentials": not wildcard,
        "allow_methods": ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        "allow_headers": ["Content-Type", "X-Admin-Token", "X-User-Id", "X-User-Role", "X-Allowed-Cases"],
    }
