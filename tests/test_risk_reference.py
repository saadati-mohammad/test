from __future__ import annotations

import json
import math
from dataclasses import replace
from pathlib import Path

import pytest

from core.contracts.v1 import RiskCheckRequestV2, RiskCheckResponseV2
from core.risk_reference import (
    RejectReason,
    RiskEngineIntentV2,
    RiskEngineLimitsV2,
    validate_v2,
)

FIXTURES = Path(__file__).parents[1] / "contracts" / "v2" / "fixtures"


def valid_intent() -> RiskEngineIntentV2:
    return RiskEngineIntentV2(
        notional=25.0,
        current_asset_exposure=40.0,
        proposed_asset_exposure=50.0,
        current_total_exposure=80.0,
        proposed_total_exposure=100.0,
        current_daily_loss=10.0,
        current_drawdown_fraction=0.02,
        pool_liquidity=500_000.0,
        estimated_slippage_bps=10.0,
        market_data_age_ms=100,
        reduce_only=False,
    )


def valid_limits() -> RiskEngineLimitsV2:
    return RiskEngineLimitsV2(
        max_order_notional=100.0,
        max_asset_exposure=250.0,
        max_total_exposure=500.0,
        max_daily_loss=200.0,
        max_drawdown_fraction=0.05,
        min_pool_liquidity=250_000.0,
        max_slippage_bps=50.0,
        max_market_data_age_ms=2_000,
    )


def test_valid_order_is_approved() -> None:
    assert validate_v2(valid_intent(), valid_limits()) is None


@pytest.mark.parametrize(
    ("intent", "limits", "expected"),
    [
        (
            replace(valid_intent(), notional=101.0),
            valid_limits(),
            RejectReason.ORDER_NOTIONAL_EXCEEDED.value,
        ),
        (
            replace(
                valid_intent(),
                proposed_asset_exposure=251.0,
                proposed_total_exposure=300.0,
            ),
            valid_limits(),
            RejectReason.ASSET_EXPOSURE_EXCEEDED.value,
        ),
        (
            replace(valid_intent(), proposed_total_exposure=501.0),
            valid_limits(),
            RejectReason.TOTAL_EXPOSURE_EXCEEDED.value,
        ),
        (
            replace(valid_intent(), current_daily_loss=200.0),
            valid_limits(),
            RejectReason.DAILY_LOSS_EXCEEDED.value,
        ),
        (
            replace(valid_intent(), current_drawdown_fraction=0.05),
            valid_limits(),
            RejectReason.DRAWDOWN_EXCEEDED.value,
        ),
        (
            replace(valid_intent(), pool_liquidity=249_999.0),
            valid_limits(),
            RejectReason.INSUFFICIENT_LIQUIDITY.value,
        ),
        (
            replace(valid_intent(), estimated_slippage_bps=51.0),
            valid_limits(),
            RejectReason.SLIPPAGE_EXCEEDED.value,
        ),
        (
            replace(valid_intent(), market_data_age_ms=2_001),
            valid_limits(),
            RejectReason.STALE_MARKET_DATA.value,
        ),
        (
            valid_intent(),
            replace(valid_limits(), trading_paused=True),
            RejectReason.TRADING_PAUSED.value,
        ),
    ],
)
def test_each_risk_limit_rejects_with_stable_reason(
    intent: RiskEngineIntentV2,
    limits: RiskEngineLimitsV2,
    expected: str,
) -> None:
    assert validate_v2(intent, limits) == expected


def test_invalid_and_non_finite_inputs_fail_closed() -> None:
    assert (
        validate_v2(replace(valid_intent(), notional=math.nan), valid_limits())
        == RejectReason.INVALID_INPUT.value
    )
    assert (
        validate_v2(replace(valid_intent(), proposed_asset_exposure=-1.0), valid_limits())
        == RejectReason.INVALID_INPUT.value
    )
    assert (
        validate_v2(valid_intent(), replace(valid_limits(), max_drawdown_fraction=1.1))
        == RejectReason.INVALID_INPUT.value
    )
    assert (
        validate_v2(valid_intent(), replace(valid_limits(), max_market_data_age_ms=0))
        == RejectReason.INVALID_INPUT.value
    )
    assert (
        validate_v2(
            replace(valid_intent(), proposed_asset_exposure=150.0, proposed_total_exposure=100.0),
            valid_limits(),
        )
        == RejectReason.INVALID_INPUT.value
    )


def test_paused_gate_has_priority_over_order_thresholds() -> None:
    limits = replace(valid_limits(), trading_paused=True)
    intent = replace(valid_intent(), notional=10_000.0, market_data_age_ms=99_999)
    assert validate_v2(intent, limits) == RejectReason.TRADING_PAUSED.value


def test_shared_v2_request_and_response_fixtures_validate() -> None:
    request_raw = (FIXTURES / "risk-check-request.json").read_text(encoding="utf-8")
    response_raw = (FIXTURES / "risk-check-response.json").read_text(encoding="utf-8")
    request = RiskCheckRequestV2.model_validate_json(request_raw)
    response = RiskCheckResponseV2.model_validate_json(response_raw)

    intent = RiskEngineIntentV2(**request.intent.model_dump())
    limits = RiskEngineLimitsV2(**request.limits.model_dump())
    assert validate_v2(intent, limits) == response.reject_reason.value
    assert response.approved is False

    assert json.loads(request_raw)["schema_version"] == 2
    assert json.loads(response_raw)["schema_version"] == 2


def test_reduce_only_exit_is_allowed_during_risk_stop() -> None:
    intent = replace(
        valid_intent(),
        proposed_asset_exposure=20.0,
        proposed_total_exposure=60.0,
        current_daily_loss=200.0,
        current_drawdown_fraction=0.05,
        reduce_only=True,
    )
    limits = replace(valid_limits(), trading_paused=True)
    assert validate_v2(intent, limits) is None


def test_reduce_only_cannot_increase_exposure() -> None:
    intent = replace(valid_intent(), reduce_only=True)
    assert validate_v2(intent, valid_limits()) == RejectReason.INVALID_INPUT.value
