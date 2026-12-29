from uuid import UUID
from typing import Optional
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from app.auth import decode_jwt
from app.config import settings
from app.database import get_db
from app.models import User

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)


def parse_uuid(value: str | UUID, field_name: str = "id") -> UUID:
    """Safely parse string UUIDs from path/query parameters to prevent 500 ValueError crashes."""
    if isinstance(value, UUID):
        return value
    try:
        return UUID(str(value))
    except (ValueError, TypeError):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Invalid UUID for {field_name}",
        )


def _extract_bearer_token(request: Request, header_token: Optional[str]) -> Optional[str]:
    if header_token:
        return header_token
    cookie_val = request.cookies.get(settings.ACCESS_COOKIE_NAME)
    if not cookie_val:
        return None
    if cookie_val.startswith("Bearer "):
        return cookie_val[7:].strip()
    return cookie_val.strip()


async def get_current_user(
    request: Request,
    token: Optional[str] = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )

    raw_token = _extract_bearer_token(request, token)
    if not raw_token:
        raise credentials_exception

    payload = decode_jwt(raw_token)
    if not payload:
        raise credentials_exception

    user_id = payload.get("sub")
    if not user_id:
        raise credentials_exception

    try:
        parsed_uid = UUID(str(user_id))
    except (ValueError, TypeError):
        raise credentials_exception

    result = await db.execute(select(User).where(User.id == parsed_uid))
    user = result.scalar_one_or_none()

    if user is None:
        raise credentials_exception

    return user


def require_roles(*allowed_roles: str):
    """FastAPI dependency enforcing RBAC roles with least-privilege default."""

    async def role_dependency(current_user: User = Depends(get_current_user)) -> User:
        user_role = getattr(current_user, "role", "user") or "user"
        if user_role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Insufficient permissions for this action",
            )
        return current_user

    return role_dependency
