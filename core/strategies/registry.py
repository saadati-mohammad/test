"""Small, explicit strategy registry shared by Paper and backtesting."""

from __future__ import annotations

from typing import Literal, cast

from core.contracts.v1 import FeatureSnapshot, OhlcvCandle, Signal
from core.strategies.mean_reversion import (
    MeanReversionParameters,
    evaluate_mean_reversion_signal,
)
from core.strategies.momentum import MomentumParameters, evaluate_momentum_signal

StrategyId = Literal["baseline-momentum", "range-mean-reversion"]
StrategyParameters = MomentumParameters | MeanReversionParameters

STRATEGY_VERSIONS: dict[StrategyId, str] = {
    "baseline-momentum": "1.0.0",
    "range-mean-reversion": "0.1.0-research",
}


def strategy_version(strategy_id: str) -> str:
    try:
        return STRATEGY_VERSIONS[cast(StrategyId, strategy_id)]
    except KeyError as exc:
        raise ValueError(f"unsupported strategy_id: {strategy_id}") from exc


def evaluate_strategy_signal(
    strategy_id: str,
    features: FeatureSnapshot,
    latest_candle: OhlcvCandle,
    *,
    parameters: StrategyParameters | None = None,
    has_position: bool = False,
) -> Signal:
    """Dispatch a closed-candle signal through an explicit allowlisted registry."""
    if strategy_id == "baseline-momentum":
        if parameters is not None and not isinstance(parameters, MomentumParameters):
            raise ValueError("baseline-momentum requires MomentumParameters")
        return evaluate_momentum_signal(
            features,
            latest_candle,
            parameters=parameters,
            has_position=has_position,
        )
    if strategy_id == "range-mean-reversion":
        if parameters is not None and not isinstance(parameters, MeanReversionParameters):
            raise ValueError("range-mean-reversion requires MeanReversionParameters")
        return evaluate_mean_reversion_signal(
            features,
            latest_candle,
            parameters=parameters,
            has_position=has_position,
        )
    raise ValueError(f"unsupported strategy_id: {strategy_id}")
