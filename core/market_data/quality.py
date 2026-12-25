"""Explicit data-quality checks; valid storage does not imply tradability."""

from dataclasses import asdict, dataclass
from decimal import Decimal
from enum import StrEnum
from collections.abc import Callable

from core.contracts.v1 import MarketObservation
from core.market_data.dexscreener import NATIVE_USDC_BASE


class QualitySeverity(StrEnum):
    WARNING = "warning"
    ERROR = "error"


class QualityCode(StrEnum):
    RECEIPT_IN_FUTURE = "receipt_in_future"
    RECEIPT_TOO_OLD = "receipt_too_old"
    SOURCE_TIMESTAMP_MISSING = "source_timestamp_missing"
    SOURCE_TIMESTAMP_IN_FUTURE = "source_timestamp_in_future"
    SOURCE_TIMESTAMP_TOO_OLD = "source_timestamp_too_old"
    LIQUIDITY_UNAVAILABLE = "liquidity_unavailable"
    LIQUIDITY_BELOW_MINIMUM = "liquidity_below_minimum"
    QUOTE_TOKEN_NOT_ALLOWED = "quote_token_not_allowed"


@dataclass(frozen=True, slots=True)
class QualityIssue:
    code: QualityCode
    severity: QualitySeverity
    message: str


@dataclass(frozen=True, slots=True)
class MarketDataQualityReport:
    observation_id: str
    evaluated_at_ms: int
    eligible_for_trading: bool
    issues: tuple[QualityIssue, ...]

    def to_dict(self) -> dict[str, object]:
        return {
            "observation_id": self.observation_id,
            "evaluated_at_ms": self.evaluated_at_ms,
            "eligible_for_trading": self.eligible_for_trading,
            "issues": [
                {
                    "code": issue.code.value,
                    "severity": issue.severity.value,
                    "message": issue.message,
                }
                for issue in self.issues
            ],
        }


@dataclass(frozen=True, slots=True)
class MarketDataQualityPolicy:
    max_receipt_age_ms: int = 5_000
    max_source_age_ms: int = 2_000
    allowed_future_clock_skew_ms: int = 1_000
    min_pool_liquidity_usd: Decimal = Decimal("250000")
    allowed_quote_tokens: frozenset[str] = frozenset({NATIVE_USDC_BASE})

    def __post_init__(self) -> None:
        if self.max_receipt_age_ms <= 0 or self.max_source_age_ms <= 0:
            raise ValueError("market-data age limits must be positive")
        if self.allowed_future_clock_skew_ms < 0:
            raise ValueError("allowed_future_clock_skew_ms cannot be negative")
        if self.min_pool_liquidity_usd < 0:
            raise ValueError("min_pool_liquidity_usd cannot be negative")
        if not self.allowed_quote_tokens:
            raise ValueError("at least one quote token must be allowed")


class MarketDataQualityGate:
    """Evaluate provider freshness and liquidity without discarding audit data."""

    def __init__(
        self,
        policy: MarketDataQualityPolicy | None = None,
        *,
        clock_ms: Callable[[], int],
    ) -> None:
        self.policy = policy or MarketDataQualityPolicy()
        self._clock_ms = clock_ms

    def evaluate(self, observation: MarketObservation) -> MarketDataQualityReport:
        now = self._clock_ms()
        issues: list[QualityIssue] = []

        def add(code: QualityCode, severity: QualitySeverity, message: str) -> None:
            issues.append(QualityIssue(code=code, severity=severity, message=message))

        if observation.received_at_ms > now + self.policy.allowed_future_clock_skew_ms:
            add(
                QualityCode.RECEIPT_IN_FUTURE,
                QualitySeverity.ERROR,
                "local receipt timestamp is implausibly far in the future",
            )
        elif now - observation.received_at_ms > self.policy.max_receipt_age_ms:
            add(
                QualityCode.RECEIPT_TOO_OLD,
                QualitySeverity.ERROR,
                "locally received observation exceeds the maximum ingestion age",
            )

        if observation.source_timestamp_ms is None:
            add(
                QualityCode.SOURCE_TIMESTAMP_MISSING,
                QualitySeverity.WARNING,
                "provider did not supply a source market timestamp; market freshness is unknown",
            )
        elif observation.source_timestamp_ms > now + self.policy.allowed_future_clock_skew_ms:
            add(
                QualityCode.SOURCE_TIMESTAMP_IN_FUTURE,
                QualitySeverity.ERROR,
                "provider source timestamp is in the future",
            )
        elif now - observation.source_timestamp_ms > self.policy.max_source_age_ms:
            add(
                QualityCode.SOURCE_TIMESTAMP_TOO_OLD,
                QualitySeverity.ERROR,
                "provider source timestamp exceeds the maximum market-data age",
            )

        if observation.quote_token_address.lower() not in {
            token.lower() for token in self.policy.allowed_quote_tokens
        }:
            add(
                QualityCode.QUOTE_TOKEN_NOT_ALLOWED,
                QualitySeverity.ERROR,
                "quote-token contract is not in the active allowlist",
            )

        if observation.liquidity_usd is None:
            add(
                QualityCode.LIQUIDITY_UNAVAILABLE,
                QualitySeverity.WARNING,
                "USD pool liquidity is unavailable",
            )
        elif Decimal(observation.liquidity_usd) < self.policy.min_pool_liquidity_usd:
            add(
                QualityCode.LIQUIDITY_BELOW_MINIMUM,
                QualitySeverity.WARNING,
                "pool USD liquidity is below the minimum research threshold",
            )

        return MarketDataQualityReport(
            observation_id=str(observation.observation_id),
            evaluated_at_ms=now,
            eligible_for_trading=not issues,
            issues=tuple(issues),
        )
