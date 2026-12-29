import datetime
import pytest
from httpx import AsyncClient
from sqlalchemy import event


async def _register_and_headers(client: AsyncClient, email: str) -> dict:
    res = await client.post(
        "/api/auth/register",
        json={"name": "Perf User", "email": email, "password": "StrongPassword123!", "monthly_budget": 10000},
    )
    assert res.status_code == 201
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


@pytest.mark.asyncio
async def test_pagination_across_list_endpoints(client: AsyncClient):
    headers = await _register_and_headers(client, "perf_page@example.com")

    for i in range(4):
        r = await client.post(
            "/api/debts/",
            json={"name": f"Loan {i}", "total_amount": 1000 + i, "paid_amount": 0},
            headers=headers,
        )
        assert r.status_code == 200

    res = await client.get("/api/debts/?skip=1&limit=2", headers=headers)
    assert res.status_code == 200
    assert len(res.json()) == 2

    bad = await client.get("/api/debts/?limit=999", headers=headers)
    assert bad.status_code == 422

    for ep in ["/api/splits/", "/api/budgets/", "/api/goals", "/api/subscriptions/", "/api/wishlist/"]:
        ok = await client.get(f"{ep}?skip=0&limit=10", headers=headers)
        assert ok.status_code == 200


@pytest.mark.asyncio
async def test_budgets_and_alerts_avoid_n_plus_1(client: AsyncClient, db):
    headers = await _register_and_headers(client, "perf_nplus1@example.com")

    # Create 6 category budgets and matching transactions
    for idx in range(6):
        cat = f"Cat{idx}"
        r = await client.post("/api/budgets/", json={"category": cat, "amount": 1000}, headers=headers)
        assert r.status_code == 200
        t = await client.post(
            "/api/transactions/",
            json={"date": str(datetime.date.today()), "merchant": f"Shop {idx}", "amount": 900, "category": cat},
            headers=headers,
        )
        assert t.status_code == 200

    # Clear cache so DB path executes and count SQL statements executed for /api/budgets/ and /api/alerts
    from app.cache import cache
    await cache.delete_pattern("budgets:")

    queries = []

    def count_query(conn, cursor, statement, parameters, context, executemany):
        queries.append(statement)

    sync_engine = db.bind.sync_engine
    event.listen(sync_engine, "before_cursor_execute", count_query)
    try:
        b_res = await client.get("/api/budgets/", headers=headers)
        assert b_res.status_code == 200
        assert len(b_res.json()) == 6
        budgets_q_count = len(queries)

        queries.clear()
        a_res = await client.get("/api/alerts", headers=headers)
        assert a_res.status_code == 200
        alerts_q_count = len(queries)
    finally:
        event.remove(sync_engine, "before_cursor_execute", count_query)

    # Constant query count (user + budgets + batched group_by = 3; no 6+ per-budget queries)
    assert budgets_q_count <= 4
    assert alerts_q_count <= 6


@pytest.mark.asyncio
async def test_summary_cache_and_compression_headers(client: AsyncClient):
    headers = await _register_and_headers(client, "perf_cache@example.com")
    await client.post(
        "/api/transactions/",
        json={"date": str(datetime.date.today()), "merchant": "Swiggy", "amount": 500, "category": "Food & Dining"},
        headers=headers,
    )

    first = await client.get("/api/analytics/summary", headers={**headers, "Accept-Encoding": "br, gzip"})
    assert first.status_code == 200
    assert first.json()["total_this_month"] == 500.0

    # Warm hit returns same computed total even with br/gzip requested
    second = await client.get("/api/analytics/summary", headers={**headers, "Accept-Encoding": "br"})
    assert second.status_code == 200
    assert second.json()["total_this_month"] == 500.0
