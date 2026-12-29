import datetime
import re
import uuid
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from app.auth import (
    create_jwt,
    hash_password,
    needs_password_rehash,
    verify_google_token,
    verify_password,
)
from app.config import settings
from app.database import get_db
from app.models import User
from app.rate_limit import limiter
from app.schemas import (
    AuthResponse,
    GoogleAuthRequest,
    GuestAuthRequest,
    LoginRequest,
    RegisterRequest,
    UserResponse,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])

EMAIL_REGEX = re.compile(r"^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$")


def _set_auth_cookie(response: Response, access_token: str) -> None:
    response.set_cookie(
        key=settings.ACCESS_COOKIE_NAME,
        value=f"Bearer {access_token}",
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
        max_age=settings.JWT_EXPIRY_HOURS * 3600,
        path="/",
    )


@router.post("/google", response_model=AuthResponse)
@limiter.limit("10/minute")
async def auth_google(
    request: Request,
    payload: GoogleAuthRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    idinfo = verify_google_token(payload.id_token)
    if not idinfo:
        raise HTTPException(status_code=400, detail="Invalid Google token")

    google_id = idinfo.get("sub")
    email = (idinfo.get("email") or "").strip().lower()
    name = idinfo.get("name") or "User"
    avatar_url = idinfo.get("picture")

    result = await db.execute(select(User).where(User.google_id == google_id))
    user = result.scalar_one_or_none()

    if not user:
        user = User(
            google_id=google_id,
            email=email,
            name=name,
            avatar_url=avatar_url,
            role="user",
        )
        db.add(user)
        await db.commit()
        await db.refresh(user)

    access_token = create_jwt(str(user.id), user.email, user.role or "user")
    _set_auth_cookie(response, access_token)

    return AuthResponse(
        access_token=access_token,
        user=UserResponse.model_validate(user),
    )


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
@limiter.limit("10/minute")
async def register_user(
    request: Request,
    payload: RegisterRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    email = payload.email.strip().lower()
    if not EMAIL_REGEX.match(email):
        raise HTTPException(status_code=422, detail="Invalid email address")

    existing = await db.execute(select(User).where(User.email == email))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=409, detail="Email is already registered")

    user = User(
        email=email,
        name=payload.name.strip(),
        password_hash=hash_password(payload.password),
        role="user",
        monthly_budget=payload.monthly_budget or 0.0,
        last_budget_update=datetime.date.today(),
        user_persona=payload.user_persona or "unmarried_employee",
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)

    access_token = create_jwt(str(user.id), user.email, user.role or "user")
    _set_auth_cookie(response, access_token)

    return AuthResponse(
        access_token=access_token,
        user=UserResponse.model_validate(user),
    )


@router.post("/login", response_model=AuthResponse)
@limiter.limit("10/minute")
async def login_user(
    request: Request,
    payload: LoginRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    email = payload.email.strip().lower()
    result = await db.execute(select(User).where(User.email == email))
    user = result.scalar_one_or_none()

    if not user or not user.password_hash or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    if needs_password_rehash(user.password_hash):
        user.password_hash = hash_password(payload.password)
        db.add(user)
        await db.commit()
        await db.refresh(user)

    access_token = create_jwt(str(user.id), user.email, user.role or "user")
    _set_auth_cookie(response, access_token)

    return AuthResponse(
        access_token=access_token,
        user=UserResponse.model_validate(user),
    )


@router.post("/guest", response_model=AuthResponse)
@limiter.limit("10/minute")
async def auth_guest(
    request: Request,
    payload: GuestAuthRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    guest_id = str(uuid.uuid4())
    google_id = f"guest-{guest_id}"
    email = f"guest-{guest_id}@lumina.app"

    user = User(
        google_id=google_id,
        email=email,
        name=payload.name.strip(),
        role="user",
        age=payload.age,
        dob=payload.dob,
        monthly_budget=payload.monthly_budget,
        last_budget_update=datetime.date.today(),
        user_persona=payload.user_persona or "unmarried_employee",
    )

    db.add(user)
    await db.commit()
    await db.refresh(user)

    access_token = create_jwt(str(user.id), user.email, user.role or "user")
    _set_auth_cookie(response, access_token)

    return AuthResponse(
        access_token=access_token,
        user=UserResponse.model_validate(user),
    )


@router.post("/logout")
async def logout(response: Response):
    response.delete_cookie(
        key=settings.ACCESS_COOKIE_NAME,
        path="/",
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite=settings.COOKIE_SAMESITE,
    )
    return {"status": "logged_out"}
