import datetime
import pytest
from httpx import AsyncClient
from app.circuit_breaker import CircuitBreaker
from app.queue import BackgroundJobQueue


def test_circuit_breaker_lifecycle():
    cb = CircuitBreaker("test_service", failure_threshold=2, recovery_timeout_seconds=0.05)
    assert cb.allow_request() is True
    cb.record_failure()
    assert cb.allow_request() is True
    cb.record_failure()
    assert cb.allow_request() is False

    import time
    time.sleep(0.06)
    assert cb.allow_request() is True  # HALF_OPEN
    cb.record_success()
    assert cb.allow_request() is True


@pytest.mark.asyncio
async def test_idempotency_key_prevents_duplicate_goal_contributions_and_splits(client: AsyncClient):
    reg = await client.post(
        "/api/auth/register",
        json={"name": "Idem User", "email": "idem@example.com", "password": "StrongPassword123!"},
        headers={"X-Forwarded-For": "198.51.100.44"},
    )
    assert reg.status_code == 201
    token = reg.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}", "X-Forwarded-For": "198.51.100.44"}

    goal = await client.post(
        "/api/goals",
        json={"name": "Laptop", "target_amount": 50000},
        headers=headers,
    )
    goal_id = goal.json()["id"]

    # Retry identical contribution twice with same Idempotency-Key
    idem_headers = {**headers, "Idempotency-Key": "contrib-retry-001"}
    r1 = await client.patch(f"/api/goals/{goal_id}/contribute", json={"amount": 2500}, headers=idem_headers)
    r2 = await client.patch(f"/api/goals/{goal_id}/contribute", json={"amount": 2500}, headers=idem_headers)
    assert r1.status_code == 200
    assert r2.status_code == 200
    assert r1.json()["saved_amount"] == 2500.0
    assert r2.json()["saved_amount"] == 2500.0

    # Retried transaction creation returns same ID
    txn_headers = {**headers, "Idempotency-Key": "txn-retry-001"}
    payload = {"date": str(datetime.date.today()), "merchant": "Metro", "amount": 60}
    t1 = await client.post("/api/transactions/", json=payload, headers=txn_headers)
    t2 = await client.post("/api/transactions/", json=payload, headers=txn_headers)
    assert t1.status_code == 200
    assert t2.status_code == 200
    assert t1.json()["id"] == t2.json()["id"]


@pytest.mark.asyncio
async def test_background_job_queue_fallback_executes_handler():
    q = BackgroundJobQueue()
    processed = []

    async def handler(payload: dict):
        processed.append(payload)

    q.register("demo_job", handler)
    ok = await q.enqueue("demo_job", {"id": 42})
    assert ok is True
    import asyncio
    await asyncio.sleep(0.05)
    assert processed == [{"id": 42}]
