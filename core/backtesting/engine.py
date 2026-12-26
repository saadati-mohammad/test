"""Deterministic Base spot OHLCV backtest with next-bar-open fills and explicit costs."""

from __future__ import annotations

import hashlib
import json
import math
from dataclasses import asdict, dataclass
from decimal import Decimal, InvalidOperation
from typing import Any

from core.app_settings import BASE_USDC, RuntimeSettings
from core.contracts.v1 import OhlcvCandle, Signal, SignalAction
from core.features.ohlcv import OhlcvFeatureConfig, compute_ohlcv_features
from core.risk_reference import (
    RiskEngineIntentV2,
    RiskEngineLimitsV2,
    validate_v2,
)
from core.strategies.mean_reversion import MeanReversionParameters
from core.strategies.momentum import MomentumParameters
from core.strategies.registry import (
    StrategyParameters,
    evaluate_strategy_signal,
    strategy_version,
)

ZERO = Decimal("0")
ONE = Decimal("1")
BPS = Decimal("10000")
DAY_MS = 86_400_000


class BacktestInputError(ValueError):
    """Raised when history or backtest configuration is invalid."""


def _decimal(value: str | Decimal, name: str, *, allow_zero: bool = False) -> Decimal:
    try:
        parsed = value if isinstance(value, Decimal) else Decimal(value)
    except (InvalidOperation, ValueError, TypeError) as exc:
        raise BacktestInputError(f"{name} must be a decimal value") from exc
    if not parsed.is_finite() or parsed < ZERO or (not allow_zero and parsed == ZERO):
        raise BacktestInputError(f"{name} must be {'non-negative' if allow_zero else 'positive'} and finite")
    return parsed


def _money(value: Decimal) -> str:
    return format(value.quantize(Decimal("0.00000001")), "f")


def _safe_fraction(value: Decimal, base: Decimal) -> float:
    return float(value / base) if base > ZERO else 0.0


@dataclass(frozen=True, slots=True)
class BacktestConfig:
    initial_cash_quote: Decimal = Decimal("10000")
    taker_fee_bps: Decimal = Decimal("30")
    adverse_slippage_bps: Decimal = Decimal("50")
    gas_cost_quote_per_side: Decimal = Decimal("0.05")
    max_order_fraction: Decimal = Decimal("0.02")
    max_order_notional: Decimal = Decimal("100")
    max_asset_exposure: Decimal = Decimal("250")
    max_total_exposure: Decimal = Decimal("500")
    daily_loss_limit: Decimal = Decimal("50")
    max_drawdown_fraction: Decimal = Decimal("0.05")
    min_pool_liquidity: Decimal = Decimal("250000")
    strategy_id: str = "baseline-momentum"
    pool_liquidity_quote_assumption: Decimal | None = None
    max_slippage_bps: Decimal = Decimal("75")
    max_fills: int = 100_000
    annualization_periods: int = 525_600

    def __post_init__(self) -> None:
        positive = (
            "initial_cash_quote", "max_order_fraction", "max_order_notional",
            "max_asset_exposure", "max_total_exposure", "daily_loss_limit",
            "max_drawdown_fraction",
        )
        non_negative = (
            "taker_fee_bps", "adverse_slippage_bps", "gas_cost_quote_per_side",
            "min_pool_liquidity", "max_slippage_bps",
        )
        for field in positive:
            value = getattr(self, field)
            if not isinstance(value, Decimal) or not value.is_finite() or value <= ZERO:
                raise ValueError(f"{field} must be positive and finite")
        for field in non_negative:
            value = getattr(self, field)
            if not isinstance(value, Decimal) or not value.is_finite() or value < ZERO:
                raise ValueError(f"{field} must be non-negative and finite")
        if self.strategy_id not in {"baseline-momentum", "range-mean-reversion"}:
            raise ValueError("unsupported strategy_id")
        if self.max_order_fraction > ONE or self.max_drawdown_fraction > ONE:
            raise ValueError("order and drawdown fractions cannot exceed 1")
        if self.max_asset_exposure > self.max_total_exposure:
            raise ValueError("asset exposure cannot exceed total exposure")
        if self.taker_fee_bps >= BPS or self.adverse_slippage_bps >= BPS:
            raise ValueError("fee and adverse slippage must be below 10000 bps")
        if (
            self.pool_liquidity_quote_assumption is not None
            and (
                not isinstance(self.pool_liquidity_quote_assumption, Decimal)
                or not self.pool_liquidity_quote_assumption.is_finite()
                or self.pool_liquidity_quote_assumption <= ZERO
            )
        ):
            raise ValueError("pool_liquidity_quote_assumption must be positive and finite when set")
        if self.max_fills <= 0 or self.annualization_periods <= 0:
            raise ValueError("max_fills and annualization_periods must be positive")


@dataclass(frozen=True, slots=True)
class BacktestFill:
    signal_id: str
    action: str
    signal_at_ms: int
    executed_at_ms: int
    reference_price_quote: str
    fill_price_quote: str
    quantity: str
    notional_quote: str
    fee_quote: str
    gas_quote: str
    realized_pnl_quote: str


@dataclass(frozen=True, slots=True)
class BacktestRejection:
    signal_id: str
    action: str
    evaluated_at_ms: int
    reason: str


@dataclass(frozen=True, slots=True)
class BacktestEquityPoint:
    timestamp_ms: int
    equity_quote: str
    cash_quote: str
    position_value_quote: str
    drawdown_fraction: float


@dataclass(frozen=True, slots=True)
class BacktestMetrics:
    initial_equity_quote: str
    final_equity_quote: str
    total_return_fraction: float
    buy_and_hold_return_fraction: float
    max_drawdown_fraction: float
    sharpe_ratio: float | None
    annualized_volatility: float | None
    sortino_ratio: float | None
    calmar_ratio: float | None
    total_turnover_quote: str
    average_exposure_fraction: float
    time_in_market_fraction: float
    buy_fills: int
    sell_fills: int
    profitable_sell_fills: int
    win_rate: float | None
    profit_factor: float | None
    total_fees_quote: str
    total_gas_quote: str
    total_realized_pnl_quote: str
    open_position_quantity: str
    open_position_market_value_quote: str


@dataclass(frozen=True, slots=True)
class BacktestReport:
    chain_id: int
    pool_address: str
    base_token_address: str
    quote_token_address: str
    timeframe: str
    aggregate: int
    start_at_ms: int
    end_at_ms: int
    bars_used: int
    strategy_id: str
    strategy_version: str
    parameters_hash: str
    config: dict[str, Any]
    metrics: BacktestMetrics
    fills: tuple[BacktestFill, ...]
    rejections: tuple[BacktestRejection, ...]
    equity_curve: tuple[BacktestEquityPoint, ...]
    assumptions: tuple[str, ...]

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


@dataclass(slots=True)
class _Portfolio:
    cash: Decimal
    quantity: Decimal
    cost_basis: Decimal
    realized_pnl: Decimal
    total_fees: Decimal
    total_gas: Decimal
    peak_equity: Decimal
    day_bucket: int
    day_start_equity: Decimal
    min_daily_equity: Decimal
    max_drawdown: Decimal


class BacktestEngine:
    """Replay closed candles only; signals fill at the next candle open."""

    def __init__(
        self,
        *,
        config: BacktestConfig | None = None,
        feature_config: OhlcvFeatureConfig | None = None,
        strategy_parameters: StrategyParameters | None = None,
    ) -> None:
        self.config = config or BacktestConfig()
        self.feature_config = feature_config or OhlcvFeatureConfig()
        self.strategy_parameters = strategy_parameters or (
            MomentumParameters()
            if self.config.strategy_id == "baseline-momentum"
            else MeanReversionParameters()
        )

    @classmethod
    def from_runtime_settings(
        cls,
        settings: RuntimeSettings,
        *,
        pool_liquidity_quote_assumption: Decimal | None = None,
    ) -> BacktestEngine:
        return cls(
            config=BacktestConfig(
                initial_cash_quote=settings.paper_initial_balance,
                taker_fee_bps=settings.paper_fee_bps,
                adverse_slippage_bps=settings.paper_slippage_bps,
                gas_cost_quote_per_side=settings.paper_gas_per_side,
                max_order_fraction=settings.max_order_fraction,
                max_order_notional=settings.max_order_notional,
                max_asset_exposure=settings.max_asset_exposure,
                max_total_exposure=settings.max_total_exposure,
                daily_loss_limit=settings.max_daily_loss,
                max_drawdown_fraction=settings.max_drawdown_fraction,
                min_pool_liquidity=settings.min_pool_liquidity,
                strategy_id=settings.strategy_id,
                pool_liquidity_quote_assumption=pool_liquidity_quote_assumption,
                max_slippage_bps=settings.max_slippage_bps,
            ),
            feature_config=OhlcvFeatureConfig(
                fast_window=settings.feature_fast_window,
                slow_window=settings.feature_slow_window,
                momentum_window=settings.feature_momentum_window,
                atr_window=settings.feature_atr_window,
                volatility_window=settings.feature_volatility_window,
                volume_window=settings.feature_volume_window,
            ),
            strategy_parameters=(
                MomentumParameters(
                    momentum_entry_threshold=float(settings.momentum_entry_threshold),
                    momentum_exit_threshold=float(settings.momentum_exit_threshold),
                    minimum_volume_ratio=float(settings.min_volume_ratio),
                    maximum_atr_pct=float(settings.max_atr_pct),
                    maximum_realized_volatility=float(settings.max_realized_volatility),
                )
                if settings.strategy_id == "baseline-momentum"
                else MeanReversionParameters()
            ),
        )

    def _validate_history(
        self, candles: list[OhlcvCandle] | tuple[OhlcvCandle, ...]
    ) -> tuple[OhlcvCandle, ...]:
        if not candles:
            raise BacktestInputError("OHLCV history cannot be empty")
        history = tuple(candles)
        first = history[0]
        if first.chain_id != 8453:
            raise BacktestInputError("MVP backtesting is restricted to Base chain ID 8453")
        if first.quote_token_address.lower() != BASE_USDC.lower():
            raise BacktestInputError("MVP backtesting requires the allowlisted Base USDC quote token")
        identity = (
            first.chain_id, first.pool_address.lower(), first.base_token_address.lower(),
            first.quote_token_address.lower(), first.timeframe, first.aggregate, first.interval_seconds,
        )
        prior_bucket: int | None = None
        seen: set[str] = set()
        for candle in history:
            actual = (
                candle.chain_id, candle.pool_address.lower(), candle.base_token_address.lower(),
                candle.quote_token_address.lower(), candle.timeframe, candle.aggregate,
                candle.interval_seconds,
            )
            if actual != identity:
                raise BacktestInputError("all backtest candles must belong to one pool and interval")
            if str(candle.candle_id) in seen:
                raise BacktestInputError("duplicate candle IDs are not allowed")
            seen.add(str(candle.candle_id))
            if prior_bucket is not None:
                if candle.bucket_start_ms <= prior_bucket:
                    raise BacktestInputError("backtest candles must be strictly chronological")
                if candle.bucket_start_ms - prior_bucket != first.interval_seconds * 1000:
                    raise BacktestInputError("backtest history contains a missing or irregular candle interval")
            prior_bucket = candle.bucket_start_ms
            close_at = candle.bucket_start_ms + candle.interval_seconds * 1000
            if candle.fetched_at_ms < close_at:
                raise BacktestInputError("candle cannot be fetched before its own bucket closes")
            for name in (
                "open_quote_per_base", "high_quote_per_base", "low_quote_per_base",
                "close_quote_per_base",
            ):
                _decimal(getattr(candle, name), name)
            volume = _decimal(candle.volume_quote, "volume_quote", allow_zero=True)
            if volume < ZERO:
                raise BacktestInputError("volume_quote must be non-negative")
        return history

    def run(
        self,
        candles: list[OhlcvCandle] | tuple[OhlcvCandle, ...],
        *,
        evaluation_start_index: int = 0,
    ) -> BacktestReport:
        history = self._validate_history(candles)
        required = max(
            self.feature_config.slow_window,
            self.feature_config.momentum_window + 1,
            self.feature_config.atr_window + 1,
            self.feature_config.volatility_window + 1,
            self.feature_config.volume_window + 1,
        )
        if len(history) <= required:
            raise BacktestInputError(f"need more than {required} closed candles")
        if (
            type(evaluation_start_index) is not int
            or evaluation_start_index < 0
            or evaluation_start_index >= len(history)
        ):
            raise BacktestInputError("evaluation_start_index is outside the supplied history")
        if evaluation_start_index and evaluation_start_index < required:
            raise BacktestInputError(
                f"out-of-sample evaluation requires at least {required} warm-up candles"
            )
        if len(history) - evaluation_start_index < 2:
            raise BacktestInputError("out-of-sample window requires at least two candles")

        cfg = self.config
        first = history[evaluation_start_index]
        initial = cfg.initial_cash_quote
        portfolio = _Portfolio(
            cash=initial,
            quantity=ZERO,
            cost_basis=ZERO,
            realized_pnl=ZERO,
            total_fees=ZERO,
            total_gas=ZERO,
            peak_equity=initial,
            day_bucket=first.bucket_start_ms // DAY_MS,
            day_start_equity=initial,
            min_daily_equity=initial,
            max_drawdown=ZERO,
        )
        fills: list[BacktestFill] = []
        rejected: list[BacktestRejection] = []
        equity_curve: list[BacktestEquityPoint] = []
        pending: Signal | None = None
        for index, candle in enumerate(history):
            bar_open = _decimal(candle.open_quote_per_base, "open")
            bar_high = _decimal(candle.high_quote_per_base, "high")
            bar_low = _decimal(candle.low_quote_per_base, "low")
            bar_close = _decimal(candle.close_quote_per_base, "close")
            day = candle.bucket_start_ms // DAY_MS
            if day != portfolio.day_bucket:
                portfolio.day_bucket = day
                portfolio.day_start_equity = self._equity(portfolio, bar_open)
                portfolio.min_daily_equity = portfolio.day_start_equity

            if pending is not None and index >= evaluation_start_index:
                self._execute_pending(
                    pending, candle, bar_open, portfolio, fills, rejected
                )
                pending = None

            if index < evaluation_start_index:
                if index < len(history) - 1 and index >= required - 1:
                    close_at = candle.bucket_start_ms + candle.interval_seconds * 1000
                    start = max(0, index - required + 1)
                    features = compute_ohlcv_features(
                        history[start:index + 1],
                        as_of_ms=close_at,
                        config=self.feature_config,
                    )
                    pending = evaluate_strategy_signal(
                        self.config.strategy_id,
                        features,
                        candle,
                        parameters=self.strategy_parameters,
                        has_position=False,
                    )
                continue

            # Conservative OHLC path assumption: the bar high occurs before its low.
            # OHLC candles do not reveal the true order of intrabar extrema.
            intrabar_peak_equity = self._equity(portfolio, bar_high)
            portfolio.peak_equity = max(portfolio.peak_equity, intrabar_peak_equity)
            adverse_equity = self._equity(portfolio, bar_low)
            portfolio.min_daily_equity = min(portfolio.min_daily_equity, adverse_equity)
            drawdown = (
                max(ZERO, (portfolio.peak_equity - adverse_equity) / portfolio.peak_equity)
                if portfolio.peak_equity > ZERO else ZERO
            )
            portfolio.max_drawdown = max(portfolio.max_drawdown, drawdown)
            close_equity = self._equity(portfolio, bar_close)
            position_value = portfolio.quantity * bar_close
            equity_curve.append(
                BacktestEquityPoint(
                    timestamp_ms=candle.bucket_start_ms + candle.interval_seconds * 1000,
                    equity_quote=_money(close_equity),
                    cash_quote=_money(portfolio.cash),
                    position_value_quote=_money(position_value),
                    drawdown_fraction=float(drawdown),
                )
            )

            if index < len(history) - 1 and index >= required - 1:
                close_at = candle.bucket_start_ms + candle.interval_seconds * 1000
                start = max(0, index - required + 1)
                features = compute_ohlcv_features(
                    history[start:index + 1],
                    as_of_ms=close_at,
                    config=self.feature_config,
                )
                pending = evaluate_strategy_signal(
                    self.config.strategy_id,
                    features,
                    candle,
                    parameters=self.strategy_parameters,
                    has_position=portfolio.quantity > ZERO,
                )

        final_price = _decimal(history[-1].close_quote_per_base, "final close")
        final_equity = self._equity(portfolio, final_price)
        sell_fills = [fill for fill in fills if fill.action == "sell"]
        winning = [Decimal(fill.realized_pnl_quote) for fill in sell_fills if Decimal(fill.realized_pnl_quote) > ZERO]
        losing = [Decimal(fill.realized_pnl_quote) for fill in sell_fills if Decimal(fill.realized_pnl_quote) < ZERO]
        wins = sum(winning, ZERO)
        losses = abs(sum(losing, ZERO))
        profit_factor = float(wins / losses) if losses > ZERO else None
        returns: list[float] = []
        previous: Decimal | None = None
        for point in equity_curve:
            equity = Decimal(point.equity_quote)
            if previous is not None and previous > ZERO:
                returns.append(float(equity / previous - ONE))
            previous = equity
        sharpe: float | None = None
        annualized_volatility: float | None = None
        sortino: float | None = None
        annualized_return: float | None = None
        if returns:
            mean = math.fsum(returns) / len(returns)
            downside_variance = math.fsum(
                min(value, 0.0) ** 2 for value in returns
            ) / len(returns)
            downside_deviation = math.sqrt(downside_variance)
            if downside_deviation > 0:
                value = mean / downside_deviation * math.sqrt(cfg.annualization_periods)
                sortino = value if math.isfinite(value) else None
            if len(returns) >= 2:
                variance = math.fsum((value - mean) ** 2 for value in returns) / (len(returns) - 1)
                deviation = math.sqrt(variance)
                if deviation > 0:
                    volatility = deviation * math.sqrt(cfg.annualization_periods)
                    annualized_volatility = volatility if math.isfinite(volatility) else None
                    value = mean / deviation * math.sqrt(cfg.annualization_periods)
                    sharpe = value if math.isfinite(value) else None
            if final_equity > ZERO and initial > ZERO:
                try:
                    cagr = math.pow(float(final_equity / initial), cfg.annualization_periods / len(returns)) - 1.0
                    annualized_return = cagr if math.isfinite(cagr) else None
                except (OverflowError, ValueError, ZeroDivisionError):
                    annualized_return = None
        calmar = (
            annualized_return / float(portfolio.max_drawdown)
            if annualized_return is not None and portfolio.max_drawdown > ZERO
            else None
        )
        total_turnover = sum(
            (Decimal(fill.notional_quote) for fill in fills), ZERO
        )
        exposure_fractions = [
            float(Decimal(point.position_value_quote) / Decimal(point.equity_quote))
            if Decimal(point.equity_quote) > ZERO else 0.0
            for point in equity_curve
        ]
        average_exposure = (
            math.fsum(exposure_fractions) / len(exposure_fractions)
            if exposure_fractions else 0.0
        )
        time_in_market = (
            sum(1 for point in equity_curve if Decimal(point.position_value_quote) > ZERO)
            / len(equity_curve)
            if equity_curve else 0.0
        )

        params_json = json.dumps(
            {key: str(value) for key, value in asdict(self.strategy_parameters).items()},
            sort_keys=True,
            separators=(",", ":"),
        )
        parameter_hash = hashlib.sha256(params_json.encode("utf-8")).hexdigest()
        config_payload = {
            key: str(value) if isinstance(value, Decimal) else value
            for key, value in asdict(cfg).items()
        }
        config_payload["evaluation_start_index"] = evaluation_start_index
        config_payload["training_warmup_bars"] = evaluation_start_index
        config_payload["evaluation_start_at_ms"] = first.bucket_start_ms
        metrics = BacktestMetrics(
            initial_equity_quote=_money(initial),
            final_equity_quote=_money(final_equity),
            total_return_fraction=_safe_fraction(final_equity - initial, initial),
            buy_and_hold_return_fraction=self._buy_and_hold_return(first, history[-1]),
            max_drawdown_fraction=float(portfolio.max_drawdown),
            sharpe_ratio=sharpe,
            annualized_volatility=annualized_volatility,
            sortino_ratio=sortino,
            calmar_ratio=calmar,
            total_turnover_quote=_money(total_turnover),
            average_exposure_fraction=average_exposure,
            time_in_market_fraction=time_in_market,
            buy_fills=sum(1 for fill in fills if fill.action == "buy"),
            sell_fills=len(sell_fills),
            profitable_sell_fills=len(winning),
            win_rate=len(winning) / len(sell_fills) if sell_fills else None,
            profit_factor=profit_factor,
            total_fees_quote=_money(portfolio.total_fees),
            total_gas_quote=_money(portfolio.total_gas),
            total_realized_pnl_quote=_money(portfolio.realized_pnl),
            open_position_quantity=_money(portfolio.quantity),
            open_position_market_value_quote=_money(portfolio.quantity * final_price),
        )
        assumptions = [
            "Signals are evaluated after a complete candle and fills occur at the next candle open.",
            "Fee, adverse slippage and gas are model assumptions, not historical execution facts.",
            "Intrabar drawdown assumes the bar high occurs before its low; OHLC data cannot establish that ordering.",
            "The Python V2 risk reference mirrors the Rust policy for research replay; live/paper worker authorization uses the Rust executable.",
            "No historical MEV, exact reserve curve, transaction inclusion delay, reorg or failed transaction model is inferred.",
            "An open position is marked to the final close and is not forcibly liquidated.",
            "Sharpe, Sortino, volatility and CAGR use the configured annualization periods and are unstable on short or serially correlated samples.",
            "Buy-and-hold benchmark includes the same modeled entry and exit fee, slippage and gas assumptions.",
        ]
        if cfg.pool_liquidity_quote_assumption is None:
            assumptions.append(
                "No historical per-candle liquidity/depth feed is available; pool-liquidity checks fail closed and related orders are rejected."
            )
        else:
            assumptions.append(
                "A constant operator-supplied pool-liquidity scenario is applied to every candle; it is not historical observed depth or executable V3 liquidity."
            )
        return BacktestReport(
            chain_id=first.chain_id,
            pool_address=first.pool_address,
            base_token_address=first.base_token_address,
            quote_token_address=first.quote_token_address,
            timeframe=first.timeframe,
            aggregate=first.aggregate,
            start_at_ms=first.bucket_start_ms,
            end_at_ms=history[-1].bucket_start_ms + history[-1].interval_seconds * 1000,
            bars_used=len(history) - evaluation_start_index,
            strategy_id=cfg.strategy_id,
            strategy_version=strategy_version(cfg.strategy_id),
            parameters_hash=parameter_hash,
            config=config_payload,
            metrics=metrics,
            fills=tuple(fills),
            rejections=tuple(rejected),
            equity_curve=tuple(equity_curve),
            assumptions=tuple(assumptions),
        )

    def _equity(self, portfolio: _Portfolio, price: Decimal) -> Decimal:
        return portfolio.cash + portfolio.quantity * price

    def _execute_pending(
        self,
        signal: Signal,
        candle: OhlcvCandle,
        reference_price: Decimal,
        portfolio: _Portfolio,
        fills: list[BacktestFill],
        rejected: list[BacktestRejection],
    ) -> None:
        if signal.action is SignalAction.HOLD:
            return
        if len(fills) >= self.config.max_fills:
            raise BacktestInputError("backtest exceeded configured max_fills")

        cfg = self.config
        equity = self._equity(portfolio, reference_price)
        if equity <= ZERO:
            rejected.append(BacktestRejection(
                str(signal.signal_id), signal.action.value,
                candle.bucket_start_ms, "invalid_equity",
            ))
            return
        current_asset = portfolio.quantity * reference_price
        current_total = current_asset
        if signal.action is SignalAction.BUY:
            cash_capacity = max(
                ZERO,
                portfolio.cash - cfg.gas_cost_quote_per_side,
            ) / (ONE + cfg.taker_fee_bps / BPS)
            capacity = min(
                cfg.max_asset_exposure - current_asset,
                cfg.max_total_exposure - current_total,
            )
            notional = min(
                cfg.max_order_notional,
                equity * cfg.max_order_fraction,
                cash_capacity,
                capacity,
            )
            reduce_only = False
            if notional <= ZERO:
                rejected.append(BacktestRejection(
                    str(signal.signal_id), "buy", candle.bucket_start_ms,
                    "no_cash_or_exposure_capacity",
                ))
                return
            proposed_asset = current_asset + notional
            proposed_total = current_total + notional
            fill_price = reference_price * (ONE + cfg.adverse_slippage_bps / BPS)
            quantity = notional / fill_price
        else:
            if portfolio.quantity <= ZERO:
                return
            notional = min(
                cfg.max_order_notional,
                equity * cfg.max_order_fraction,
                current_asset,
            )
            if notional <= ZERO:
                return
            reduce_only = True
            proposed_asset = max(ZERO, current_asset - notional)
            proposed_total = max(ZERO, current_total - notional)
            fill_price = reference_price * (ONE - cfg.adverse_slippage_bps / BPS)
            quantity = min(portfolio.quantity, notional / reference_price)

        if fill_price <= ZERO or quantity <= ZERO:
            rejected.append(BacktestRejection(
                str(signal.signal_id), signal.action.value,
                candle.bucket_start_ms, "invalid_fill_price_or_quantity",
            ))
            return

        day_loss = max(
            ZERO,
            portfolio.day_start_equity - min(portfolio.min_daily_equity, equity),
        )
        current_drawdown = (
            max(ZERO, (portfolio.peak_equity - equity) / portfolio.peak_equity)
            if portfolio.peak_equity > ZERO else ZERO
        )
        drawdown = max(portfolio.max_drawdown, current_drawdown)
        request = RiskEngineIntentV2(
            notional=float(notional),
            current_asset_exposure=float(current_asset),
            proposed_asset_exposure=float(proposed_asset),
            current_total_exposure=float(current_total),
            proposed_total_exposure=float(proposed_total),
            current_daily_loss=float(day_loss),
            current_drawdown_fraction=float(drawdown),
            pool_liquidity=float(cfg.pool_liquidity_quote_assumption or ZERO),
            estimated_slippage_bps=float(cfg.adverse_slippage_bps),
            market_data_age_ms=0,
            reduce_only=reduce_only,
        )
        limits = RiskEngineLimitsV2(
            max_order_notional=float(cfg.max_order_notional),
            max_asset_exposure=float(cfg.max_asset_exposure),
            max_total_exposure=float(cfg.max_total_exposure),
            max_daily_loss=float(cfg.daily_loss_limit),
            max_drawdown_fraction=float(cfg.max_drawdown_fraction),
            min_pool_liquidity=float(cfg.min_pool_liquidity),
            max_slippage_bps=float(cfg.max_slippage_bps),
            max_market_data_age_ms=60_000,
            trading_paused=False,
        )
        rejection = validate_v2(request, limits)
        if rejection is not None:
            rejected.append(BacktestRejection(
                str(signal.signal_id), signal.action.value,
                candle.bucket_start_ms, rejection,
            ))
            return

        actual_notional = quantity * fill_price
        fee = actual_notional * cfg.taker_fee_bps / BPS
        gas = cfg.gas_cost_quote_per_side
        realized = ZERO
        if signal.action is SignalAction.BUY:
            total_cost = actual_notional + fee + gas
            if total_cost > portfolio.cash:
                rejected.append(BacktestRejection(
                    str(signal.signal_id), "buy", candle.bucket_start_ms,
                    "insufficient_cash_after_costs",
                ))
                return
            portfolio.cash -= total_cost
            portfolio.quantity += quantity
            portfolio.cost_basis += total_cost
        else:
            if quantity > portfolio.quantity:
                quantity = portfolio.quantity
                actual_notional = quantity * fill_price
                fee = actual_notional * cfg.taker_fee_bps / BPS
            proceeds = actual_notional - fee - gas
            if proceeds < ZERO:
                rejected.append(BacktestRejection(
                    str(signal.signal_id), "sell", candle.bucket_start_ms,
                    "execution_cost_exceeds_sale_proceeds",
                ))
                return
            allocated_basis = portfolio.cost_basis * quantity / portfolio.quantity
            realized = proceeds - allocated_basis
            portfolio.cash += proceeds
            portfolio.quantity -= quantity
            portfolio.cost_basis = max(ZERO, portfolio.cost_basis - allocated_basis)
            portfolio.realized_pnl += realized

        portfolio.total_fees += fee
        portfolio.total_gas += gas
        fills.append(BacktestFill(
            signal_id=str(signal.signal_id),
            action=signal.action.value,
            signal_at_ms=signal.created_at_ms,
            executed_at_ms=candle.bucket_start_ms,
            reference_price_quote=_money(reference_price),
            fill_price_quote=_money(fill_price),
            quantity=_money(quantity),
            notional_quote=_money(actual_notional),
            fee_quote=_money(fee),
            gas_quote=_money(gas),
            realized_pnl_quote=_money(realized),
        ))

    def _buy_and_hold_return(self, first: OhlcvCandle, last: OhlcvCandle) -> float:
        starting_cash = self.config.initial_cash_quote
        entry_price = _decimal(first.open_quote_per_base, "benchmark open") * (
            ONE + self.config.adverse_slippage_bps / BPS
        )
        fee_rate = self.config.taker_fee_bps / BPS
        available = max(ZERO, starting_cash - self.config.gas_cost_quote_per_side) / (
            ONE + fee_rate
        )
        quantity = available / entry_price
        exit_price = _decimal(last.close_quote_per_base, "benchmark close") * (
            ONE - self.config.adverse_slippage_bps / BPS
        )
        gross_exit = quantity * exit_price
        exit_fee = gross_exit * fee_rate
        final_value = max(
            ZERO,
            gross_exit - exit_fee - self.config.gas_cost_quote_per_side,
        )
        return _safe_fraction(final_value - starting_cash, starting_cash)
