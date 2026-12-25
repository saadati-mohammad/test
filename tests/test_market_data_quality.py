from decimal import Decimal

from core.contracts.v1 import MarketObservation
from core.market_data.quality import (
    MarketDataQualityGate,
    MarketDataQualityPolicy,
    QualityCode,
    QualitySeverity,
)

ADDRESS_A = "0x0000000000000000000000000000000000000001"
ADDRESS_B = "0x0000000000000000000000000000000000000002"
USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"


def observation(
    *,
    received_at_ms: int = 1_800_000_000_000,
    source_timestamp_ms: int | None = 1_800_000_000_000,
    liquidity_usd: str | None = "500000",
    quote_token_address: str = USDC,
) -> MarketObservation:
    return MarketObservation(
        observation_id="00000000-0000-4000-8000-000000000001",
        chain_id=8453,
        venue_id="fixture-dex",
        pool_address=ADDRESS_A,
        base_token_address=ADDRESS_A,
        quote_token_address=quote_token_address,
        observed_at_ms=received_at_ms,
        received_at_ms=received_at_ms,
        source_timestamp_ms=source_timestamp_ms,
        price_quote_per_base="1.25",
        volume_24h_usd="1000000",
        liquidity_quote="250000",
        liquidity_usd=liquidity_usd,
        source="fixture",
    )


def test_fresh_observation_with_source_timestamp_and_depth_is_tradable() -> None:
    gate = MarketDataQualityGate(clock_ms=lambda: 1_800_000_000_000)
    report = gate.evaluate(observation())
    assert report.eligible_for_trading is True
    assert report.issues == ()


def test_missing_source_timestamp_is_research_only() -> None:
    gate = MarketDataQualityGate(clock_ms=lambda: 1_800_000_000_000)
    report = gate.evaluate(observation(source_timestamp_ms=None))
    assert report.eligible_for_trading is False
    assert report.issues[0].code is QualityCode.SOURCE_TIMESTAMP_MISSING
    assert report.issues[0].severity is QualitySeverity.WARNING


def test_stale_source_timestamp_fails_closed() -> None:
    gate = MarketDataQualityGate(
        MarketDataQualityPolicy(max_source_age_ms=2_000),
        clock_ms=lambda: 1_800_000_000_000,
    )
    report = gate.evaluate(
        observation(source_timestamp_ms=1_799_999_990_000)
    )
    assert report.eligible_for_trading is False
    assert QualityCode.SOURCE_TIMESTAMP_TOO_OLD in {issue.code for issue in report.issues}


def test_low_liquidity_and_wrong_quote_token_are_not_tradable() -> None:
    gate = MarketDataQualityGate(
        MarketDataQualityPolicy(min_pool_liquidity_usd=Decimal("250000")),
        clock_ms=lambda: 1_800_000_000_000,
    )
    report = gate.evaluate(observation(liquidity_usd="1000", quote_token_address=ADDRESS_B))
    codes = {issue.code for issue in report.issues}
    assert QualityCode.LIQUIDITY_BELOW_MINIMUM in codes
    assert QualityCode.QUOTE_TOKEN_NOT_ALLOWED in codes
    assert report.eligible_for_trading is False


def test_future_receipt_time_is_rejected() -> None:
    gate = MarketDataQualityGate(
        MarketDataQualityPolicy(allowed_future_clock_skew_ms=100),
        clock_ms=lambda: 1_800_000_000_000,
    )
    report = gate.evaluate(observation(received_at_ms=1_800_000_000_500))
    assert QualityCode.RECEIPT_IN_FUTURE in {issue.code for issue in report.issues}
    assert report.eligible_for_trading is False
