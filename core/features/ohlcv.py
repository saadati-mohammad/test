"""Leakage-aware indicators for immutable OHLCV candle history."""

from __future__ import annotations

import hashlib
import json
import math
from collections.abc import Sequence
from dataclasses import asdict, dataclass
from decimal import Decimal, InvalidOperation
from uuid import NAMESPACE_URL, uuid5

from core.contracts.v1 import FeatureSnapshot, OhlcvCandle


class FeatureComputationError(ValueError):
    """Raised when a feature window is incomplete or inconsistent."""


@dataclass(frozen=True, slots=True)
class OhlcvFeatureConfig:
    fast_window: int = 5
    slow_window: int = 20
    momentum_window: int = 12
    atr_window: int = 14
    volatility_window: int = 20
    volume_window: int = 20

    def __post_init__(self) -> None:
        values = asdict(self)
        if any(value < 2 for value in values.values()):
            raise ValueError("all indicator windows must be at least two candles")
        if self.fast_window >= self.slow_window:
            raise ValueError("fast_window must be smaller than slow_window")


def _to_float(value: str, field: str) -> float:
    try:
        parsed = Decimal(value)
    except (InvalidOperation, ValueError) as exc:
        raise FeatureComputationError(f"{field} is not a valid decimal") from exc
    if not parsed.is_finite():
        raise FeatureComputationError(f"{field} must be finite")
    result = float(parsed)
    if not math.isfinite(result):
        raise FeatureComputationError(f"{field} is outside supported numeric range")
    return result


def _mean(values: Sequence[float]) -> float:
    if not values:
        raise FeatureComputationError("cannot calculate a mean from an empty window")
    return math.fsum(values) / len(values)


def compute_ohlcv_features(
    candles: Sequence[OhlcvCandle],
    *,
    as_of_ms: int,
    config: OhlcvFeatureConfig | None = None,
    max_latest_candle_age_ms: int | None = None,
) -> FeatureSnapshot:
    """Create one deterministic feature snapshot using only fully closed candles.

    Input candles must already be chronological. Incomplete candles are ignored,
    but a closed candle after an incomplete candle is not permitted because it
    indicates a malformed or non-chronological input stream.
    """
    if as_of_ms <= 0:
        raise ValueError("as_of_ms must be positive")
    cfg = config or OhlcvFeatureConfig()
    if not candles:
        raise FeatureComputationError("at least one candle is required")

    first = candles[0]
    identity = (
        first.chain_id,
        first.pool_address.lower(),
        first.base_token_address.lower(),
        first.quote_token_address.lower(),
        first.timeframe,
        first.aggregate,
        first.interval_seconds,
    )
    prior_bucket = 0
    saw_open_candle = False
    closed: list[OhlcvCandle] = []
    seen_ids: set[str] = set()

    for candle in candles:
        actual = (
            candle.chain_id,
            candle.pool_address.lower(),
            candle.base_token_address.lower(),
            candle.quote_token_address.lower(),
            candle.timeframe,
            candle.aggregate,
            candle.interval_seconds,
        )
        if actual != identity:
            raise FeatureComputationError("all candles must belong to one pool and interval")
        candle_id = str(candle.candle_id)
        if candle_id in seen_ids:
            raise FeatureComputationError("duplicate candle IDs are not allowed")
        seen_ids.add(candle_id)
        if candle.bucket_start_ms <= prior_bucket:
            raise FeatureComputationError("candles must be strictly chronological")
        prior_bucket = candle.bucket_start_ms

        close_at_ms = candle.bucket_start_ms + candle.interval_seconds * 1000
        if close_at_ms > as_of_ms:
            saw_open_candle = True
            continue
        if saw_open_candle:
            raise FeatureComputationError("closed candle appears after an incomplete candle")
        closed.append(candle)

    required = max(
        cfg.slow_window,
        cfg.momentum_window + 1,
        cfg.atr_window + 1,
        cfg.volatility_window + 1,
        cfg.volume_window + 1,
    )
    if len(closed) < required:
        raise FeatureComputationError(
            f"insufficient closed candles: need {required}, received {len(closed)}"
        )

    latest = closed[-1]
    latest_close_ms = latest.bucket_start_ms + latest.interval_seconds * 1000
    if max_latest_candle_age_ms is not None:
        if max_latest_candle_age_ms <= 0:
            raise ValueError("max_latest_candle_age_ms must be positive")
        if as_of_ms - latest_close_ms > max_latest_candle_age_ms:
            raise FeatureComputationError("latest completed candle is too old")

    closes = [_to_float(c.close_quote_per_base, "close") for c in closed]
    highs = [_to_float(c.high_quote_per_base, "high") for c in closed]
    lows = [_to_float(c.low_quote_per_base, "low") for c in closed]
    volumes = [_to_float(c.volume_quote, "volume") for c in closed]

    last_close = closes[-1]
    previous_close = closes[-2]
    sma_fast = _mean(closes[-cfg.fast_window :])
    sma_slow = _mean(closes[-cfg.slow_window :])
    momentum = last_close / closes[-cfg.momentum_window - 1] - 1.0
    return_1 = last_close / previous_close - 1.0
    sma_spread = sma_fast / sma_slow - 1.0

    rsi_prices = closes[-cfg.momentum_window - 1:]
    changes = [
        rsi_prices[index] - rsi_prices[index - 1]
        for index in range(1, len(rsi_prices))
    ]
    average_gain = _mean([max(change, 0.0) for change in changes])
    average_loss = _mean([max(-change, 0.0) for change in changes])
    if average_gain == 0.0 and average_loss == 0.0:
        rsi = 50.0
    elif average_loss == 0.0:
        rsi = 100.0
    elif average_gain == 0.0:
        rsi = 0.0
    else:
        relative_strength = average_gain / average_loss
        rsi = 100.0 - 100.0 / (1.0 + relative_strength)

    slow_closes = closes[-cfg.slow_window:]
    slow_mean = _mean(slow_closes)
    slow_variance = math.fsum(
        (value - slow_mean) ** 2 for value in slow_closes
    ) / len(slow_closes)
    slow_stddev = math.sqrt(slow_variance)
    close_zscore = (
        (last_close - slow_mean) / slow_stddev if slow_stddev > 0 else 0.0
    )

    true_ranges: list[float] = []
    for index in range(len(closed) - cfg.atr_window, len(closed)):
        true_ranges.append(
            max(
                highs[index] - lows[index],
                abs(highs[index] - closes[index - 1]),
                abs(lows[index] - closes[index - 1]),
            )
        )
    atr_pct = _mean(true_ranges) / last_close

    returns = [
        closes[index] / closes[index - 1] - 1.0
        for index in range(len(closed) - cfg.volatility_window, len(closed))
    ]
    return_mean = _mean(returns)
    realized_volatility = math.sqrt(
        math.fsum((value - return_mean) ** 2 for value in returns) / len(returns)
    )

    prior_volumes = volumes[-cfg.volume_window - 1 : -1]
    average_prior_volume = _mean(prior_volumes)
    volume_ratio = volumes[-1] / average_prior_volume if average_prior_volume > 0 else 0.0

    values = {
        "close": last_close,
        "return_1": return_1,
        "momentum": momentum,
        "sma_fast": sma_fast,
        "sma_slow": sma_slow,
        "sma_spread": sma_spread,
        "rsi": rsi,
        "close_zscore": close_zscore,
        "atr_pct": atr_pct,
        "realized_volatility": realized_volatility,
        "volume_ratio": volume_ratio,
    }
    if any(not math.isfinite(value) for value in values.values()):
        raise FeatureComputationError("feature calculation produced a non-finite value")

    material = {
        "config": asdict(cfg),
        "candles": [candle.model_dump(mode="json") for candle in closed],
        "as_of_ms": as_of_ms,
    }
    digest = hashlib.sha256(
        json.dumps(material, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()
    snapshot_id = uuid5(NAMESPACE_URL, f"ohlcv-features-v1:{digest}")

    return FeatureSnapshot(
        snapshot_id=snapshot_id,
        observation_id=latest.candle_id,
        created_at_ms=latest_close_ms,
        feature_set="base-spot-ohlcv",
        feature_version="1.1.0",
        values=values,
    )
