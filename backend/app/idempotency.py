import json
import logging
from typing import Any, Optional
from fastapi import Header
from app.cache import cache

logger = logging.getLogger(__name__)


async def get_idempotency_key(
    idempotency_key: Optional[str] = Header(default=None, alias="Idempotency-Key"),
) -> Optional[str]:
    if not idempotency_key:
        return None
    cleaned = idempotency_key.strip()
    return cleaned[:128] if cleaned else None


class IdempotencyStore:
    """Stores idempotent mutation responses in Redis (with process-local fallback)."""

    @staticmethod
    def _build_key(user_id: str, scope: str, key: str) -> str:
        return f"idem:{scope}:{user_id}:{key}"

    async def get(self, user_id: str, scope: str, key: Optional[str]) -> Optional[Any]:
        if not key:
            return None
        return await cache.get_json(self._build_key(user_id, scope, key))

    async def set(
        self,
        user_id: str,
        scope: str,
        key: Optional[str],
        response_payload: Any,
        ttl_seconds: int = 86400,
    ) -> None:
        if not key:
            return
        serialized = json.loads(json.dumps(response_payload, default=str))
        await cache.set_json(self._build_key(user_id, scope, key), serialized, ttl_seconds=ttl_seconds)


idempotency_store = IdempotencyStore()
