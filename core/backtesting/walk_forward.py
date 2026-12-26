"""Expanding-window out-of-sample evaluation for the selected fixed strategy."""

from __future__ import annotations

import math
import statistics
from dataclasses import asdict, dataclass
from typing import Any

from core.backtesting.engine import BacktestEngine, BacktestInputError, BacktestReport
from core.contracts.v1 import OhlcvCandle
from core.strategies.registry import strategy_version


@dataclass(frozen=True, slots=True)
class WalkForwardFold:
    fold_index: int
    training_bars: int
    test_bars: int
    report: BacktestReport


@dataclass(frozen=True, slots=True)
class WalkForwardReport:
    method: str
    parameter_policy: str
    total_bars: int
    training_bars_initial: int
    test_bars_per_fold: int
    folds: tuple[WalkForwardFold, ...]
    mean_fold_return_fraction: float
    median_fold_return_fraction: float
    worst_fold_drawdown_fraction: float
    total_fills: int

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def run_walk_forward(
    engine: BacktestEngine,
    candles: list[OhlcvCandle] | tuple[OhlcvCandle, ...],
    *,
    training_bars: int,
    test_bars: int,
    folds: int,
) -> WalkForwardReport:
    """Evaluate fixed parameters on sequential test windows after expanding warm-up history.

    No parameter fitting or selection is performed. The training prefix is used only
    to warm indicators, so each fold starts flat with fresh simulated capital.
    """
    history = engine._validate_history(candles)
    required = max(
        engine.feature_config.slow_window,
        engine.feature_config.momentum_window + 1,
        engine.feature_config.atr_window + 1,
        engine.feature_config.volatility_window + 1,
        engine.feature_config.volume_window + 1,
    )
    if training_bars < required:
        raise BacktestInputError(
            f"training_bars must be at least {required} for indicator warm-up"
        )
    if test_bars < 2 or not 1 <= folds <= 20:
        raise BacktestInputError("test_bars must be at least 2 and folds between 1 and 20")
    required_total = training_bars + test_bars * folds
    if required_total > len(history):
        raise BacktestInputError(
            f"walk-forward requires {required_total} candles; received {len(history)}"
        )

    results: list[WalkForwardFold] = []
    returns: list[float] = []
    drawdowns: list[float] = []
    total_fills = 0
    for fold_index in range(folds):
        start = training_bars + fold_index * test_bars
        end = start + test_bars
        report = engine.run(
            history[:end],
            evaluation_start_index=start,
        )
        results.append(
            WalkForwardFold(
                fold_index=fold_index + 1,
                training_bars=start,
                test_bars=test_bars,
                report=report,
            )
        )
        returns.append(report.metrics.total_return_fraction)
        drawdowns.append(report.metrics.max_drawdown_fraction)
        total_fills += len(report.fills)

    mean_return = math.fsum(returns) / len(returns)
    median_return = statistics.median(returns)
    return WalkForwardReport(
        method="expanding-window, sequential out-of-sample",
        parameter_policy=(
            f"fixed parameters for strategy '{engine.config.strategy_id}' "
            f"(version {strategy_version(engine.config.strategy_id)}); "
            "no fitting or selection on test windows"
        ),
        total_bars=len(history),
        training_bars_initial=training_bars,
        test_bars_per_fold=test_bars,
        folds=tuple(results),
        mean_fold_return_fraction=mean_return,
        median_fold_return_fraction=median_return,
        worst_fold_drawdown_fraction=max(drawdowns, default=0.0),
        total_fills=total_fills,
    )
