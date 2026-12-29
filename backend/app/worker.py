import asyncio
import logging
import signal
from app.cache import cache
from app.database import init_db
from app.observability import configure_logging
from app.queue import job_queue
from app.scheduler import check_upcoming_subscriptions, scheduler
from app.services.firebase import send_push_notification

logger = logging.getLogger(__name__)


async def _handle_push_notification(payload: dict) -> None:
    await asyncio.to_thread(
        send_push_notification,
        payload.get("fcm_token", ""),
        payload.get("title", ""),
        payload.get("body", ""),
        payload.get("data"),
    )


async def _handle_subscription_digest(_payload: dict) -> None:
    await check_upcoming_subscriptions()


def register_default_jobs() -> None:
    job_queue.register("send_push", _handle_push_notification)
    job_queue.register("subscription_digest", _handle_subscription_digest)


async def run_worker() -> None:
    configure_logging()
    await init_db()
    await cache.connect()
    register_default_jobs()

    if not scheduler.running:
        scheduler.start()
        logger.info("Dedicated worker scheduler started")

    stop_event = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop_event.set)
        except NotImplementedError:
            pass

    logger.info("Background worker started and listening for queued jobs")
    try:
        while not stop_event.is_set():
            try:
                await job_queue.process_one(timeout_seconds=2)
            except Exception as exc:
                logger.warning("Worker loop error", extra={"error": str(exc)})
                await asyncio.sleep(1)
    finally:
        if scheduler.running:
            scheduler.shutdown(wait=False)
        await cache.close()
        logger.info("Background worker stopped")


if __name__ == "__main__":
    asyncio.run(run_worker())
