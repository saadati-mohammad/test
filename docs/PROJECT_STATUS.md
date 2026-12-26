# Project Status

Last updated: 2026-12-26

## Current release candidate

Branch: `production-ready`  
Target merge branch: `main`  
Deployment target: Render (Docker Web + PostgreSQL)  
Default trading mode: Paper  
Live server feature flag: `LIVE_TRADING_FEATURE_ENABLED=false`

The implementation is a substantial release candidate, not yet a production-certified trading service. The branch must pass its complete Python, Playwright, Rust and Docker CI workflow before merge and deployment. The exact CI evidence and deployment status must be updated after each verified run.

## Implemented code areas

| Area | State | Notes |
|---|---|---|
| Requirements and architecture | IMPLEMENTED | Original requirements and modular architecture docs remain in the repository. |
| Monorepo and CI | IN_PROGRESS | Python, Rust and Docker jobs are defined; merge gate must be green. |
| Versioned contracts | IMPLEMENTED | Shared V1/V2 models and fixtures. |
| Base market data | IMPLEMENTED | Read-only Base V3 block snapshot and GeckoTerminal historical OHLCV adapters. |
| Data quality and persistence | IMPLEMENTED | Raw payload hashes, candle validation, closed-candle reads, PostgreSQL runtime store. |
| Feature pipeline and strategy | IMPLEMENTED | Deterministic OHLCV features and explainable long/flat Momentum. |
| Rust Risk Engine | IMPLEMENTED | Independent CLI, V2 policy and fail-closed Python process client. |
| Historical backtesting | IMPLEMENTED | Next-open fills with explicit fees, slippage, gas and risk assumptions; walk-forward evaluation is not complete. |
| Paper portfolio | IMPLEMENTED | Append-only hash-chained ledger with Risk V2 references. |
| Paper worker | IN_PROGRESS | Restart-aware ingestion and paper decisions are implemented; continuous runtime and recovery tests remain release gates. |
| Operator API | IMPLEMENTED | Auth, CSRF, dynamic settings, encrypted secrets, event audit and control endpoints. |
| Responsive dashboard | IMPLEMENTED | RTL Persian design, dynamic forms, responsive breakpoints and Playwright E2E added. Browser CI must pass before sign-off. |
| Hosting and deployment | IN_PROGRESS | Dockerfile and Render Blueprint added; deployment must be executed and health-checked. |
| Reliability, security, observability | IN_PROGRESS | Security defaults and event trail exist; external review, load, failure-injection and recovery tests remain. |
| 30-day Paper evaluation | NOT STARTED | Begins only after successful deployment and data-quality validation. |
| Advanced ML/strategy expansion | NOT STARTED | Keep baseline interpretable until the holdout evaluation is complete. |
| Multi-chain expansion | NOT STARTED | MVP remains Base/USDC only. |
| Live pilot | BLOCKED | No real funds are approved. Server flag remains false. Live adapter is not a substitute for a chain-specific audit and operational runbook. |
| Production 24/7 operations | NOT STARTED | Free-tier uptime is best-effort, not an SLA; monitoring and database lifecycle must be considered. |

## Mandatory release gates

1. CI green on the exact commit proposed for merge (Ruff, Mypy, full Pytest + Chromium E2E, Rust fmt/clippy/tests/build, Docker build).
2. E2E confirms no horizontal overflow on 320, 360, 390, 430, 600, 768, 820, 1024, 1280, 1440 and 1920 CSS-pixel viewports.
3. Render deployment healthy on `/healthz`; `/readyz` green; Rust binary executable; PostgreSQL persistence verified after web restart.
4. First-run admin, encrypted RPC setting, CSRF rejection, worker heartbeat, Paper account creation, deduplication and crash recovery confirmed.
5. No real-money transactions during the initial Paper evaluation.

Do not mark a phase DONE without an immutable commit SHA and passing test/deployment evidence. Never turn on Live or purchase an upgrade without separate explicit owner approval.
