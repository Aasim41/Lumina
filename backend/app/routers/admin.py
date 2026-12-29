from typing import List
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from app.database import get_db
from app.dependencies import parse_uuid, require_roles
from app.models import Transaction, User
from app.observability import latency_tracker
from app.schemas import UserResponse

router = APIRouter(prefix="/api/admin", tags=["admin"])

VALID_ROLES = {"user", "premium", "admin"}


class RoleUpdateRequest(BaseModel):
    role: str


@router.get("/users", response_model=List[UserResponse])
async def list_users_admin(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    _admin: User = Depends(require_roles("admin")),
):
    result = await db.execute(
        select(User).order_by(User.created_at.desc()).offset(skip).limit(limit)
    )
    return result.scalars().all()


@router.patch("/users/{user_id}/role", response_model=UserResponse)
async def update_user_role_admin(
    user_id: str,
    body: RoleUpdateRequest,
    db: AsyncSession = Depends(get_db),
    _admin: User = Depends(require_roles("admin")),
):
    if body.role not in VALID_ROLES:
        raise HTTPException(status_code=422, detail=f"Invalid role. Allowed: {sorted(VALID_ROLES)}")

    target_uid: UUID = parse_uuid(user_id, "user_id")
    result = await db.execute(select(User).where(User.id == target_uid))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    user.role = body.role
    await db.commit()
    await db.refresh(user)
    return user


@router.get("/stats")
async def system_stats_admin(
    db: AsyncSession = Depends(get_db),
    _admin: User = Depends(require_roles("admin")),
):
    user_count = (await db.execute(select(func.count(User.id)))).scalar() or 0
    txn_count = (await db.execute(select(func.count(Transaction.id)))).scalar() or 0
    return {"total_users": int(user_count), "total_transactions": int(txn_count)}


@router.get("/latency")
async def latency_summary_admin(_admin: User = Depends(require_roles("admin"))):
    """Return in-process p50/p95/max API latency per route."""
    return {"routes": latency_tracker.summary()}
