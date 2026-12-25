"""Pure-Python reference for the deterministic Rust risk gate."""

from __future__ import annotations

import math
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


@dataclass(frozen=True, slots=True)
class RiskEngineIntentV2:
    notional: float
    current_asset_exposure: float
    proposed_asset_exposure: float
    current_total_exposure: float
    proposed_total_exposure: float
    current_daily_loss: float
    current_drawdown_fraction: float
    pool_liquidity: float
    estimated_slippage_bps: float
    market_data_age_ms: int
    reduce_only: bool = False


@dataclass(frozen=True, slots=True)
class RiskEngineLimitsV2:
    max_order_notional: float
    max_asset_exposure: float
    max_total_exposure: float
    max_daily_loss: float
    max_drawdown_fraction: float
    min_pool_liquidity: float
    max_slippage_bps: float
    max_market_data_age_ms: int
    trading_paused: bool = False


class RejectReason(StrEnum):
    INVALID_INPUT = "invalid_input"
    ORDER_NOTIONAL_EXCEEDED = "order_notional_exceeded"
    ASSET_EXPOSURE_EXCEEDED = "asset_exposure_exceeded"
    TOTAL_EXPOSURE_EXCEEDED = "total_exposure_exceeded"
    DAILY_LOSS_EXCEEDED = "daily_loss_exceeded"
    DRAWDOWN_EXCEEDED = "drawdown_exceeded"
    INSUFFICIENT_LIQUIDITY = "insufficient_liquidity"
    SLIPPAGE_EXCEEDED = "slippage_exceeded"
    STALE_MARKET_DATA = "stale_market_data"
    TRADING_PAUSED = "trading_paused"
    RISK_ENGINE_ERROR = "risk_engine_error"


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
        isinstance(value, bool)
        or not isinstance(value, (int, float))
        or not math.isfinite(float(value))
        or value < 0
        for value in numeric_values
    ):
        return RejectReason.INVALID_INPUT.value
    if type(intent.market_data_age_ms) is not int or intent.market_data_age_ms < 0:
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


def _is_finite_non_negative(value: object) -> bool:
    return (
        not isinstance(value, bool)
        and isinstance(value, (int, float))
        and math.isfinite(float(value))
        and value >= 0
    )


def validate_v2(
    intent: RiskEngineIntentV2,
    limits: RiskEngineLimitsV2,
) -> str | None:
    """Validate all MVP risk limits. Rejection priority is deterministic and mirrored in Rust."""
    intent_values = (
        intent.notional,
        intent.current_asset_exposure,
        intent.proposed_asset_exposure,
        intent.current_total_exposure,
        intent.proposed_total_exposure,
        intent.current_daily_loss,
        intent.current_drawdown_fraction,
        intent.pool_liquidity,
        intent.estimated_slippage_bps,
    )
    limit_values = (
        limits.max_order_notional,
        limits.max_asset_exposure,
        limits.max_total_exposure,
        limits.max_daily_loss,
        limits.max_drawdown_fraction,
        limits.min_pool_liquidity,
        limits.max_slippage_bps,
    )
    if any(not _is_finite_non_negative(value) for value in (*intent_values, *limit_values)):
        return RejectReason.INVALID_INPUT.value
    if (
        intent.notional <= 0
        or intent.current_drawdown_fraction > 1
        or intent.proposed_total_exposure < intent.proposed_asset_exposure
        or intent.current_total_exposure < intent.current_asset_exposure
        or type(intent.reduce_only) is not bool
        or (
            intent.reduce_only
            and (
                intent.proposed_asset_exposure > intent.current_asset_exposure
                or intent.proposed_total_exposure > intent.current_total_exposure
                or (
                    intent.proposed_asset_exposure == intent.current_asset_exposure
                    and intent.proposed_total_exposure == intent.current_total_exposure
                )
            )
        )
        or limits.max_order_notional <= 0
        or limits.max_asset_exposure <= 0
        or limits.max_total_exposure <= 0
        or limits.max_daily_loss <= 0
        or not 0 < limits.max_drawdown_fraction <= 1
        or type(intent.market_data_age_ms) is not int
        or type(limits.max_market_data_age_ms) is not int
        or limits.max_market_data_age_ms <= 0
        or type(limits.trading_paused) is not bool
        or intent.market_data_age_ms < 0
    ):
        return RejectReason.INVALID_INPUT.value

    if intent.reduce_only:
        if intent.market_data_age_ms > limits.max_market_data_age_ms:
            return RejectReason.STALE_MARKET_DATA.value
        if intent.notional > limits.max_order_notional:
            return RejectReason.ORDER_NOTIONAL_EXCEEDED.value
        if intent.pool_liquidity < limits.min_pool_liquidity:
            return RejectReason.INSUFFICIENT_LIQUIDITY.value
        if intent.estimated_slippage_bps > limits.max_slippage_bps:
            return RejectReason.SLIPPAGE_EXCEEDED.value
        return None

    if limits.trading_paused:
        return RejectReason.TRADING_PAUSED.value
    if intent.market_data_age_ms > limits.max_market_data_age_ms:
        return RejectReason.STALE_MARKET_DATA.value
    if intent.notional > limits.max_order_notional:
        return RejectReason.ORDER_NOTIONAL_EXCEEDED.value
    if intent.proposed_asset_exposure > limits.max_asset_exposure:
        return RejectReason.ASSET_EXPOSURE_EXCEEDED.value
    if intent.proposed_total_exposure > limits.max_total_exposure:
        return RejectReason.TOTAL_EXPOSURE_EXCEEDED.value
    if intent.current_daily_loss >= limits.max_daily_loss:
        return RejectReason.DAILY_LOSS_EXCEEDED.value
    if intent.current_drawdown_fraction >= limits.max_drawdown_fraction:
        return RejectReason.DRAWDOWN_EXCEEDED.value
    if intent.pool_liquidity < limits.min_pool_liquidity:
        return RejectReason.INSUFFICIENT_LIQUIDITY.value
    if intent.estimated_slippage_bps > limits.max_slippage_bps:
        return RejectReason.SLIPPAGE_EXCEEDED.value
    return None
