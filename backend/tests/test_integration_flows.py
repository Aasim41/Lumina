import datetime
import pytest
from httpx import AsyncClient
from sqlalchemy.future import select
from app.auth import create_jwt
from app.models import User


@pytest.mark.asyncio
async def test_end_to_end_financial_workflow(client: AsyncClient, db):
    # 1. Register user
    reg = await client.post(
        "/api/auth/register",
        json={
            "name": "Integration User",
            "email": "e2e_flow@example.com",
            "password": "StrongPassword123!",
            "monthly_budget": 20000,
        },
        headers={"X-Forwarded-For": "198.51.100.10"},
    )
    assert reg.status_code == 201
    token = reg.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}", "X-Forwarded-For": "198.51.100.10"}

    # 2. Update profile / monthly budget
    me_patch = await client.patch(
        "/api/users/me",
        json={"monthly_budget": 25000, "user_persona": "unmarried_employee"},
        headers=headers,
    )
    assert me_patch.status_code == 200
    assert me_patch.json()["monthly_budget"] == 25000.0

    # 3. Create transaction & verify duplicate suppression
    today_str = str(datetime.date.today())
    txn1 = await client.post(
        "/api/transactions/",
        json={"date": today_str, "merchant": "Zomato Order", "amount": 450, "category": "Food & Dining"},
        headers=headers,
    )
    assert txn1.status_code == 200
    txn_id = txn1.json()["id"]

    txn_dup = await client.post(
        "/api/transactions/",
        json={"date": today_str, "merchant": "Zomato Order", "amount": 450, "category": "Food & Dining"},
        headers=headers,
    )
    assert txn_dup.status_code == 200
    assert txn_dup.json()["id"] == txn_id

    # 4. Category budget reflects spent amount
    budget = await client.post(
        "/api/budgets/",
        json={"category": "Food & Dining", "amount": 2000},
        headers=headers,
    )
    assert budget.status_code == 200
    assert budget.json()["spent_this_month"] == 450.0

    # 5. Split bill + Friend balances calculation
    split = await client.post(
        "/api/splits/",
        json={
            "title": "Dinner",
            "total_amount": 900,
            "date": today_str,
            "category": "Food & Dining",
            "payer_name": "You",
            "members": [{"name": "Rohan", "share_amount": 450}],
        },
        headers=headers,
    )
    assert split.status_code == 200
    bal = await client.get("/api/splits/balances", headers=headers)
    assert bal.status_code == 200
    assert bal.json()[0]["name"] == "Rohan"
    assert bal.json()[0]["net_balance"] == 450.0

    # 6. Financial Goal + Contribute
    goal = await client.post(
        "/api/goals",
        json={"name": "Emergency Fund", "target_amount": 10000},
        headers=headers,
    )
    assert goal.status_code == 200
    goal_id = goal.json()["id"]
    contrib = await client.patch(
        f"/api/goals/{goal_id}/contribute",
        json={"amount": 5000},
        headers=headers,
    )
    assert contrib.status_code == 200
    assert contrib.json()["progress_percent"] == 50.0

    # 7. Analytics summary, insights, health & prometheus metrics
    summary = await client.get("/api/analytics/summary", headers=headers)
    assert summary.status_code == 200
    assert summary.json()["total_this_month"] == 450.0

    insights = await client.get("/api/insights/", headers=headers)
    assert insights.status_code == 200
    assert len(insights.json()) >= 1

    health = await client.get("/api/health")
    assert health.status_code == 200
    assert "version" in health.json()
    assert "X-Request-ID" in health.headers

    metrics = await client.get("/metrics")
    assert metrics.status_code == 200
    assert "lumina_http_request_duration_seconds" in metrics.text

    # 8. Admin latency metrics endpoint (RBAC protected)
    user_row = (await db.execute(select(User).where(User.email == "e2e_flow@example.com"))).scalar_one()
    user_row.role = "admin"
    await db.commit()
    admin_headers = {"Authorization": f"Bearer {create_jwt(str(user_row.id), user_row.email, 'admin')}"}
    lat = await client.get("/api/admin/latency", headers=admin_headers)
    assert lat.status_code == 200
    assert "/api/transactions/" in lat.json()["routes"]
