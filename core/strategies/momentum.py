"""Long/flat baseline momentum strategy. It cannot create or execute orders."""

from __future__ import annotations

import hashlib
import json
import math
from dataclasses import asdict, dataclass
from uuid import NAMESPACE_URL, uuid5

from core.contracts.v1 import FeatureSnapshot, OhlcvCandle, Signal, SignalAction


@dataclass(frozen=True, slots=True)
class MomentumParameters:
    momentum_entry_threshold: float = 0.005
    momentum_exit_threshold: float = -0.003
    minimum_volume_ratio: float = 1.0
    maximum_atr_pct: float = 0.05
    maximum_realized_volatility: float = 0.04

    def __post_init__(self) -> None:
        if not math.isfinite(self.momentum_entry_threshold):
            raise ValueError("momentum_entry_threshold must be finite")
        if not math.isfinite(self.momentum_exit_threshold):
            raise ValueError("momentum_exit_threshold must be finite")
        if not 0 <= self.momentum_entry_threshold <= 1:
            raise ValueError("momentum_entry_threshold must be between zero and one")
        if not -1 <= self.momentum_exit_threshold <= 0:
            raise ValueError("momentum_exit_threshold must be between minus one and zero")
        if not math.isfinite(self.minimum_volume_ratio) or self.minimum_volume_ratio < 0:
            raise ValueError("minimum_volume_ratio must be finite and non-negative")
        if not math.isfinite(self.maximum_atr_pct) or self.maximum_atr_pct <= 0:
            raise ValueError("maximum_atr_pct must be finite and positive")
        if (
            not math.isfinite(self.maximum_realized_volatility)
            or self.maximum_realized_volatility <= 0
        ):
            raise ValueError("maximum_realized_volatility must be finite and positive")


def evaluate_momentum_signal(
    features: FeatureSnapshot,
    latest_candle: OhlcvCandle,
    *,
    parameters: MomentumParameters | None = None,
    has_position: bool = False,
) -> Signal:
    """Evaluate one closed candle and return BUY, SELL, or HOLD with rationale."""
    params = parameters or MomentumParameters()
    if features.observation_id != latest_candle.candle_id:
        raise ValueError("feature snapshot does not correspond to the supplied candle")
    close_at_ms = latest_candle.bucket_start_ms + latest_candle.interval_seconds * 1000
    if features.created_at_ms != close_at_ms:
        raise ValueError("feature snapshot timestamp does not match candle close")
    required = {
        "close",
        "momentum",
        "sma_fast",
        "sma_slow",
        "atr_pct",
        "realized_volatility",
        "volume_ratio",
    }
    if not required.issubset(features.values):
        raise ValueError("feature snapshot is missing required momentum values")
    values = {key: features.values[key] for key in required}
    if any(not math.isfinite(value) for value in values.values()):
        raise ValueError("feature values must be finite")

    close = values["close"]
    momentum = values["momentum"]
    sma_fast = values["sma_fast"]
    sma_slow = values["sma_slow"]
    atr_pct = values["atr_pct"]
    volatility = values["realized_volatility"]
    volume_ratio = values["volume_ratio"]

    if (
        has_position
        and (momentum <= params.momentum_exit_threshold or close < sma_fast)
    ):
        action = SignalAction.SELL
        confidence = min(1.0, max(0.5, 0.5 + abs(min(momentum, 0.0))))
        rationale = (
            f"Exit condition: momentum={momentum:.4%}, close_vs_fast_sma="
            f"{(close / sma_fast - 1.0):.4%}."
        )
    elif (
        close > sma_fast > sma_slow
        and momentum >= params.momentum_entry_threshold
        and volume_ratio >= params.minimum_volume_ratio
        and atr_pct <= params.maximum_atr_pct
        and volatility <= params.maximum_realized_volatility
    ):
        action = SignalAction.BUY
        strength = min(0.25, max(0.0, momentum - params.momentum_entry_threshold))
        confidence = min(
            0.95,
            0.60
            + strength
            + min(0.15, max(0.0, volume_ratio - params.minimum_volume_ratio) * 0.05),
        )
        rationale = (
            f"Uptrend confirmed: close={close:.8g}, fast_sma={sma_fast:.8g}, "
            f"slow_sma={sma_slow:.8g}, momentum={momentum:.4%}, "
            f"volume_ratio={volume_ratio:.3f}, atr_pct={atr_pct:.3%}."
        )
    else:
        action = SignalAction.HOLD
        confidence = 0.0
        reasons: list[str] = []
        if not close > sma_fast > sma_slow:
            reasons.append("trend alignment absent")
        if momentum < params.momentum_entry_threshold:
            reasons.append("momentum below entry threshold")
        if volume_ratio < params.minimum_volume_ratio:
            reasons.append("volume confirmation absent")
        if atr_pct > params.maximum_atr_pct:
            reasons.append("ATR risk filter exceeded")
        if volatility > params.maximum_realized_volatility:
            reasons.append("realized-volatility filter exceeded")
        if has_position:
            reasons.append("exit condition not triggered")
        if not reasons:
            reasons.append("no actionable setup")
        rationale = "No trade: " + "; ".join(reasons) + "."

    parameter_payload = json.dumps(asdict(params), sort_keys=True, separators=(",", ":"))
    parameter_hash = hashlib.sha256(parameter_payload.encode("utf-8")).hexdigest()
    signal_id = uuid5(
        NAMESPACE_URL,
        f"momentum-v1:{features.snapshot_id}:{parameter_hash}:{has_position}:{action.value}",
    )
    return Signal(
        signal_id=signal_id,
        created_at_ms=features.created_at_ms,
        chain_id=latest_candle.chain_id,
        asset_address=latest_candle.base_token_address,
        action=action,
        confidence=confidence,
        strategy_id="baseline-momentum",
        strategy_version="1.0.0",
        parameters_hash=parameter_hash,
        rationale=rationale,
        source_observation_id=features.observation_id,
        feature_snapshot_id=features.snapshot_id,
    )
