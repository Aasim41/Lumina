import bisect
import contextvars
import json
import logging
import time
import uuid
from collections import defaultdict, deque
from datetime import datetime, timezone
from fastapi import FastAPI, Request
from prometheus_client import CONTENT_TYPE_LATEST, Counter, Histogram, generate_latest
from starlette.responses import JSONResponse, Response
from app.config import settings

request_id_ctx: contextvars.ContextVar[str] = contextvars.ContextVar("request_id", default="-")


class JSONLogFormatter(logging.Formatter):
    """Formats Python log records as single-line JSON for log aggregation."""

    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            "request_id": request_id_ctx.get("-"),
        }
        for key in ("method", "path", "status_code", "duration_ms", "error", "user_id", "message_id"):
            val = getattr(record, key, None)
            if val is not None:
                payload[key] = val
        if record.exc_info:
            payload["exception"] = self.formatException(record.exc_info)
        return json.dumps(payload, default=str)


def configure_logging() -> None:
    root = logging.getLogger()
    root.setLevel(logging.INFO)
    handler = logging.StreamHandler()
    handler.setFormatter(JSONLogFormatter())
    root.handlers = [handler]


HTTP_REQUEST_COUNT = Counter(
    "lumina_http_requests_total",
    "Total HTTP requests",
    ["method", "path", "status_code"],
)

HTTP_REQUEST_LATENCY = Histogram(
    "lumina_http_request_duration_seconds",
    "HTTP request latency in seconds",
    ["method", "path"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0),
)


class LatencyTracker:
    """Tracks recent request durations per normalized path for live p95 reporting."""

    def __init__(self, max_samples: int = 500) -> None:
        self._samples: dict[str, deque[float]] = defaultdict(lambda: deque(maxlen=max_samples))

    def record(self, route: str, duration_ms: float) -> None:
        self._samples[route].append(duration_ms)

    def percentile(self, route: str, pct: float = 0.95) -> float:
        vals = sorted(self._samples.get(route, ()))
        if not vals:
            return 0.0
        idx = max(0, min(len(vals) - 1, int(round((len(vals) - 1) * pct))))
        return round(vals[idx], 2)

    def summary(self) -> dict[str, dict[str, float]]:
        out: dict[str, dict[str, float]] = {}
        for route, dq in self._samples.items():
            vals = sorted(dq)
            if not vals:
                continue
            p50_idx = int((len(vals) - 1) * 0.50)
            p95_idx = bisect.bisect_left(vals, vals[int((len(vals) - 1) * 0.95)])
            p95_idx = min(len(vals) - 1, p95_idx)
            out[route] = {
                "count": float(len(vals)),
                "p50_ms": round(vals[p50_idx], 2),
                "p95_ms": round(vals[p95_idx], 2),
                "max_ms": round(vals[-1], 2),
            }
        return out


latency_tracker = LatencyTracker()


def setup_opentelemetry(app: FastAPI, sync_engine) -> None:
    """Configure OpenTelemetry tracing for FastAPI & SQLAlchemy safely."""
    try:
        from opentelemetry import trace
        from opentelemetry.sdk.resources import Resource
        from opentelemetry.sdk.trace import TracerProvider
        from opentelemetry.sdk.trace.export import BatchSpanProcessor, ConsoleSpanExporter
        from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
        from opentelemetry.instrumentation.sqlalchemy import SQLAlchemyInstrumentor

        resource = Resource.create({"service.name": settings.OTEL_SERVICE_NAME})
        provider = TracerProvider(resource=resource)

        if settings.OTEL_EXPORTER_OTLP_ENDPOINT:
            from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter

            exporter = OTLPSpanExporter(endpoint=settings.OTEL_EXPORTER_OTLP_ENDPOINT)
            provider.add_span_processor(BatchSpanProcessor(exporter))
        elif settings.ENVIRONMENT.lower() == "development":
            # Avoid noisy console dumps unless explicitly requested
            pass

        trace.set_tracer_provider(provider)
        FastAPIInstrumentor.instrument_app(app, excluded_urls="health,metrics")
        SQLAlchemyInstrumentor().instrument(engine=sync_engine)
    except Exception as exc:
        logging.getLogger(__name__).warning("OpenTelemetry setup skipped", extra={"error": str(exc)})


def metrics_response() -> Response:
    return Response(content=generate_latest(), media_type=CONTENT_TYPE_LATEST)


def new_request_id(request: Request) -> str:
    return request.headers.get("X-Request-ID") or str(uuid.uuid4())
