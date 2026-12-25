"""Small Python reference for differential testing of the Rust risk gate."""

from dataclasses import dataclass
from enum import StrEnum


@dataclass(frozen=True)
class OrderIntent:
    notional: float
    proposed_asset_exposure: float
    estimated_slippage_bps: float
    market_data_age_ms: int


@dataclass(frozen=True)
class RiskLimits:
    max_order_notional: float
    max_asset_exposure: float
    max_slippage_bps: float
    max_market_data_age_ms: int


class RejectReason(StrEnum):
    INVALID_INPUT = "invalid_input"
    ORDER_NOTIONAL_EXCEEDED = "order_notional_exceeded"
    ASSET_EXPOSURE_EXCEEDED = "asset_exposure_exceeded"
    SLIPPAGE_EXCEEDED = "slippage_exceeded"
    STALE_MARKET_DATA = "stale_market_data"


def validate(intent: OrderIntent, limits: RiskLimits) -> str | None:
    numeric_values = (
        intent.notional,
        intent.proposed_asset_exposure,
        intent.estimated_slippage_bps,
        limits.max_order_notional,
        limits.max_asset_exposure,
        limits.max_slippage_bps,
    )
    if any(
        not isinstance(value, (int, float))
        or value < 0
        or value != value
        or value == float("inf")
        for value in numeric_values
    ):
        return RejectReason.INVALID_INPUT.value
    if intent.market_data_age_ms < 0:
        return RejectReason.INVALID_INPUT.value
    if intent.notional > limits.max_order_notional:
        return RejectReason.ORDER_NOTIONAL_EXCEEDED.value
    if intent.proposed_asset_exposure > limits.max_asset_exposure:
        return RejectReason.ASSET_EXPOSURE_EXCEEDED.value
    if intent.estimated_slippage_bps > limits.max_slippage_bps:
        return RejectReason.SLIPPAGE_EXCEEDED.value
    if intent.market_data_age_ms > limits.max_market_data_age_ms:
        return RejectReason.STALE_MARKET_DATA.value
    return None
