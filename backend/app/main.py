import asyncio
import logging
import time
from contextlib import asynccontextmanager
from brotli_asgi import BrotliMiddleware
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware
from sqlalchemy import text
from app.cache import cache
from app.config import settings
from app.database import AsyncSessionLocal, engine, init_db
from app.queue import job_queue
from app.services.firebase import send_push_notification
from app.observability import (
    HTTP_REQUEST_COUNT,
    HTTP_REQUEST_LATENCY,
    configure_logging,
    latency_tracker,
    metrics_response,
    new_request_id,
    request_id_ctx,
    setup_opentelemetry,
)
from app.rate_limit import limiter
from app.routers import (
    admin,
    alerts,
    analytics,
    auth,
    budgets,
    chat,
    currency,
    debts,
    forecast,
    goals,
    insights,
    investments,
    mystery,
    roast,
    settings as settings_router,
    splits,
    subscriptions,
    transactions,
    upload,
    users,
    wishlist,
)
from app.scheduler import start_scheduler
from app.services.categorizer import load_model


configure_logging()
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    await cache.connect()

    async def _push_job(payload: dict) -> None:
        import asyncio
        await asyncio.to_thread(
            send_push_notification,
            payload.get("fcm_token", ""),
            payload.get("title", ""),
            payload.get("body", ""),
            payload.get("data"),
        )

    job_queue.register("send_push", _push_job)
    load_model()
    if settings.ENABLE_IN_PROCESS_SCHEDULER:
        start_scheduler()
    yield
    await cache.close()


app = FastAPI(title="Lumina API", version="1.0.0", lifespan=lifespan)
setup_opentelemetry(app, engine.sync_engine)

app.state.limiter = limiter


async def _rate_limit_handler(request: Request, exc: RateLimitExceeded):
    return JSONResponse(
        status_code=429,
        content={"detail": "Too many requests. Please slow down."},
    )


app.add_exception_handler(RateLimitExceeded, _rate_limit_handler)
app.add_middleware(SlowAPIMiddleware)


@app.middleware("http")
async def observability_and_timeout_middleware(request: Request, call_next):
    req_id = new_request_id(request)
    token = request_id_ctx.set(req_id)
    start = time.perf_counter()
    route_path = request.url.path
    status_code = 500
    try:
        response = await asyncio.wait_for(
            call_next(request),
            timeout=max(5.0, settings.REQUEST_TIMEOUT_SECONDS * 2),
        )
        status_code = response.status_code
        response.headers.setdefault("X-Request-ID", req_id)
        return response
    except asyncio.TimeoutError:
        status_code = 504
        logger.error(
            "Inbound request timed out",
            extra={"method": request.method, "path": route_path, "status_code": 504},
        )
        return JSONResponse(
            status_code=504,
            content={"detail": "Request timeout", "request_id": req_id},
            headers={"X-Request-ID": req_id},
        )
    finally:
        duration_s = time.perf_counter() - start
        duration_ms = round(duration_s * 1000, 2)
        if route_path not in ("/metrics", "/api/health"):
            HTTP_REQUEST_COUNT.labels(request.method, route_path, str(status_code)).inc()
            HTTP_REQUEST_LATENCY.labels(request.method, route_path).observe(duration_s)
            latency_tracker.record(route_path, duration_ms)
            logger.info(
                "HTTP request completed",
                extra={
                    "method": request.method,
                    "path": route_path,
                    "status_code": status_code,
                    "duration_ms": duration_ms,
                },
            )
        request_id_ctx.reset(token)


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "geolocation=(), microphone=(), camera=(self)")
    if settings.ENVIRONMENT.lower() == "production":
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    return response


app.add_middleware(BrotliMiddleware, quality=4, minimum_size=400, gzip_fallback=True)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Idempotency-Key", "X-Request-ID"],
)

app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(upload.router)
app.include_router(transactions.router)
app.include_router(analytics.router)
app.include_router(forecast.router)
app.include_router(users.router)
app.include_router(subscriptions.router)
app.include_router(roast.router)
app.include_router(mystery.router)
app.include_router(insights.router)
app.include_router(wishlist.router)
app.include_router(splits.router)
app.include_router(currency.router)
app.include_router(chat.router)
app.include_router(budgets.router)
app.include_router(settings_router.router)
app.include_router(debts.router)
app.include_router(investments.router)
app.include_router(goals.router)
app.include_router(alerts.router)


@app.get("/")
@app.get("/api/health")
async def health_check():
    db_ok = False
    try:
        async with AsyncSessionLocal() as session:
            await asyncio.wait_for(session.execute(text("SELECT 1")), timeout=2.0)
            db_ok = True
    except Exception as exc:
        logger.error("Database health check failed", extra={"error": str(exc)})

    redis_ok = await cache.ping()
    status_str = "ok" if db_ok else "degraded"
    return {
        "status": status_str,
        "version": "1.0.0",
        "database": "up" if db_ok else "down",
        "redis": "up" if redis_ok else "fallback",
    }


@app.get("/metrics", include_in_schema=False)
async def prometheus_metrics():
    return metrics_response()
