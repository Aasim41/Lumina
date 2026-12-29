from fastapi import Request
from slowapi import Limiter
from slowapi.util import get_remote_address
from app.config import settings


def _rate_limit_key(request: Request) -> str:
    # Prefer authenticated cookie/auth token subject hash or client IP
    forwarded = request.headers.get("X-Forwarded-For")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return get_remote_address(request) or "unknown"


storage_uri = settings.REDIS_URL if settings.REDIS_URL else "memory://"

limiter = Limiter(
    key_func=_rate_limit_key,
    default_limits=[settings.RATE_LIMIT_DEFAULT],
    storage_uri=storage_uri,
)
