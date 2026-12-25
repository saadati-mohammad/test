# Product Requirements — Crypto Trading Agent

Version: 0.1.0  
Status: baseline proposal; unresolved assumptions are listed in section 10.

## 1. Product objective
Build an auditable crypto research and trading system that discovers and evaluates opportunities, applies explicit risk limits, simulates execution, and eventually may execute approved trades. The primary objective is positive **net** performance after costs and risk, measured over meaningful out-of-sample observations—not a high win rate or attractive backtest. The system must be allowed to abstain from trading. Profit is not guaranteed.

## 2. Initial constraints
- Initial chain: Base.
- Initial venue model: spot DEX pools only.
- Initial mode: historical backtesting and paper trading.
- Leverage, lending, shorting, bridges, copy trading, and live execution: out of MVP scope.
- Initial deployment: local-first, with free/public services only where suitable.
- No paid infrastructure without explicit owner approval.
- No private keys, seed phrases, wallet files, or production secrets in the repository.
- No KYC circumvention features; use permissionless/self-custody infrastructure where lawful and appropriate.

## 3. Users and workflows
### Operator
- Starts/stops research and paper-trading sessions.
- Selects an approved strategy and configuration.
- Views data health, signals, simulated orders, positions, PnL, drawdown, and risk events.
- Pauses the system and inspects an auditable event history.

### Developer/researcher
- Adds data providers and strategies through documented interfaces.
- Runs repeatable backtests and out-of-sample evaluations.
- Compares experiment versions and configuration hashes.
- Diagnoses data gaps, rejected trades, simulated fills, and service faults.

## 4. MVP scope

### 4.1 Market data
- Ingest Base spot-pool observations through a provider-neutral adapter.
- Normalize timestamps, token/pool identifiers, prices, volume, liquidity, and source metadata.
- Detect stale, missing, malformed, and out-of-order observations.
- Preserve source and ingestion timestamps.
- Use public/free endpoints initially; enforce rate limits and graceful degradation.

### 4.2 Strategy
- Implement one transparent baseline momentum strategy.
- Strategy emits a proposed action and rationale; it cannot submit orders.
- Version all parameters and record them with each signal.
- Include a no-trade outcome and minimum liquidity/data-quality filters.

### 4.3 Backtesting
- Replay historical data chronologically without look-ahead leakage.
- Model fees, gas assumptions, spread, slippage, latency/fill uncertainty, and rejected/partial fills conservatively where data permits.
- Report net return, benchmark return, max drawdown, volatility, trade count, turnover, profit factor, exposure, and cost breakdown.
- Support train/validation/test or walk-forward partitions; never tune on the final holdout set.
- Clearly label missing or estimated cost inputs.

### 4.4 Paper trading
- Consume live market data but use virtual balances only.
- Use the same signal → risk → order-intent → execution-interface flow intended for later modes.
- Simulated fills account for spread, fees, gas assumptions, slippage, and liquidity constraints.
- Record every decision, simulated order, fill, position update, and PnL event.
- Provide pause/resume and emergency stop controls.

### 4.5 Independent risk gate
- Rust component validates every proposed order before paper execution.
- Enforce configured maximum order notional, per-asset exposure, total exposure, daily loss, drawdown, minimum liquidity, maximum slippage, stale-data rejection, and trading pause.
- Fail closed: missing inputs, invalid configuration, stale prices, or risk-engine failure means reject/no trade.
- Risk limits are configuration-driven, validated, and included in the audit record.
- Strategy code cannot override risk decisions.

### 4.6 API and operator view
- Local API exposes health, non-secret configuration summary, strategy state, data freshness, signals, paper orders, positions, PnL, and risk events.
- Dashboard is read-only for financial actions in MVP, except pause/resume/stop controls protected by operator access.
- Show timestamps, data source, mode (BACKTEST/PAPER), and whether values are estimated.

### 4.7 Reliability and audit
- Structured logs with correlation/session identifiers.
- Persist raw/normalized data where feasible, features, signals, risk decisions, simulated orders/fills, and state transitions.
- Idempotent event handling and duplicate-order prevention in paper mode.
- Graceful restart and deterministic replay from persisted events.
- Automated unit, integration, and regression tests.

## 5. Explicit MVP exclusions
- Mainnet transaction signing or broadcasting.
- Wallet import, seed phrase entry, or private-key management.
- Live trading or automatic movement of funds.
- Leverage, derivatives, shorting, lending, bridges, copy trading, and multi-chain routing.
- Claims of guaranteed or target daily returns.
- Autonomous LLM decisions in the latency-sensitive order path.
- Paid APIs, paid RPC, or paid cloud resources without owner approval.
- Fully automated strategy self-modification or deployment.

## 6. Non-functional requirements
- Safety: fail-closed risk gate; no live execution path in MVP.
- Auditability: every proposal and disposition has a traceable record.
- Reproducibility: backtest inputs, code version, parameters, and cost assumptions are recorded.
- Performance: measure end-to-end data-to-decision latency; establish thresholds from observed conditions rather than inventing guarantees.
- Availability: paper mode detects stale feeds and pauses safely; 24/7 cloud uptime is not an MVP promise.
- Security: least privilege, secret-free repository, dependency pinning, input validation, and no arbitrary remote command execution.
- Portability: local Docker-based development; provider adapters avoid hard dependencies on one RPC vendor.

## 7. MVP acceptance criteria
1. A clean checkout can install and run the documented local test suite.
2. Unit and integration tests pass in CI.
3. Historical replay is chronological and automated tests demonstrate no future-data leakage.
4. Backtest reports net results with explicit fee/gas/slippage assumptions and cost breakdown.
5. Paper mode runs against live feed(s) using virtual balances only.
6. Stale/missing data and risk-engine failure cause a safe no-trade state.
7. Duplicate events do not create duplicate simulated orders.
8. Operator can pause/stop paper trading and see the resulting audit event.
9. Restart/replay tests reconcile paper balances, positions, and event history.
10. No private key, seed phrase, or live transaction signer exists in the MVP repository/runtime.

## 8. Evaluation gates after MVP
- Run a minimum 30-day paper evaluation, unless the owner approves a longer period because the trade sample is insufficient.
- Require a predeclared minimum trade/sample count and market-regime coverage before interpreting results.
- Evaluate net performance, max drawdown, tail losses, exposure, turnover, execution realism, data quality, and operational incidents.
- Compare with a suitable passive benchmark and a no-trade baseline.
- Positive paper results are a prerequisite for a separately approved, tiny live pilot—not proof of future profitability.

## 9. Later-phase requirements
- More strategies (e.g. mean reversion) only after independent validation.
- Model-based regime classification and ML signals with experiment tracking and drift monitoring.
- Additional Base DEX adapters and then additional chains, each behind separate capability/risk configuration.
- Optional live pilot with isolated wallet, explicit human approval, strict per-trade/daily caps, transaction simulation, allowlists, and emergency revocation.
- Production operations: backups, alerting, incident playbooks, dependency/security scanning, recovery drills, and cost monitoring.

## 10. Assumptions requiring owner confirmation
- Initial token/pool universe and minimum liquidity.
- Reporting currency and benchmark.
- Maximum tolerated paper drawdown and daily loss.
- Evaluation trade-count threshold.
- Whether first paper run is local-only or hosted on an available free tier.
- Whether any future live pilot is desired; it remains disabled unless explicitly approved.

## 11. Decision principle
When speed, complexity, cost, and safety conflict, prefer the simplest design that preserves auditability and the independent risk boundary. Do not add a dependency or paid service without a measurable need and owner approval.
