import asyncio
import json
import logging
from typing import Any, Awaitable, Callable
from app.cache import cache

logger = logging.getLogger(__name__)

QUEUE_KEY = "lumina:jobs:default"


class BackgroundJobQueue:
    """Redis-backed asynchronous job queue with local async task fallback."""

    def __init__(self) -> None:
        self._handlers: dict[str, Callable[[dict[str, Any]], Awaitable[None]]] = {}

    def register(self, job_type: str, handler: Callable[[dict[str, Any]], Awaitable[None]]) -> None:
        self._handlers[job_type] = handler

    async def enqueue(self, job_type: str, payload: dict[str, Any]) -> bool:
        job = {"type": job_type, "payload": payload}
        if cache._client is not None:
            try:
                await cache._client.lpush(QUEUE_KEY, json.dumps(job, default=str))
                logger.info("Job enqueued to Redis", extra={"message_id": job_type})
                return True
            except Exception as exc:
                logger.warning("Redis enqueue failed; falling back to local task", extra={"error": str(exc)})

        handler = self._handlers.get(job_type)
        if handler:
            asyncio.create_task(self._safe_run(job_type, handler, payload))
            return True
        return False

    async def _safe_run(
        self,
        job_type: str,
        handler: Callable[[dict[str, Any]], Awaitable[None]],
        payload: dict[str, Any],
    ) -> None:
        try:
            await handler(payload)
        except Exception as exc:
            logger.error("Background job failed", extra={"message_id": job_type, "error": str(exc)})

    async def process_one(self, timeout_seconds: int = 5) -> bool:
        if cache._client is None:
            await asyncio.sleep(timeout_seconds)
            return False
        item = await cache._client.brpop(QUEUE_KEY, timeout=timeout_seconds)
        if not item:
            return False
        _, raw_job = item
        job = json.loads(raw_job)
        job_type = job.get("type", "")
        handler = self._handlers.get(job_type)
        if handler:
            await self._safe_run(job_type, handler, job.get("payload", {}))
            return True
        logger.warning("No handler registered for job", extra={"message_id": job_type})
        return False


job_queue = BackgroundJobQueue()
