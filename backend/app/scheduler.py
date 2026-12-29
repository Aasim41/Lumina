import logging
from datetime import datetime, timedelta
from apscheduler.schedulers.asyncio import AsyncIOScheduler
from sqlalchemy.future import select
from app.cache import cache
from app.database import AsyncSessionLocal
from app.models import Subscription, User
from app.services.firebase import send_push_notification

logger = logging.getLogger(__name__)
scheduler = AsyncIOScheduler()


async def check_upcoming_subscriptions():
    """Checks subscriptions billing tomorrow using a distributed Redis lock and joined query."""
    tomorrow = datetime.now() + timedelta(days=1)
    target_day = tomorrow.day
    lock_key = f"lumina:lock:sub_digest:{tomorrow.strftime('%Y%m%d')}"

    if cache._client is not None:
        try:
            acquired = await cache._client.set(lock_key, "1", ex=3600, nx=True)
            if not acquired:
                logger.info("Skipping duplicate subscription digest; lock held by another instance")
                return
        except Exception as exc:
            logger.warning("Redis lock check failed; continuing safely", extra={"error": str(exc)})

    logger.info("Running check_upcoming_subscriptions job")
    async with AsyncSessionLocal() as session:
        result = await session.execute(
            select(Subscription, User)
            .join(User, Subscription.user_id == User.id)
            .where(Subscription.billing_day == target_day)
            .where(User.fcm_token.is_not(None))
        )
        rows = result.all()

        for sub, user in rows:
            title = "Upcoming Subscription"
            body = f"Heads up! Your {sub.merchant} subscription for ₹{sub.amount} is due tomorrow."
            try:
                send_push_notification(user.fcm_token, title, body, data={"type": "subscription"})
            except Exception as exc:
                logger.warning(
                    "Failed to send subscription push notification",
                    extra={"user_id": str(user.id), "error": str(exc)},
                )


scheduler.add_job(check_upcoming_subscriptions, "cron", hour=9, minute=0)


def start_scheduler():
    if not scheduler.running:
        scheduler.start()
        logger.info("Subscription scheduler started")
