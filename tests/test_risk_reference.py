import math

from core.risk_reference import OrderIntent, RiskLimits, validate


def sample_limits() -> RiskLimits:
    return RiskLimits(100.0, 250.0, 50.0, 2_000)


def sample_order() -> OrderIntent:
    return OrderIntent(25.0, 50.0, 10.0, 100)


def test_approves_order_within_limits() -> None:
    assert validate(sample_order(), sample_limits()) is None


def test_rejects_excessive_order_notional() -> None:
    order = OrderIntent(101.0, 50.0, 10.0, 100)
    assert validate(order, sample_limits()) == "order_notional_exceeded"


def test_rejects_stale_market_data() -> None:
    order = OrderIntent(25.0, 50.0, 10.0, 2_001)
    assert validate(order, sample_limits()) == "stale_market_data"


def test_rejects_nan() -> None:
    order = OrderIntent(math.nan, 50.0, 10.0, 100)
    assert validate(order, sample_limits()) == "invalid_input"
