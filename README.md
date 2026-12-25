# Crypto Trading Agent

Research-first, multi-stage crypto trading system. Initial target: **Base / spot DEX / paper trading only**. Live execution is out of scope until separate safety, validation, and approval gates are satisfied.

## Principles
- Prove strategy quality before spending money or risking capital.
- Start local-first and use free/public data sources where practical.
- Python for research, strategy orchestration, backtesting, APIs, and analytics.
- Rust for deterministic, performance-sensitive components such as risk validation.
- Keep the risk engine independent from strategy generation.
- Record market observations, features, signals, risk decisions, simulated orders, and outcomes.
- Never store private keys, seed phrases, API secrets, or wallet credentials in Git.

## MVP
- Base market-data ingestion through replaceable provider adapters.
- One explainable baseline momentum strategy.
- Historical backtesting with fees, gas assumptions, slippage, and conservative fill modelling.
- Live-data paper trading with virtual balances only.
- Independent Rust risk gate.
- Local API and basic operator dashboard contract.
- Automated tests, reproducible configuration, and structured logs.

No wallet connection, transaction signing, leverage, or live trading in the MVP.

## Repository layout
- apps/: API and dashboard applications
- core/: market data, strategies, portfolio models
- crates/risk-engine/: Rust risk validation core
- backtesting/ and paper_trading/: simulation engines
- docs/: requirements, architecture, roadmap
- config/: safe example configuration
- tests/: automated tests

## Getting started
The first milestone is documentation and a reproducible local developer environment. Runtime services and cloud resources are intentionally not provisioned yet.

- [Product requirements](docs/product/REQUIREMENTS.md)
- [Architecture](docs/architecture/OVERVIEW.md)
- [Roadmap and acceptance gates](docs/roadmap/ROADMAP.md)
- [Local configuration](config/.env.example)

Status: repository initialization — Phase 0 / Phase 1 foundation.
