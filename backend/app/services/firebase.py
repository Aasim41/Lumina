import json
import logging
from pathlib import Path
import firebase_admin
from firebase_admin import credentials, messaging
from app.circuit_breaker import fcm_breaker
from app.config import settings

logger = logging.getLogger(__name__)


def _init_firebase() -> None:
    if firebase_admin._apps:
        return

    try:
        if settings.FIREBASE_CREDENTIALS_JSON:
            cred_dict = json.loads(settings.FIREBASE_CREDENTIALS_JSON)
            firebase_admin.initialize_app(credentials.Certificate(cred_dict))
            logger.info("Firebase Admin SDK initialized from environment variable")
            return

        root_dir = Path(__file__).parent.parent.parent
        for filename in ("firebase-adminsdk.json", "firebase-adminsdk.json.json"):
            candidate = root_dir / filename
            if candidate.exists():
                firebase_admin.initialize_app(credentials.Certificate(str(candidate)))
                logger.info("Firebase Admin SDK initialized from local secret file")
                return

        logger.warning("Firebase credentials not configured; push notifications disabled")
    except Exception as exc:
        logger.error("Failed to initialize Firebase Admin SDK", extra={"error": str(exc)})


_init_firebase()


def send_push_notification(fcm_token: str, title: str, body: str, data: dict | None = None) -> bool:
    if not firebase_admin._apps:
        logger.debug("Firebase not initialized; skipping push notification")
        return False

    if not fcm_token or not fcm_breaker.allow_request():
        return False

    try:
        message = messaging.Message(
            notification=messaging.Notification(title=title, body=body),
            data=data or {},
            token=fcm_token,
        )
        response = messaging.send(message)
        fcm_breaker.record_success()
        logger.info("Push notification sent", extra={"message_id": response})
        return True
    except Exception as exc:
        fcm_breaker.record_failure()
        logger.warning("Error sending push notification", extra={"error": str(exc)})
        return False
