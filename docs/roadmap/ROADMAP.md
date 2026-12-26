# Delivery Roadmap

This is the canonical implementation sequence. Phase completion is tracked separately in PROJECT_STATUS.md. Do not mark a phase complete until its exit gate is backed by repository artifacts and verifiable test evidence.

## Phase 0 — Product and technical baseline
**Deliverables:** Confirm MVP scope, constraints, initial market universe, reporting currency and benchmark, paper risk assumptions, architecture boundaries, and free-first policy. Keep unresolved owner decisions explicit.
**Exit gate:** Requirements and architecture are versioned; required owner decisions for the next implementation steps are recorded.

## Phase 1 — Monorepo foundation
**Deliverables:** Organize the repository for Python core, Rust risk engine, API, worker, dashboard, tests, documentation, and deployment configuration. Define ownership and dependency boundaries.
**Exit gate:** Repository layout is complete, documented, and a clean checkout can identify each application's build and test boundaries.

## Phase 2 — Developer environment and CI
**Deliverables:** Reproducible local setup, dependency management, formatting, linting, type checks, Python and Rust tests, and CI on pull requests and main.
**Exit gate:** Clean checkout succeeds locally and all required CI jobs pass. No cloud services or paid resources are required.

## Phase 3 — Shared domain models and contracts
**Deliverables:** Versioned contracts for market observations, feature snapshots, signals, portfolio state, order intents, risk limits, risk decisions, and execution events. Add Python/Rust contract and differential tests.
**Exit gate:** Contracts are documented, validated, versioned, and tested across the language boundary.

## Phase 4 — Base market-data ingestion
**Deliverables:** Provider-neutral interfaces and at least one suitable public/free Base data adapter; ingest timestamps, token/pool identity, price, volume, liquidity, and source metadata; implement retry, backoff, and rate-limit handling.
**Exit gate:** A repeatable sample stream is captured and replayable; malformed, stale, and out-of-order observations are rejected.

## Phase 5 — Data quality and persistence
**Deliverables:** Normalization, freshness and gap checks, duplicate handling, raw and normalized storage, schema versions, source timestamps, and deterministic replay. Start with SQLite unless measurements justify another store.
**Exit gate:** Data can be replayed consistently and data-quality failures are observable and fail safe.

## Phase 6 — Feature pipeline and baseline strategy
**Deliverables:** Versioned indicators/features and one explainable momentum strategy. Record parameters, signal rationale, and explicit no-trade outcomes. Strategy code must not submit orders.
**Exit gate:** Deterministic unit tests and historical fixtures verify signals, filters, and no-trade behavior.

## Phase 7 — Independent Rust risk engine
**Deliverables:** Deterministic, side-effect-free Rust validation for order size, per-asset and total exposure, daily loss, drawdown, liquidity, slippage, stale data, invalid configuration, and trading pause.
**Exit gate:** Risk tests cover normal and adversarial inputs; failures are fail-closed; Python reference and Rust results agree for shared cases.

## Phase 8 — Historical backtesting
**Deliverables:** Chronological replay, conservative fills, fees, gas, spread, slippage, liquidity limits, partial/rejected fills where modelled, out-of-sample and walk-forward evaluation, and benchmark comparison.
**Exit gate:** Automated tests demonstrate no look-ahead leakage; reports include net results, drawdown, trade count, exposure, and cost assumptions.

## Phase 9 — Paper portfolio and order ledger
**Deliverables:** Virtual balances, order intents, simulated order states/fills, positions, fees, gas assumptions, PnL, and an auditable event ledger. No wallet or transaction signer.
**Exit gate:** Ledger invariants, idempotency, and reconciliation tests pass.

## Phase 10 — Live-data paper-trading loop
**Deliverables:** Data → features → strategy → Rust risk gate → paper execution pipeline; pause/resume and emergency stop; safe handling of stale feeds, process restarts, and duplicated events.
**Exit gate:** A sustained local paper session runs on virtual balances only, with traceable decisions and safe recovery.

## Phase 11 — Backend API
**Deliverables:** Local API for health, data freshness, configuration summary, strategies, signals, paper orders, positions, PnL, risk events, and operator controls with appropriate access protection.
**Exit gate:** API contracts, authorization boundaries, and integration tests pass.

## Phase 12 — Operator dashboard
**Deliverables:** Dashboard for system health, market data, signal rationale, paper activity, performance, drawdown, risk events, event history, and pause/stop controls.
**Exit gate:** Dashboard uses the API rather than private execution paths; displayed values show mode, timestamps, and estimation status.

## Phase 13 — Independent Vercel / Render deployment
**Deliverables:** Deploy dashboard to Vercel and API/long-running worker to appropriate Render services, each with explicit root directory, build/start commands, health checks, and environment configuration. Use the same monorepo without overlapping service responsibilities.
**Exit gate:** Staging deployment passes integration and recovery checks. Free-tier sleep/worker constraints are documented; no paid upgrade without owner approval.

## Phase 14 — Reliability, security, and observability
**Deliverables:** Structured logs, metrics, alerts, backups, restore drills, dependency/security scanning, secret handling, idempotency, retry policies, incident playbooks, safe mode, and rollback.
**Exit gate:** Critical failure scenarios are exercised and documented; no unresolved critical security or safety defect remains.

## Phase 15 — Paper evaluation
**Deliverables:** At least 30 days of paper observation, extended if the trade sample or market-regime coverage is insufficient; compare net performance with benchmark and no-trade baseline; assess drawdown, tail loss, cost realism, and operational incidents.
**Exit gate:** Predeclared sample and risk thresholds are met and the owner receives an evidence-based go/revise/stop report. Positive paper results are not a profit guarantee.

## Phase 16 — Strategy and ML expansion
**Deliverables:** Additional independently testable strategies, regime classification, ML experiments, experiment tracking, drift monitoring, and controlled strategy allocation.
**Exit gate:** Each strategy passes independent out-of-sample and paper gates. Risk controls remain authoritative; models cannot bypass them.

## Phase 17 — DEX and multi-chain expansion
**Deliverables:** Additional DEX adapters on Base, then carefully selected additional chains; chain-specific data, fee, finality, liquidity, token-risk, and RPC handling.
**Exit gate:** Each venue/chain passes its own data, failure-mode, cost, and risk validation before activation.

## Phase 18 — Optional tiny live pilot
**Deliverables:** Isolated wallet and signer boundary, allowlists, transaction simulation, strict trade and daily limits, human approval, emergency revocation, and on-chain reconciliation.
**Exit gate:** Separate explicit owner approval, independent security review, and all operational/financial gates. This phase is optional; passing paper evaluation does not authorize live trading.

## Phase 19 — Production operations
**Deliverables:** Documented 24/7 operating model, monitoring and alerting, backups and restore drills, incident response, rollback, access review, cost controls, periodic strategy audits, and safe shutdown/restart.
**Exit gate:** Operational readiness review and documented owner sign-off.

## Global non-negotiable gates

- Local-first and free-first by default.
- No paid subscription, resource upgrade, paid API/RPC, or hosted resource that incurs charges without explicit owner approval.
- No wallet, signer, transaction builder, or live execution in the MVP.
- No leverage in the initial scope.
- Every proposed order must pass the independent risk gate.
- A risk-engine error, missing input, stale market data, or invalid configuration means no trade.
- Never claim profitability or guaranteed returns.


---

## Release candidate status — 2026-12-26

Detailed current status and evidence are maintained in [PROJECT_STATUS.md](../PROJECT_STATUS.md). The current implementation includes the Base data pipeline, Momentum strategy, Rust Risk Engine V2, backtesting, append-only Paper ledger, operator API/UI, guarded Uniswap V3 execution adapter and Render deployment artifacts. Do not mark the remaining evaluation/operations gates DONE until the exact CI, deployment and runtime evidence exists.


---

## Release validation — 2026-12-26

PR #11 has been merged to `main` after a full successful CI run. The verified main commit is `cb42788912f6d3dc69bf323b5623b53bc211c183`; run [51907254636](https://github.com/saadati-mohammad/test/actions/runs/51907254636) passed Python/Ruff/test-source line-length/Mypy/Pytest+Playwright, Rust and Docker. The Python suite reported 106 passed and one non-failing dependency deprecation warning. The dashboard was checked at 11 viewport widths.

Phase 13 remains open until the Render Blueprint is approved, deployed and live integration/recovery gates pass. Phase 15 requires at least 30 days of hosted Paper observations. Phase 16 and 17 remain deferred behind Paper evidence. Phase 18 remains optional and blocked without separate owner approval. Phase 19 is not ready on the Render Free tier.

---

## Implementation review branch update — 2026-12-26

- Phase 8 now has manual paginated OHLCV backfill and a fixed-parameter expanding-window OOS Walk-forward report. Phase 8 remains PARTIAL until historical per-candle liquidity/depth, independent final holdout, full conservative execution/cost modelling and leakage review are evidenced.
- Phase 13 now has Vercel project files, a same-origin API proxy, separate Render API/Worker services and a shared Postgres/encryption-key topology. The Render Worker plan is billable; no resources have been provisioned. Phase 13 remains open until owner plan approval, staging deployment, health/freshness checks and restart/recovery evidence pass.
- Phase 14 now has code-level Paper ledger export/restore and Live transaction reconciliation tests. Full database-native backup, encryption-key recovery, dependency/security scans, alert delivery, incident exercises and hosted restore drills are still open.
- Phases 15, 18 and 19 remain NOT STARTED/BLOCKED/NOT READY respectively. No implementation branch may mark them complete without the specified runtime, owner and independent-review evidence.


### Phase 16 implementation note — 2026-12-26
A small research foundation is now present in the review branch: a versioned strategy registry, a deterministic heuristic regime classifier and a fixed-parameter Range Mean-Reversion prototype that can be compared in Paper/backtests. It is not an ML implementation and does not complete Phase 16. The remaining exits still require independent OOS tests, strategy-specific Paper evaluation, experiment tracking, drift monitoring and a controlled allocation policy. The research strategy is explicitly blocked from Live.
