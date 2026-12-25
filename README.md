# Crypto Trading Agent

Research-first, multi-stage crypto trading system. Initial target: **Base / spot DEX / paper trading only**. Live execution is out of scope until separate safety, validation, and approval gates are satisfied.

## Project control center — start here

The GitHub repository is the durable source of truth for scope, progress, decisions, test evidence, and the next task. Chat history is not the project record.

- [Current project status](docs/PROJECT_STATUS.md) — current phase, blockers, verified checks, and next action.
- [Delivery roadmap](docs/roadmap/ROADMAP.md) — ordered implementation phases and exit gates.
- [Progress log](docs/PROGRESS_LOG.md) — append-only history of work and evidence.
- [AI / new-chat handoff](docs/AI_HANDOFF.md) — how a new ChatGPT conversation reloads context.
- [AI and contributor rules](AGENTS.md) — mandatory working rules.
- [Product requirements](docs/product/REQUIREMENTS.md)
- [Architecture](docs/architecture/OVERVIEW.md)
- [Architecture decisions](docs/DECISIONS.md)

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
- Local API and basic operator dashboard.
- Automated tests, reproducible configuration, and structured logs.

No wallet connection, transaction signing, leverage, or live trading in the MVP.

## Repository layout

- apps/ — planned API, worker, and dashboard applications
- core/ — Python market data, strategies, portfolio and shared domain logic
- crates/risk-engine/ — Rust risk validation core
- backtesting/ and paper_trading/ — planned simulation modules
- docs/ — requirements, architecture, roadmap, status, decisions and handoff
- config/ — safe example configuration
- tests/ — automated tests
- .github/workflows/ — CI checks

## Working agreement

Every implementation session must begin by reading the current project status and the latest GitHub Actions results. Every session must end by updating the status and appending a progress-log entry. A phase is complete only when its documented exit gate is supported by committed code and passing test evidence.

The project is intentionally local-first. Cloud services and production deployment are deferred until their phase is reached and their cost/free-tier constraints are verified.
