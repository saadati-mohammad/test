# Feature pipeline and strategy registry

## Data boundary

Feature computation accepts a chronological sequence of immutable Base OHLCV candles. It validates one pool/interval, duplicate IDs and chronological order, filters to fully closed candles using `as_of_ms`, and rejects insufficient history or stale latest closes. The latest candle is the feature snapshot's source observation. The calculation is deterministic for the same candle versions, configuration and as-of time.

All signals use closed candles only. A strategy receives a `FeatureSnapshot` and matching latest candle, and returns a versioned `Signal`. Strategy code does not know about wallets, DEX execution, risk-engine approval, order sizing or order submission.

## Feature schema 1.1.0

- One-candle return and configurable lookback momentum.
- Fast and slow simple moving averages and their relative spread.
- Average true range as a fraction of close.
- Realized volatility of recent close-to-close returns.
- Current candle quote-volume ratio against the preceding volume window.
- RSI computed with a simple rolling arithmetic mean of gains and losses over the configured momentum window. This is intentionally a simple-window RSI variant, not Wilder's recursive RSI.
- Close z-score relative to the configured slow-SMA window, using the arithmetic mean and population standard deviation of that same closed-candle window. A zero-variance window returns z-score zero.

Indicator calculations use finite floats after parsing Decimal strings; raw candle prices and quantities remain Decimal strings at all data boundaries. Indicators are statistical features, not execution prices. Incomplete candles are excluded to avoid look-ahead.

## Market regime classifier

`core/features/regime.py` assigns one descriptive label:

- `high-volatility`: realized volatility is at least 4% or ATR/close is at least 5%.
- `trending-up`: volatility is below those thresholds, SMA spread is at least +0.3%, and lookback momentum is positive.
- `trending-down`: volatility is below those thresholds, SMA spread is at most -0.3%, and lookback momentum is negative.
- `range`: all other valid feature combinations.

The classifier is deterministic and descriptive. It does not relax the Rust risk gate or assert that a market is statistically mean-reverting.

## Baseline Momentum — `baseline-momentum@1.0.0`

Baseline is the default and the only strategy accepted by the Live execution boundary. It is long/flat only. BUY requires aligned close/fast-SMA/slow-SMA trend, positive lookback momentum above threshold, volume confirmation, and ATR/realized-volatility filters. SELL is emitted only when the caller says a position exists and the exit condition triggers. Otherwise it emits HOLD with explicit no-trade reasons.

The baseline emits a deterministic signal ID, canonical parameter hash, confidence and textual rationale. Parameters are provisional research defaults and must be fixed before final holdout evaluation.

## Range Mean-Reversion — `range-mean-reversion@0.1.0-research`

This is an experimental, long/flat strategy available only for historical Backtest/Walk-forward research. It is not enabled in the Paper worker:

- Entry requires the regime classifier to say `range`, close z-score at or below -1.5, RSI at or below 35, quote-volume ratio at least 0.6, ATR/close at most 3%, and realized volatility at most 2.5%.
- Exit is emitted only for an existing position when z-score reaches at least +0.25, RSI reaches at least 55, or regime becomes trending-down/high-volatility.
- Otherwise it emits HOLD with the regime and relevant feature values in its rationale.

Its parameters are currently fixed and versioned in code; they are not yet a user-tuned optimization surface. The strategy is selectable only in historical Backtest/Walk-forward requests. RuntimeSettings rejects it in both Paper and Live modes, and the Paper worker explicitly permits Baseline Momentum only. The Live service independently permits Baseline Momentum only. This keeps the Phase 15 Paper evaluation focused on the baseline before experimental strategies can enter Paper.

## Backtest and Paper integration

The same explicit registry is available to the Paper worker and historical BacktestEngine, but the Paper worker is pinned to Baseline Momentum by runtime validation and a worker-side fail-closed check. Historical Backtest/Walk-forward can dispatch the fixed research strategy through a backtest-scoped settings copy. Reports record strategy ID, version, canonical parameter hash and configuration. Walk-forward applies the selected fixed strategy independently to each expanding-window test fold; no parameter optimizer or hidden training step is implied.

## Limitations and evaluation requirements

- These strategies are prototypes, not a trading edge or profitability claim. No result should be treated as evidence without adequate out-of-sample observations, realistic costs, stress tests, and at least the separately required hosted Paper evaluation.
- The Range Mean-Reversion thresholds are provisional. They have not been optimized on a train set and have not passed a final holdout or 30-day Paper evaluation.
- Market-regime thresholds are hand-written heuristics, not fitted labels or a probabilistic regime model.
- Base active quote liquidity is a virtual reserve estimate derived from V3 active liquidity and current price, capped by the quote-token balance. It is a screening estimate, not guaranteed executable depth or a Quoter result.
- Historical OHLCV does not include historical V3 active liquidity, quote depth, route price impact, MEV, transaction ordering, L2 inclusion delay, or failed transactions. Backtests fail closed on missing historical liquidity unless the operator supplies a clearly disclosed constant-liquidity what-if assumption.
- The current Backtest/Walk-forward pipeline does not prove live fills, profitability, or robustness across all regimes.
