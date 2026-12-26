# Feature pipeline and baseline momentum strategy

## Data boundary

Feature computation accepts a chronological sequence of immutable Base OHLCV candles. It validates one pool/interval, duplicate IDs and chronological order, filters to fully closed candles using `as_of_ms`, and rejects insufficient history or stale latest closes. The latest candle is the feature snapshot's source observation. The calculation is deterministic for the same candle versions, configuration, and as-of time.

## Version 1 features

- One-candle return and configurable lookback momentum.
- Fast and slow simple moving averages and their relative spread.
- Average true range as a fraction of close.
- Realized volatility of recent close-to-close returns.
- Current candle quote-volume ratio against the preceding volume window.

Indicator calculations use finite floats after parsing Decimal strings; raw candle prices and quantities remain Decimal strings at all data boundaries. Indicators are statistical features, not execution prices. Incomplete candles are excluded to avoid look-ahead.

## Baseline strategy

The baseline is long/flat only. It emits a versioned `Signal` with deterministic ID, canonical parameter hash, confidence and a textual rationale. A BUY requires an aligned close/fast-SMA/slow-SMA trend, positive lookback momentum above threshold, volume confirmation, and ATR/realized-volatility filters. A SELL is emitted only when the caller says a position exists and the exit condition triggers. Otherwise it emits HOLD with explicit no-trade reasons.

The strategy does not know about wallets, DEX execution, risk-engine approval, order sizing or order submission. It cannot create an order. Its parameters are provisional research defaults and must be fixed before final holdout evaluation.
