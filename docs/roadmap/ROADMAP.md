# Delivery Roadmap

Each phase has an explicit exit gate. Passing a phase does not automatically authorize live trading or paid infrastructure.

## Phase 0 — Product and technical baseline
Deliverables: requirements and MVP scope; architecture and security boundaries; decision log and risk assumptions; free-first cost policy.

Exit gate: owner confirms initial token/pool universe, reporting currency, paper risk limits, and local-vs-hosted MVP preference.

## Phase 1 — Repository and developer foundation
Deliverables: Python project metadata and test/lint configuration; Rust workspace and risk-engine crate skeleton; secret-free configuration example; CI workflow for Python and Rust checks; local development instructions and security ignore rules.

Exit gate: clean checkout; Python tests/lint and Rust tests/checks pass in CI; no cloud resources or paid services required.

## Phase 2 — Market data foundation
Deliverables: provider-neutral Base market-data interfaces; one public/free data adapter; normalization, freshness checks, retry/backoff, rate-limit handling; recorded sample fixtures and data-quality tests.

Exit gate: replayable, timestamp-consistent sample stream; stale or malformed data is rejected.

## Phase 3 — Backtesting
Deliverables: baseline momentum strategy; chronological replay engine; conservative fee, gas, spread, slippage and fill models; out-of-sample/walk-forward evaluation and reports.

Exit gate: deterministic tests prove no look-ahead leakage; report includes net metrics and cost assumptions.

## Phase 4 — MVP paper trading
Deliverables: paper portfolio ledger and virtual balances; risk-gated order intents; live-data paper loop, pause/stop controls and event audit; local API and minimal dashboard.

Exit gate: all MVP acceptance criteria in REQUIREMENTS.md pass; paper mode only.

## Phase 5 — Paper evaluation and hardening
Deliverables: minimum 30-day paper observation (extend if sample is insufficient); reliability/restart/reconciliation tests; strategy-vs-benchmark report and incident analysis; parameter freeze before holdout evaluation.

Exit gate: predeclared sample size and risk thresholds met; no unresolved critical safety defects. Negative results mean revise or stop, not force a launch.

## Phase 6 — Strategy and intelligence expansion
Deliverables: additional independently tested strategies; regime classification and ML experiments; experiment tracking, drift checks and strategy allocation controls.

Exit gate: each strategy passes independent out-of-sample and paper gates; risk engine remains authoritative.

## Phase 7 — Venue and chain expansion
Deliverables: additional DEX adapters on Base; additional chain adapters only after chain-specific risk and data validation; portfolio accounting across venues/chains.

Exit gate: per-chain failure modes, fees, finality, RPC reliability and token risks are modelled and tested.

## Phase 8 — Optional tiny live pilot
Deliverables: separate signer boundary and isolated wallet; transaction simulation, allowlists, strict limits and emergency stop; human approval and explicit activation checklist; reconciliation against on-chain receipts.

Exit gate: explicit owner approval; independent security review; all operational and financial risk gates pass. This phase is optional and is not enabled by passing paper tests alone.

## Phase 9 — Production readiness and operations
Deliverables: monitoring, alerting, backups, restore drills and incident playbooks; dependency and security scanning; capacity and cost monitoring; deployment rollback and safe-mode procedures; periodic strategy review and audit.

Exit gate: operational readiness review and documented owner sign-off.

## Free-first policy
- Local development is the default.
- Prefer public/free RPC and data endpoints for early experiments.
- Use SQLite and in-process messaging before managed Postgres/Redis.
- Use Render/Vercel only when their actual need and free-tier constraints are validated.
- No paid subscription, resource upgrade, or live capital use without explicit owner approval.
