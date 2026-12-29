import json
import logging
from typing import Any, Optional
import redis.asyncio as aioredis
from app.config import settings

logger = logging.getLogger(__name__)


class RedisCache:
    """Async Redis cache with graceful in-memory fallback when Redis is unavailable."""

    def __init__(self) -> None:
        self._client: Optional[aioredis.Redis] = None
        self._memory_fallback: dict[str, str] = {}

    async def connect(self) -> None:
        if not settings.REDIS_URL:
            logger.info("REDIS_URL not set; using process-local cache fallback")
            return
        try:
            self._client = aioredis.from_url(
                settings.REDIS_URL,
                encoding="utf-8",
                decode_responses=True,
                socket_connect_timeout=2.0,
                socket_timeout=2.0,
            )
            await self._client.ping()
            logger.info("Connected to Redis cache")
        except Exception as exc:
            logger.warning("Redis unavailable; falling back cleanly", extra={"error": str(exc)})
            self._client = None

    async def close(self) -> None:
        if self._client is not None:
            try:
                await self._client.aclose()
            except Exception:
                pass
            self._client = None

    async def ping(self) -> bool:
        if self._client is None:
            return False
        try:
            return bool(await self._client.ping())
        except Exception:
            return False

    async def get_json(self, key: str) -> Optional[Any]:
        try:
            if self._client is not None:
                raw = await self._client.get(key)
                return json.loads(raw) if raw else None
            raw = self._memory_fallback.get(key)
            return json.loads(raw) if raw else None
        except Exception as exc:
            logger.debug("Cache get error", extra={"key": key, "error": str(exc)})
            return None

    async def set_json(self, key: str, value: Any, ttl_seconds: int = 120) -> None:
        try:
            raw = json.dumps(value, default=str)
            if self._client is not None:
                await self._client.setex(key, ttl_seconds, raw)
            else:
                if len(self._memory_fallback) > 500:
                    self._memory_fallback.clear()
                self._memory_fallback[key] = raw
        except Exception as exc:
            logger.debug("Cache set error", extra={"key": key, "error": str(exc)})

    async def delete_pattern(self, prefix: str) -> None:
        try:
            if self._client is not None:
                keys = [k async for k in self._client.scan_iter(match=f"{prefix}*")]
                if keys:
                    await self._client.delete(*keys)
            else:
                stale = [k for k in self._memory_fallback if k.startswith(prefix)]
                for k in stale:
                    del self._memory_fallback[k]
        except Exception as exc:
            logger.debug("Cache invalidate error", extra={"prefix": prefix, "error": str(exc)})


cache = RedisCache()
