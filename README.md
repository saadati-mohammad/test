# Crypto Trading Agent

Research-first, multi-stage crypto trading system. Initial target: **Base / spot DEX / paper trading only**. Live execution is out of scope until separate safety, validation, and approval gates are satisfied.

## Project control center — start here

The GitHub repository is the durable source of truth for scope, progress, decisions, test evidence, and the next task. Chat history is not the project record.

- [Current project status](docs/PROJECT_STATUS.md)
- [Delivery roadmap](docs/roadmap/ROADMAP.md)
- [Progress log](docs/PROGRESS_LOG.md)
- [AI / new-chat handoff](docs/AI_HANDOFF.md)
- [AI and contributor rules](AGENTS.md)
- [Product requirements](docs/product/REQUIREMENTS.md)
- [Architecture](docs/architecture/OVERVIEW.md)
- [Architecture decisions](docs/DECISIONS.md)
- [Domain contracts](docs/CONTRACTS.md)
- [Developer setup and quality gates](docs/DEVELOPMENT.md)

## Principles

- Prove strategy quality before spending money or risking capital.
- Start local-first and use free/public data sources where practical.
- Python for research, strategy orchestration, backtesting, APIs, and analytics.
- Rust for deterministic, performance-sensitive components such as risk validation.
- Keep the risk engine independent from strategy generation.
- Record market observations, features, signals, risk decisions, simulated orders, and outcomes.
- Never store private keys, seed phrases, API secrets, or wallet credentials in Git.
- No paid resource, wallet connection, or live trading without explicit owner approval.

## MVP

- Base market-data ingestion through replaceable provider adapters.
- One explainable baseline momentum strategy.
- Historical backtesting with fees, gas assumptions, slippage, and conservative fill modelling.
- Live-data paper trading with virtual balances only.
- Independent Rust risk gate.
- Local API and operator dashboard.
- Automated Python, Rust, and Playwright checks.

No wallet connection, transaction signing, leverage, or live trading in the MVP.

## Repository layout

- `apps/api/` — FastAPI operator API boundary
- `apps/worker/` — long-running ingestion and paper orchestration boundary
- `apps/dashboard/` — browser operator UI boundary (Playwright E2E is planned here)
- `core/` — Python domain logic, risk reference, and versioned contracts
- `crates/risk-engine/` — Rust risk validation core
- `contracts/v1/` — shared cross-language JSON fixtures
- `backtesting/` — historical simulation package
- `paper_trading/` — virtual portfolio and order ledger package
- `tests/` — unit, integration, and browser-toolchain tests
- `docs/` — product, architecture, development, roadmap, status, and handoff
- `.github/workflows/` — automated quality gates

## Verification

Use Python 3.11+, stable Rust, and Git. Follow [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for a clean setup and run `make check`. Playwright's Chromium browser is installed with `make install-browsers`; CI installs it automatically.

The project is intentionally local-first. Cloud services and production deployment are deferred until the relevant phase is reached and free-tier constraints are understood.
