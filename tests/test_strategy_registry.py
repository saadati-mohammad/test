from __future__ import annotations

from uuid import NAMESPACE_URL, uuid5

import pytest

from core.app_settings import RuntimeSettings
from core.contracts.v1 import FeatureSnapshot, OhlcvCandle, SignalAction
from core.strategies.mean_reversion import (
    MeanReversionParameters,
    evaluate_mean_reversion_signal,
)
from core.strategies.momentum import MomentumParameters
from core.strategies.registry import (
    evaluate_strategy_signal,
    strategy_version,
)

POOL = "0x0000000000000000000000000000000000000011"
BASE = "0x0000000000000000000000000000000000000022"
USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bdA02913"
CLOSE_MS = 1_800_000_060_000


def candle() -> OhlcvCandle:
    return OhlcvCandle(
        candle_id=uuid5(NAMESPACE_URL, "mean-reversion-candle"),
        chain_id=8453,
        pool_address=POOL,
        base_token_address=BASE,
        quote_token_address=USDC,
        timeframe="minute",
        aggregate=1,
        interval_seconds=60,
        bucket_start_ms=CLOSE_MS - 60_000,
        open_quote_per_base="1.0",
        high_quote_per_base="1.01",
        low_quote_per_base="0.98",
        close_quote_per_base="0.99",
        volume_quote="1000",
        source="test",
        fetched_at_ms=CLOSE_MS,
    )


def features(**overrides: float) -> FeatureSnapshot:
    values = {
        "close": 0.99,
        "return_1": -0.01,
        "momentum": -0.002,
        "sma_fast": 1.0,
        "sma_slow": 1.0,
        "sma_spread": 0.0,
        "atr_pct": 0.01,
        "realized_volatility": 0.01,
        "volume_ratio": 1.2,
        "rsi": 30.0,
        "close_zscore": -2.0,
    }
    values.update(overrides)
    return FeatureSnapshot(
        snapshot_id=uuid5(NAMESPACE_URL, "mean-reversion-features"),
        observation_id=candle().candle_id,
        created_at_ms=CLOSE_MS,
        feature_set="base-spot-ohlcv",
        feature_version="1.1.0",
        values=values,
    )


def test_range_mean_reversion_enters_only_in_quiet_range_regime() -> None:
    signal = evaluate_mean_reversion_signal(features(), candle())
    assert signal.action is SignalAction.BUY
    assert signal.strategy_id == "range-mean-reversion"
    assert signal.strategy_version == "0.1.0-research"
    assert "regime=range" in signal.rationale


@pytest.mark.parametrize(
    "overrides",
    [
        {"realized_volatility": 0.08},
        {"atr_pct": 0.08},
        {"sma_spread": -0.02, "momentum": -0.01},
        {"rsi": 60.0},
        {"close_zscore": -0.3},
        {"volume_ratio": 0.1},
    ],
)
def test_range_mean_reversion_holds_outside_entry_conditions(
    overrides: dict[str, float],
) -> None:
    signal = evaluate_mean_reversion_signal(features(**overrides), candle())
    assert signal.action is SignalAction.HOLD


def test_range_mean_reversion_exits_existing_spot_position() -> None:
    signal = evaluate_mean_reversion_signal(
        features(close_zscore=0.5, rsi=60.0),
        candle(),
        has_position=True,
    )
    assert signal.action is SignalAction.SELL


def test_strategy_registry_keeps_baseline_default_and_rejects_unknown_ids() -> None:
    assert RuntimeSettings().strategy_id == "baseline-momentum"
    assert strategy_version("baseline-momentum") == "1.0.0"
    assert strategy_version("range-mean-reversion") == "0.1.0-research"
    signal = evaluate_strategy_signal(
        "baseline-momentum",
        features(
            momentum=0.02, sma_spread=0.05, rsi=70.0, close_zscore=1.5
        ),
        candle(),
        parameters=MomentumParameters(),
    )
    assert signal.strategy_id == "baseline-momentum"
    with pytest.raises(ValueError, match="unsupported strategy_id"):
        evaluate_strategy_signal("unknown", features(), candle())


def test_range_mean_reversion_parameters_are_validated() -> None:
    with pytest.raises(ValueError):
        MeanReversionParameters(entry_rsi=80.0, exit_rsi=50.0)



def test_strategy_switch_policy_requires_stopped_automation_and_flat_position() -> None:
    from decimal import Decimal

    from core.strategies.policy import StrategySwitchError, validate_strategy_switch

    current = RuntimeSettings(
        strategy_id="baseline-momentum",
        automation_enabled=False,
    )
    requested = current.model_copy(update={"strategy_id": "range-mean-reversion"})

    validate_strategy_switch(
        current=current,
        requested=requested,
        current_position_quantity=Decimal("0"),
    )
    with pytest.raises(StrategySwitchError, match="stop Automation"):
        validate_strategy_switch(
            current=current.model_copy(update={"automation_enabled": True}),
            requested=requested,
            current_position_quantity=Decimal("0"),
        )
    with pytest.raises(StrategySwitchError, match="close the Paper position"):
        validate_strategy_switch(
            current=current,
            requested=requested,
            current_position_quantity=Decimal("0.001"),
        )
    validate_strategy_switch(
        current=current,
        requested=current,
        current_position_quantity=Decimal("0.001"),
    )


def test_live_service_independently_rejects_research_strategy(monkeypatch) -> None:
    monkeypatch.setenv("LIVE_TRADING_FEATURE_ENABLED", "true")
    now = time.time_ns() // 1_000_000
    store = SettingsStore({
        "live_armed": True,
        "live_arm_expires_at_ms": now + 60_000,
        "live_risk_monitor_heartbeat_ms": now,
    })
    unsafe_settings = RuntimeSettings.model_construct(
        trading_mode="live",
        strategy_id="range-mean-reversion",
        automation_enabled=False,
        market_poll_interval_seconds=60,
    )
    service = LiveTradeService(store, None, unsafe_settings)
    with pytest.raises(LiveTradeServiceError, match="Experimental strategies"):
        service._require_armed()
