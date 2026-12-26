# Architecture Overview

## 1. Architectural style
Start as a modular monolith with explicit module boundaries and event contracts. Split into independently deployed services only when measured scale, reliability, or security needs justify it. Use asynchronous I/O for network-bound Python components; do not introduce distributed infrastructure prematurely.

## 2. Component responsibilities

| Component | Initial implementation | Responsibility |
|---|---|---|
| Market data adapters | Python | Connect to public Base/RPC and DEX data sources; normalize and validate observations |
| Strategy/research | Python | Versioned feature generation, explicit baseline/research strategy registry, regime labels, experiments and backtest orchestration |
| Risk engine | Rust | Deterministic validation of order intents against hard limits; fail closed |
| Paper execution | Python initially | Simulate fills, fees, gas, slippage, balances and positions |
| API | Python | Local operator and read-only query API |
| Dashboard | Later web app | Observability and operator controls |
| Persistence | SQLite initially | Event history, market data, paper ledger and experiment metadata |
| Cache/stream bus | In-process initially | Avoid Redis until measured concurrency/availability requirements justify it |

## 3. Decision flow
1. Market adapter emits a timestamped, source-labelled observation.
2. Data-quality checks reject malformed or stale inputs.
3. Feature pipeline builds a versioned feature snapshot, including regime descriptors.
4. An explicitly selected, versioned strategy emits an order proposal or explicit no-trade decision.
5. Rust risk engine validates proposal and current portfolio state.
6. Rejected proposals are recorded with reason codes.
7. Approved proposals go only to paper execution in MVP.
8. Paper execution emits simulated order/fill/ledger events.
9. API and dashboard read persisted event/portfolio state.

Strategy code cannot call execution directly. The only route to execution passes through the risk gate. The optional Range Mean-Reversion prototype is Paper/backtest-only; Live accepts only Baseline Momentum.

## 4. Python ↔ Rust boundary
- Define small, versioned contracts for market snapshot, portfolio snapshot, order intent, risk limits, and risk decision.
- Keep Rust risk logic deterministic and side-effect-free.
- Use PyO3/maturin only if profiling shows an in-process Python binding is best; otherwise use a small local process boundary. Select after a benchmark spike.
- Avoid serializing large market-data frames through the language boundary; send compact decision inputs.
- Keep a pure-Python reference implementation for differential tests of Rust risk rules.

## 5. Persistence strategy
- MVP: SQLite for local, zero-cost reproducibility and append-only event records.
- Later: PostgreSQL/TimescaleDB only when concurrent writers, retention, query performance, or hosted operation justify it.
- Redis is not an MVP dependency. Add only for demonstrated shared-state, fan-out, or coordination needs.
- Store UTC timestamps, source timestamps, schema versions, configuration hashes, and code commit identifiers.

## 6. Execution and security boundary
MVP has no wallet, signer, transaction builder, or broadcast capability. Paper execution is separate and cannot access private credentials.

Future live mode must be a separate, disabled-by-default capability with isolated signer/wallet boundary, transaction simulation, allowlisted contracts/tokens, human-approved enablement, explicit limits, nonce/replay protection, idempotency, emergency stop, credential revocation, and secret-free audit logs.

## 7. Deployment topology
- Development and MVP tests: local-first, Docker optional.
- Vercel: dashboard hosting only when dashboard is introduced.
- Render: long-running worker/API only when reliable hosted operation is required and free-tier constraints are understood.
- No cloud service, database, paid RPC, or paid API is provisioned by default.
- Never deploy the trading loop as a short-lived serverless function.

## 8. Observability
Every session carries a run identifier; every proposal carries a decision identifier; related events carry correlation IDs. Track feed freshness, ingestion gaps, signal counts, risk rejection reasons, simulated fills, cost estimates, PnL, drawdown, exceptions, and restart/reconciliation outcomes.

## 9. Key architecture decisions
- Modular monolith before microservices.
- Python for research/orchestration; Rust for deterministic risk validation.
- SQLite before managed database.
- Public/free data sources before paid providers.
- Paper-only execution until separately approved.
- No LLM in the order authorization path.
