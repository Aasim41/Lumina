import logging
from datetime import datetime, timedelta, timezone
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError, InvalidHashError
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token
from jose import JWTError, jwt
from app.config import settings

logger = logging.getLogger(__name__)

# OWASP-aligned Argon2id parameters
_password_hasher = PasswordHasher(
    time_cost=3,
    memory_cost=65536,
    parallelism=4,
    hash_len=32,
    salt_len=16,
)


def hash_password(password: str) -> str:
    """Hash a plaintext password using Argon2id."""
    return _password_hasher.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a plaintext password against a stored Argon2id hash."""
    if not hashed_password:
        return False
    try:
        return _password_hasher.verify(hashed_password, plain_password)
    except (VerifyMismatchError, InvalidHashError):
        return False


def needs_password_rehash(hashed_password: str) -> bool:
    try:
        return _password_hasher.check_needs_rehash(hashed_password)
    except Exception:
        return False


def verify_google_token(token: str) -> dict:
    if settings.GOOGLE_CLIENT_ID == "dev-mode":
        if settings.ENVIRONMENT.lower() == "production":
            logger.error("Google OAuth rejected: dev-mode cannot be enabled in production")
            return {}
        logger.warning("Using dev-mode auth bypass in non-production environment")
        return {
            "sub": "dev-user-123",
            "email": "dev@example.com",
            "name": "Dev User",
            "picture": None,
        }

    try:
        idinfo = id_token.verify_oauth2_token(
            token,
            google_requests.Request(),
            settings.GOOGLE_CLIENT_ID,
            clock_skew_in_seconds=30,
        )
        return idinfo
    except ValueError as exc:
        logger.warning("Google token verification failed", extra={"error": str(exc)})
        return {}


def create_jwt(user_id: str, email: str, role: str = "user") -> str:
    now = datetime.now(timezone.utc)
    expire = now + timedelta(hours=settings.JWT_EXPIRY_HOURS)
    to_encode = {
        "sub": str(user_id),
        "email": email,
        "role": role,
        "iat": now,
        "exp": expire,
    }
    return jwt.encode(to_encode, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)


def decode_jwt(token: str) -> dict:
    try:
        return jwt.decode(token, settings.JWT_SECRET, algorithms=[settings.JWT_ALGORITHM])
    except JWTError as exc:
        logger.debug("JWT decode error", extra={"error": str(exc)})
        return {}
