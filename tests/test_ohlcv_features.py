from __future__ import annotations

from uuid import NAMESPACE_URL, uuid5

import pytest

from core.contracts.v1 import OhlcvCandle
from core.features.ohlcv import (
    FeatureComputationError,
    OhlcvFeatureConfig,
    compute_ohlcv_features,
)

POOL = "0x0000000000000000000000000000000000000011"
BASE = "0x0000000000000000000000000000000000000022"
USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bdA02913"
INTERVAL_MS = 60_000
START_MS = 1_800_000_000_000


def candles(count: int = 30, *, trend: float = 0.002) -> list[OhlcvCandle]:
    result: list[OhlcvCandle] = []
    price = 1.0
    for index in range(count):
        price *= 1 + trend
        start = START_MS + index * INTERVAL_MS
        result.append(
            OhlcvCandle(
                candle_id=uuid5(NAMESPACE_URL, f"test-candle-{index}"),
                chain_id=8453,
                pool_address=POOL,
                base_token_address=BASE,
                quote_token_address=USDC,
                timeframe="minute",
                aggregate=1,
                interval_seconds=60,
                bucket_start_ms=start,
                open_quote_per_base=f"{price / (1 + trend):.10f}",
                high_quote_per_base=f"{price * 1.002:.10f}",
                low_quote_per_base=f"{price * 0.998:.10f}",
                close_quote_per_base=f"{price:.10f}",
                volume_quote="1000" if index < count - 1 else "1500",
                source="test",
                fetched_at_ms=start + INTERVAL_MS,
            )
        )
    return result


def test_features_use_only_closed_candles_and_are_deterministic() -> None:
    data = candles(30)
    as_of = data[-1].bucket_start_ms + INTERVAL_MS
    first = compute_ohlcv_features(data, as_of_ms=as_of)
    second = compute_ohlcv_features(data, as_of_ms=as_of)

    assert first == second
    assert first.observation_id == data[-1].candle_id
    assert first.created_at_ms == as_of
    assert first.feature_version == "1.1.0"
    assert first.values["momentum"] > 0
    assert first.values["volume_ratio"] == pytest.approx(1.5)
    assert 0.0 <= first.values["rsi"] <= 100.0
    assert first.values["close_zscore"] == pytest.approx(
        second.values["close_zscore"]
    )


def test_incomplete_latest_candle_is_excluded_from_features() -> None:
    data = candles(31)
    as_of = data[-2].bucket_start_ms + INTERVAL_MS
    snapshot = compute_ohlcv_features(data, as_of_ms=as_of)
    assert snapshot.observation_id == data[-2].candle_id


def test_insufficient_closed_history_is_rejected() -> None:
    data = candles(20)
    with pytest.raises(FeatureComputationError, match="insufficient"):
        compute_ohlcv_features(data, as_of_ms=data[-1].bucket_start_ms + INTERVAL_MS)


def test_non_chronological_or_duplicate_history_is_rejected() -> None:
    data = candles(30)
    with pytest.raises(FeatureComputationError, match="chronological"):
        compute_ohlcv_features(
            [data[0], data[2], data[1], *data[3:]],
            as_of_ms=data[-1].bucket_start_ms + INTERVAL_MS,
        )
    with pytest.raises(FeatureComputationError, match="duplicate"):
        compute_ohlcv_features(
            [*data[:-1], data[-2]],
            as_of_ms=data[-1].bucket_start_ms + INTERVAL_MS,
        )


def test_stale_latest_closed_candle_is_rejected() -> None:
    data = candles(30)
    with pytest.raises(FeatureComputationError, match="too old"):
        compute_ohlcv_features(
            data,
            as_of_ms=data[-1].bucket_start_ms + INTERVAL_MS + 180_000,
            max_latest_candle_age_ms=120_000,
        )


def test_feature_windows_are_validated() -> None:
    with pytest.raises(ValueError):
        OhlcvFeatureConfig(fast_window=20, slow_window=10)



def test_rsi_is_bounded_and_flat_market_uses_neutral_value() -> None:
    data = candles(30, trend=0.0)
    snapshot = compute_ohlcv_features(
        data,
        as_of_ms=data[-1].bucket_start_ms + INTERVAL_MS,
    )
    assert snapshot.values["rsi"] == pytest.approx(50.0)
    assert snapshot.values["close_zscore"] == pytest.approx(0.0)
