import pytest
from httpx import AsyncClient
from sqlalchemy.future import select
from app.auth import hash_password, verify_password, create_jwt
from app.config import Settings
from app.models import User


def test_argon2id_password_hashing():
    hashed = hash_password("StrongPass!2026")
    assert hashed.startswith("$argon2id$")
    assert verify_password("StrongPass!2026", hashed) is True
    assert verify_password("WrongPass!2026", hashed) is False


def test_production_config_rejects_default_secrets():
    with pytest.raises(ValueError):
        Settings(
            ENVIRONMENT="production",
            JWT_SECRET="dev-jwt-secret",
            GOOGLE_CLIENT_ID="real-client-id",
        )
    with pytest.raises(ValueError):
        Settings(
            ENVIRONMENT="production",
            JWT_SECRET="x" * 40,
            GOOGLE_CLIENT_ID="dev-mode",
        )
    valid = Settings(
        ENVIRONMENT="production",
        JWT_SECRET="a_very_secure_production_secret_key_over_32_chars",
        GOOGLE_CLIENT_ID="real-client-id.apps.googleusercontent.com",
    )
    assert valid.ENVIRONMENT == "production"


@pytest.mark.asyncio
async def test_register_login_secure_cookie_and_logout(client: AsyncClient):
    res = await client.post(
        "/api/auth/register",
        json={
            "name": "Alice",
            "email": "alice@example.com",
            "password": "StrongPassword123!",
            "monthly_budget": 15000,
        },
    )
    assert res.status_code == 201
    data = res.json()
    assert data["user"]["email"] == "alice@example.com"
    assert data["user"]["role"] == "user"
    assert "access_token" in data

    # HttpOnly + SameSite cookie must be set
    set_cookie = res.headers.get("set-cookie", "").lower()
    assert "lumina_access_token=" in set_cookie
    assert "httponly" in set_cookie
    assert "samesite=lax" in set_cookie

    # Duplicate email returns 409
    dup = await client.post(
        "/api/auth/register",
        json={
            "name": "Alice 2",
            "email": "alice@example.com",
            "password": "StrongPassword123!",
        },
    )
    assert dup.status_code == 409

    # Wrong password rejected
    bad_login = await client.post(
        "/api/auth/login",
        json={"email": "alice@example.com", "password": "wrong-password"},
    )
    assert bad_login.status_code == 401

    # Valid login sets cookie and allows cookie-authenticated request
    login = await client.post(
        "/api/auth/login",
        json={"email": "alice@example.com", "password": "StrongPassword123!"},
    )
    assert login.status_code == 200
    me = await client.get("/api/users/me")
    assert me.status_code == 200
    assert me.json()["email"] == "alice@example.com"

    # Security headers present
    assert me.headers.get("x-content-type-options") == "nosniff"
    assert me.headers.get("x-frame-options") == "DENY"

    # Logout clears cookie
    out = await client.post("/api/auth/logout")
    assert out.status_code == 200


@pytest.mark.asyncio
async def test_rbac_blocks_non_admin_and_allows_admin(client: AsyncClient, db):
    reg = await client.post(
        "/api/auth/register",
        json={
            "name": "Bob",
            "email": "bob@example.com",
            "password": "StrongPassword123!",
        },
    )
    assert reg.status_code == 201
    user_token = reg.json()["access_token"]

    # Normal user forbidden from admin endpoints
    res_forbidden = await client.get(
        "/api/admin/stats",
        headers={"Authorization": f"Bearer {user_token}"},
    )
    assert res_forbidden.status_code == 403

    # Elevate Bob to admin in DB and verify access
    user_row = (await db.execute(select(User).where(User.email == "bob@example.com"))).scalar_one()
    user_row.role = "admin"
    await db.commit()

    admin_token = create_jwt(str(user_row.id), user_row.email, "admin")
    res_ok = await client.get(
        "/api/admin/stats",
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert res_ok.status_code == 200
    assert res_ok.json()["total_users"] >= 1


@pytest.mark.asyncio
async def test_malformed_uuid_returns_422_not_500(client: AsyncClient):
    reg = await client.post(
        "/api/auth/register",
        json={
            "name": "Carol",
            "email": "carol@example.com",
            "password": "StrongPassword123!",
        },
    )
    token = reg.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    r1 = await client.delete("/api/debts/not-a-uuid", headers=headers)
    r2 = await client.delete("/api/budgets/not-a-uuid", headers=headers)
    r3 = await client.delete("/api/subscriptions/not-a-uuid", headers=headers)
    assert r1.status_code == 422
    assert r2.status_code == 422
    assert r3.status_code == 422


@pytest.mark.asyncio
async def test_auth_rate_limit_triggers_429(client: AsyncClient):
    # Auth endpoints are limited to 10/minute; use an isolated forwarded IP
    statuses = []
    for i in range(12):
        r = await client.post(
            "/api/auth/login",
            json={"email": f"rate{i}@example.com", "password": "bad"},
            headers={"X-Forwarded-For": "203.0.113.99"},
        )
        statuses.append(r.status_code)
    assert 429 in statuses
