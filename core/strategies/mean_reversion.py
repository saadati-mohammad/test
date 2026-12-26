"""Research-only long/flat range mean-reversion strategy for Paper and backtests."""

from __future__ import annotations

import hashlib
import json
import math
from dataclasses import asdict, dataclass
from uuid import NAMESPACE_URL, uuid5

from core.contracts.v1 import FeatureSnapshot, OhlcvCandle, Signal, SignalAction
from core.features.regime import classify_market_regime


@dataclass(frozen=True, slots=True)
class MeanReversionParameters:
    entry_zscore: float = -1.5
    exit_zscore: float = 0.25
    entry_rsi: float = 35.0
    exit_rsi: float = 55.0
    minimum_volume_ratio: float = 0.6
    maximum_atr_pct: float = 0.03
    maximum_realized_volatility: float = 0.025

    def __post_init__(self) -> None:
        values = asdict(self)
        if any(not math.isfinite(value) for value in values.values()):
            raise ValueError("mean-reversion parameters must be finite")
        if self.entry_zscore >= 0 or self.exit_zscore < 0:
            raise ValueError("mean-reversion z-score thresholds are invalid")
        if not 0 < self.entry_rsi < self.exit_rsi < 100:
            raise ValueError("mean-reversion RSI thresholds are invalid")
        if self.minimum_volume_ratio < 0 or self.maximum_atr_pct <= 0:
            raise ValueError("mean-reversion volume/ATR thresholds are invalid")
        if self.maximum_realized_volatility <= 0:
            raise ValueError("mean-reversion volatility threshold must be positive")


def evaluate_mean_reversion_signal(
    features: FeatureSnapshot,
    latest_candle: OhlcvCandle,
    *,
    parameters: MeanReversionParameters | None = None,
    has_position: bool = False,
) -> Signal:
    params = parameters or MeanReversionParameters()
    if features.observation_id != latest_candle.candle_id:
        raise ValueError("feature snapshot does not correspond to the supplied candle")
    close_at_ms = latest_candle.bucket_start_ms + latest_candle.interval_seconds * 1000
    if features.created_at_ms != close_at_ms:
        raise ValueError("feature snapshot timestamp does not match candle close")
    required = {"close_zscore", "rsi", "atr_pct", "realized_volatility", "volume_ratio"}
    if not required.issubset(features.values):
        raise ValueError("feature snapshot is missing mean-reversion values")
    values = {key: features.values[key] for key in required}
    if any(not math.isfinite(value) for value in values.values()):
        raise ValueError("mean-reversion feature values must be finite")

    regime = classify_market_regime(features)
    zscore = values["close_zscore"]
    rsi = values["rsi"]
    atr = values["atr_pct"]
    volatility = values["realized_volatility"]
    volume = values["volume_ratio"]

    if has_position and (
        zscore >= params.exit_zscore
        or rsi >= params.exit_rsi
        or regime in {"trending-down", "high-volatility"}
    ):
        action = SignalAction.SELL
        confidence = min(0.9, max(0.5, 0.5 + max(zscore, 0.0) * 0.1))
        rationale = (
            f"Mean reversion exit: zscore={zscore:.3f}, RSI={rsi:.1f}, "
            f"regime={regime}."
        )
    elif (
        not has_position
        and regime == "range"
        and zscore <= params.entry_zscore
        and rsi <= params.entry_rsi
        and volume >= params.minimum_volume_ratio
        and atr <= params.maximum_atr_pct
        and volatility <= params.maximum_realized_volatility
    ):
        action = SignalAction.BUY
        strength = min(1.0, abs(zscore - params.entry_zscore))
        confidence = min(0.9, 0.55 + strength * 0.15)
        rationale = (
            f"Range mean-reversion entry: zscore={zscore:.3f}, RSI={rsi:.1f}, "
            f"volume_ratio={volume:.2f}, regime={regime}."
        )
    else:
        action = SignalAction.HOLD
        confidence = 0.0
        rationale = (
            f"No mean-reversion trade: regime={regime}, zscore={zscore:.3f}, "
            f"RSI={rsi:.1f}, ATR={atr:.3%}, volatility={volatility:.3%}."
        )

    params_hash = hashlib.sha256(
        json.dumps(asdict(params), sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()
    signal_id = uuid5(
        NAMESPACE_URL,
        f"range-mean-reversion-v1:{features.snapshot_id}:{params_hash}:{has_position}:{action.value}",
    )
    return Signal(
        signal_id=signal_id,
        created_at_ms=features.created_at_ms,
        chain_id=latest_candle.chain_id,
        asset_address=latest_candle.base_token_address,
        action=action,
        confidence=confidence,
        strategy_id="range-mean-reversion",
        strategy_version="0.1.0-research",
        parameters_hash=params_hash,
        rationale=rationale,
        source_observation_id=features.observation_id,
        feature_snapshot_id=features.snapshot_id,
    )
