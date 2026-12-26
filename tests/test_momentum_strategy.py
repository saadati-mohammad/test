from __future__ import annotations

from uuid import NAMESPACE_URL, uuid5

import pytest

from core.contracts.v1 import FeatureSnapshot, OhlcvCandle, SignalAction
from core.strategies.momentum import MomentumParameters, evaluate_momentum_signal

POOL = "0x0000000000000000000000000000000000000011"
BASE = "0x0000000000000000000000000000000000000022"
USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bdA02913"
CLOSE_MS = 1_800_000_060_000


def sample_candle() -> OhlcvCandle:
    return OhlcvCandle(
        candle_id=uuid5(NAMESPACE_URL, "strategy-candle"),
        chain_id=8453,
        pool_address=POOL,
        base_token_address=BASE,
        quote_token_address=USDC,
        timeframe="minute",
        aggregate=1,
        interval_seconds=60,
        bucket_start_ms=CLOSE_MS - 60_000,
        open_quote_per_base="1.1",
        high_quote_per_base="1.3",
        low_quote_per_base="1.0",
        close_quote_per_base="1.25",
        volume_quote="1000",
        source="test",
        fetched_at_ms=CLOSE_MS,
    )


def sample_features(**overrides: float) -> FeatureSnapshot:
    values = {
        "close": 1.25,
        "momentum": 0.02,
        "sma_fast": 1.2,
        "sma_slow": 1.1,
        "sma_spread": 0.09,
        "atr_pct": 0.01,
        "realized_volatility": 0.01,
        "volume_ratio": 1.5,
        "return_1": 0.002,
    }
    values.update(overrides)
    candle = sample_candle()
    return FeatureSnapshot(
        snapshot_id=uuid5(NAMESPACE_URL, "strategy-features"),
        observation_id=candle.candle_id,
        created_at_ms=CLOSE_MS,
        feature_set="base-spot-ohlcv",
        feature_version="1.0.0",
        values=values,
    )


def test_momentum_strategy_emits_buy_only_when_all_filters_pass() -> None:
    candle = sample_candle()
    signal = evaluate_momentum_signal(sample_features(), candle)
    assert signal.action is SignalAction.BUY
    assert "Uptrend confirmed" in signal.rationale
    assert signal.strategy_id == "baseline-momentum"
    assert len(signal.parameters_hash) == 64


def test_momentum_strategy_holds_on_low_volume_or_excessive_volatility() -> None:
    candle = sample_candle()
    low_volume = evaluate_momentum_signal(sample_features(volume_ratio=0.3), candle)
    high_volatility = evaluate_momentum_signal(
        sample_features(realized_volatility=0.2), candle
    )
    assert low_volume.action is SignalAction.HOLD
    assert "volume confirmation absent" in low_volume.rationale
    assert high_volatility.action is SignalAction.HOLD
    assert "volatility filter exceeded" in high_volatility.rationale


def test_momentum_strategy_sells_only_when_position_exists() -> None:
    candle = sample_candle()
    bearish = sample_features(momentum=-0.02, close=1.0, sma_fast=1.1, sma_slow=1.2)
    flat = evaluate_momentum_signal(bearish, candle, has_position=False)
    exit_signal = evaluate_momentum_signal(bearish, candle, has_position=True)
    assert flat.action is SignalAction.HOLD
    assert exit_signal.action is SignalAction.SELL


def test_momentum_parameters_are_validated() -> None:
    with pytest.raises(ValueError):
        MomentumParameters(minimum_volume_ratio=-1)


def test_strategy_rejects_mismatched_candle_or_invalid_features() -> None:
    candle = sample_candle()
    other = OhlcvCandle.model_validate(
        candle.model_dump() | {"candle_id": uuid5(NAMESPACE_URL, "different-candle")}
    )
    with pytest.raises(ValueError, match="does not correspond"):
        evaluate_momentum_signal(sample_features(), other)
    with pytest.raises(ValueError, match="finite"):
        evaluate_momentum_signal(sample_features(momentum=float("nan")), candle)
