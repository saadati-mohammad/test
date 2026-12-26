from __future__ import annotations

from dataclasses import replace
from decimal import Decimal
from uuid import NAMESPACE_URL, uuid5

import pytest

from core.app_settings import RuntimeSettings
from core.backtesting.engine import BacktestConfig, BacktestEngine, BacktestInputError
from core.contracts.v1 import OhlcvCandle

POOL = "0x0000000000000000000000000000000000000011"
BASE = "0x0000000000000000000000000000000000000022"
USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bdA02913"
START = 1_800_000_000_000
INTERVAL = 60_000


def history(count: int = 90, pattern: str = "up") -> list[OhlcvCandle]:
    candles: list[OhlcvCandle] = []
    price = 1.0
    for index in range(count):
        if pattern == "down_after_up":
            change = 0.003 if index < count // 2 else -0.006
        elif pattern == "flat":
            change = 0.0
        else:
            change = 0.003
        next_price = price * (1.0 + change)
        bucket = START + index * INTERVAL
        candles.append(OhlcvCandle(
            candle_id=uuid5(NAMESPACE_URL, f"{pattern}-{index}"),
            chain_id=8453,
            pool_address=POOL,
            base_token_address=BASE,
            quote_token_address=USDC,
            timeframe="minute",
            aggregate=1,
            interval_seconds=60,
            bucket_start_ms=bucket,
            open_quote_per_base=f"{price:.12f}",
            high_quote_per_base=f"{max(price, next_price) * 1.002:.12f}",
            low_quote_per_base=f"{min(price, next_price) * 0.998:.12f}",
            close_quote_per_base=f"{next_price:.12f}",
            volume_quote="10000",
            source="fixture",
            fetched_at_ms=bucket + INTERVAL,
        ))
        price = next_price
    return candles


def _scenario_engine(config: BacktestConfig | None = None) -> BacktestEngine:
    scenario = config or BacktestConfig()
    return BacktestEngine(config=replace(
        scenario,
        pool_liquidity_quote_assumption=Decimal("1000000"),
    ))


def test_backtest_is_deterministic_and_fills_next_open() -> None:
    candles = history()
    engine = _scenario_engine()
    first = engine.run(candles)
    second = engine.run(candles)
    assert first == second
    assert first.bars_used == len(candles)
    assert first.fills
    fill = first.fills[0]
    assert fill.action == "buy"
    assert fill.executed_at_ms == fill.signal_at_ms
    assert Decimal(fill.fill_price_quote) > Decimal(fill.reference_price_quote)
    assert Decimal(fill.fee_quote) > 0
    assert Decimal(fill.gas_quote) > 0
    assert first.metrics.annualized_volatility is not None
    expected_turnover = sum(
        (Decimal(item.notional_quote) for item in first.fills), Decimal("0")
    ).quantize(Decimal("0.00000001"))
    assert first.metrics.total_turnover_quote == str(expected_turnover)
    assert 0 <= first.metrics.average_exposure_fraction <= 1
    assert 0 <= first.metrics.time_in_market_fraction <= 1
    assert (
        first.to_dict()["metrics"]["total_return_fraction"]
        == first.metrics.total_return_fraction
    )


def test_backtest_drawdown_includes_adverse_intrabar_wick() -> None:
    candles = history()
    baseline = _scenario_engine().run(candles)
    assert baseline.fills
    first_fill_index = (baseline.fills[0].executed_at_ms - START) // INTERVAL
    candle = candles[first_fill_index]
    wick_low = Decimal(candle.low_quote_per_base) * Decimal("0.01")
    candles[first_fill_index] = candle.model_copy(
        update={"low_quote_per_base": format(wick_low, "f")}
    )

    with_intrabar_wick = _scenario_engine().run(candles)
    assert (
        with_intrabar_wick.metrics.max_drawdown_fraction
        > baseline.metrics.max_drawdown_fraction
    )


def test_backtest_applies_sell_signal_and_tracks_realized_pnl() -> None:
    report = _scenario_engine(BacktestConfig(
        taker_fee_bps=Decimal("10"),
        adverse_slippage_bps=Decimal("5"),
    )).run(history(pattern="down_after_up"))
    assert any(fill.action == "sell" for fill in report.fills)
    assert report.metrics.sell_fills > 0
    assert report.metrics.sortino_ratio is not None
    assert report.metrics.calmar_ratio is not None


def test_backtest_oos_window_uses_training_only_for_indicator_warmup() -> None:
    candles = history(120)
    engine = _scenario_engine()
    full = engine.run(candles)
    oos = engine.run(candles, evaluation_start_index=60)
    assert oos.start_at_ms == candles[60].bucket_start_ms
    assert oos.bars_used == 60
    assert all(fill.signal_at_ms >= candles[59].bucket_start_ms for fill in oos.fills)
    assert oos.metrics.initial_equity_quote == full.metrics.initial_equity_quote


def test_backtest_oos_window_requires_complete_indicator_warmup() -> None:
    with pytest.raises(BacktestInputError, match="warm-up"):
        BacktestEngine().run(history(), evaluation_start_index=10)


def test_backtest_without_historical_depth_fails_closed() -> None:
    report = BacktestEngine().run(history())
    assert report.fills == ()
    assert report.rejections
    assert any("liquidity" in rejection.reason for rejection in report.rejections)
    assert any("fail closed" in item for item in report.assumptions)


def test_walk_forward_uses_expanding_training_and_sequential_test_windows() -> None:
    from core.backtesting.walk_forward import run_walk_forward

    candles = history(240)
    report = run_walk_forward(
        _scenario_engine(),
        candles,
        training_bars=60,
        test_bars=40,
        folds=3,
    )
    assert [fold.fold_index for fold in report.folds] == [1, 2, 3]
    assert [fold.training_bars for fold in report.folds] == [60, 100, 140]
    assert [fold.test_bars for fold in report.folds] == [40, 40, 40]
    assert report.total_fills == sum(len(fold.report.fills) for fold in report.folds)
    assert all(
        fold.report.start_at_ms == candles[60 + index * 40].bucket_start_ms
        for index, fold in enumerate(report.folds)
    )


def test_walk_forward_rejects_insufficient_history() -> None:
    from core.backtesting.walk_forward import run_walk_forward

    with pytest.raises(BacktestInputError, match="requires"):
        run_walk_forward(
            _scenario_engine(),
            history(100),
            training_bars=60,
            test_bars=30,
            folds=2,
        )


def test_backtest_rejects_empty_insufficient_or_gapped_history() -> None:
    engine = BacktestEngine()
    with pytest.raises(BacktestInputError, match="cannot be empty"):
        engine.run([])
    with pytest.raises(BacktestInputError, match="need more"):
        engine.run(history(20))
    candles = history()
    with pytest.raises(BacktestInputError, match="missing or irregular"):
        engine.run(candles[:20] + candles[21:])


def test_backtest_rejects_mixed_pool_duplicate_and_non_base_data() -> None:
    candles = history()
    duplicate = candles[:-1] + [candles[-2]]
    with pytest.raises(BacktestInputError, match="duplicate"):
        BacktestEngine().run(duplicate)
    wrong_pool = OhlcvCandle.model_validate(
        candles[-1].model_dump()
        | {"pool_address": "0x0000000000000000000000000000000000000099"}
    )
    with pytest.raises(BacktestInputError, match="one pool"):
        BacktestEngine().run(candles[:-1] + [wrong_pool])
    wrong_quote = OhlcvCandle.model_validate(
        candles[0].model_dump()
        | {"quote_token_address": "0x0000000000000000000000000000000000000099"}
    )
    with pytest.raises(BacktestInputError, match="Base USDC"):
        BacktestEngine().run([wrong_quote] + candles[1:])


def test_backtest_rejects_future_timestamp_and_invalid_costs() -> None:
    candles = history()
    invalid = OhlcvCandle.model_validate(
        candles[0].model_dump() | {"fetched_at_ms": candles[0].bucket_start_ms}
    )
    with pytest.raises(BacktestInputError, match="before its own bucket"):
        BacktestEngine().run([invalid] + candles[1:])
    with pytest.raises(ValueError):
        BacktestConfig(taker_fee_bps=Decimal("10000"))


def test_runtime_settings_factory_uses_dynamic_configuration() -> None:
    settings = RuntimeSettings(
        max_order_notional=Decimal("25"),
        paper_fee_bps=Decimal("12"),
        paper_slippage_bps=Decimal("20"),
        feature_fast_window=4,
        feature_slow_window=12,
    )
    engine = BacktestEngine.from_runtime_settings(settings)
    assert engine.config.max_order_notional == Decimal("25")
    assert engine.config.taker_fee_bps == Decimal("12")
    assert engine.feature_config.slow_window == 12



def test_out_of_sample_report_bounds_and_benchmark_start_at_test_window() -> None:
    candles = history()
    start_index = 60
    engine = _scenario_engine()
    report = engine.run(candles, evaluation_start_index=start_index)

    assert report.start_at_ms == candles[start_index].bucket_start_ms
    assert report.bars_used == len(candles) - start_index
    assert report.config["evaluation_start_index"] == start_index
    assert report.config["training_warmup_bars"] == start_index
    assert report.config["evaluation_start_at_ms"] == candles[start_index].bucket_start_ms
    expected_benchmark = engine._buy_and_hold_return(candles[start_index], candles[-1])
    assert report.metrics.buy_and_hold_return_fraction == expected_benchmark
    assert all(fill.executed_at_ms >= report.start_at_ms for fill in report.fills)



def test_backtest_reports_selected_research_strategy_version() -> None:
    settings = RuntimeSettings().model_copy(
        update={"strategy_id": "range-mean-reversion"}
    )
    engine = BacktestEngine.from_runtime_settings(
        settings,
        pool_liquidity_quote_assumption=Decimal("1000000"),
    )
    report = engine.run(history())
    assert report.strategy_id == "range-mean-reversion"
    assert report.strategy_version == "0.1.0-research"
    assert report.config["strategy_id"] == "range-mean-reversion"

def test_walk_forward_policy_names_selected_strategy_and_version() -> None:
    from core.backtesting.walk_forward import run_walk_forward

    settings = RuntimeSettings().model_copy(
        update={"strategy_id": "range-mean-reversion"}
    )
    engine = BacktestEngine.from_runtime_settings(
        settings,
        pool_liquidity_quote_assumption=Decimal("1000000"),
    )
    report = run_walk_forward(
        engine,
        history(240),
        training_bars=60,
        test_bars=40,
        folds=3,
    )

    assert "range-mean-reversion" in report.parameter_policy
    assert "0.1.0-research" in report.parameter_policy
    assert "no fitting or selection" in report.parameter_policy
    assert all(
        fold.report.strategy_id == "range-mean-reversion" for fold in report.folds
    )
