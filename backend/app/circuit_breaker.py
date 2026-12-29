import logging
import time
from enum import Enum

logger = logging.getLogger(__name__)


class CircuitState(str, Enum):
    CLOSED = "closed"
    OPEN = "open"
    HALF_OPEN = "half_open"


class CircuitOpenError(Exception):
    """Raised when an external dependency circuit breaker is open."""


class CircuitBreaker:
    """Lightweight async/sync-safe circuit breaker to isolate failing external services."""

    def __init__(
        self,
        name: str,
        failure_threshold: int = 3,
        recovery_timeout_seconds: float = 30.0,
    ) -> None:
        self.name = name
        self.failure_threshold = failure_threshold
        self.recovery_timeout_seconds = recovery_timeout_seconds
        self.state = CircuitState.CLOSED
        self.failure_count = 0
        self.opened_at = 0.0

    def allow_request(self) -> bool:
        if self.state == CircuitState.CLOSED:
            return True
        if self.state == CircuitState.OPEN:
            if (time.monotonic() - self.opened_at) >= self.recovery_timeout_seconds:
                self.state = CircuitState.HALF_OPEN
                logger.info("Circuit half-open probe", extra={"message_id": self.name})
                return True
            return False
        # HALF_OPEN allows probe
        return True

    def record_success(self) -> None:
        if self.state != CircuitState.CLOSED or self.failure_count > 0:
            logger.info("Circuit recovered to CLOSED", extra={"message_id": self.name})
        self.state = CircuitState.CLOSED
        self.failure_count = 0

    def record_failure(self) -> None:
        self.failure_count += 1
        if self.state == CircuitState.HALF_OPEN or self.failure_count >= self.failure_threshold:
            self.state = CircuitState.OPEN
            self.opened_at = time.monotonic()
            logger.warning(
                "Circuit opened after repeated failures",
                extra={"message_id": self.name},
            )

    def reset(self) -> None:
        self.state = CircuitState.CLOSED
        self.failure_count = 0
        self.opened_at = 0.0


groq_breaker = CircuitBreaker("groq_advisor", failure_threshold=3, recovery_timeout_seconds=30.0)
yfinance_breaker = CircuitBreaker("yfinance_market", failure_threshold=3, recovery_timeout_seconds=45.0)
fcm_breaker = CircuitBreaker("firebase_fcm", failure_threshold=5, recovery_timeout_seconds=60.0)
