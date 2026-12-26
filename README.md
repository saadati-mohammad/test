# ATLAS — Base Spot Crypto Trading Agent

An operator-controlled research and trading system for Base spot markets. The application is designed for **Paper Trading first**. A separately gated Uniswap V3 Live adapter exists behind an independent server kill switch, explicit 15-minute owner arm lease, on-chain identity checks, gas ceilings, persistent per-wallet locking and read-only transaction reconciliation. Live remains disabled by default and is not production-validated.

## What is implemented

- Persian RTL responsive operator dashboard for mobile, tablet and desktop.
- Dynamic Base/USDC pool, risk, paper-cost and Momentum strategy settings stored in PostgreSQL.
- Encrypted RPC and wallet-secret vault; the encryption key is supplied through environment configuration and is never committed.
- Base block-pinned read-only pool snapshots and historical GeckoTerminal OHLCV ingestion.
- Closed-candle feature pipeline and explainable Baseline Momentum for Paper; separately versioned Range Mean-Reversion is available only in historical Backtest/Walk-forward research.
- Independent Rust Risk Engine V2 with daily-loss, drawdown, exposure, liquidity, slippage, freshness and manual-pause rules.
- Standalone market/Paper worker, append-only Paper ledger, verified ledger export/restore and deterministic backtesting.
- Manual paginated OHLCV history backfill, a rule-based market-regime classifier, and fixed-parameter expanding-window Walk-forward reports with selectable strategy IDs. These are research tools, not evidence of profitability.
- Guarded Uniswap V3 Base Quoter/Router adapter with exact allowance, minimum output, deadlines, owner-defined gas budgets, per-wallet idempotency, pre-broadcast signed-hash persistence and read-only transaction reconciliation.
- Health/readiness endpoints, split Vercel/Render deployment configuration, and a same-origin Vercel API proxy.

## Important safety defaults

- `trading_mode=paper` by default.
- `LIVE_TRADING_FEATURE_ENABLED=false` in code and Render Blueprint.
- No funded wallet, private key or real transaction is part of CI.
- The Live adapter is not considered production-validated merely because it compiles. Chain-specific Router/Quoter deployment addresses, quote semantics, token decimals, gas policy, nonce recovery, receipt reconciliation and wallet custody must be independently reviewed before any real funds are used.
- Do not change the Live feature flag to `true` during the initial server test period.

## Local development

Requirements: Python 3.11+, Rust stable, and (for browser E2E) Playwright Chromium.

```bash
python -m pip install -e ".[dev]"
python -m playwright install chromium
cp config/.env.example .env
```

Set a local `APP_ENCRYPTION_KEY` of at least 32 bytes and a random `ADMIN_BOOTSTRAP_TOKEN`. Use SQLite locally:

```bash
export DATABASE_URL="sqlite:///./data/atlas.sqlite3"
export APP_ENV=development
export LIVE_TRADING_FEATURE_ENABLED=false
export RUN_WORKER=false
export RISK_ENGINE_PATH=./target/release/risk-engine
cargo build --release -p risk-engine
uvicorn apps.api.main:app --host 127.0.0.1 --port 8000
```

Run checks:

```bash
ruff check .
mypy core apps
pytest
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
cargo build --release -p risk-engine
```

## Deployment architecture

The review branch configures the dashboard for Vercel and separates the Render API Web service from the continuous background Worker. All application state is stored in the shared Render PostgreSQL database. The Vercel function proxies browser /api/* calls to the HTTPS Render API origin, preserving session/CSRF cookies without browser third-party cookies.

The Vercel project Root Directory must be the repository root. Set API_ORIGIN in Vercel Preview and Production to the clean HTTPS origin of the Render API service. The build validates the origin and dashboard assets.

The Render Blueprint requests a Free API Web service, a Free PostgreSQL instance, and a **billable 0.5c-512mb background Worker**. It is not a zero-cost deployment. Do not sync the Blueprint or provision the Worker until the owner has selected the workspace and explicitly approved the plan. No paid resource is created by committing the Blueprint.

The Free PostgreSQL database is temporary (30-day expiry, 1 GB and no managed backups). Export Paper history before expiry; a continuous 30-day evaluation or production use requires an owner-approved persistent storage/backup plan.

See [docs/OPERATIONS.md](docs/OPERATIONS.md) for the Vercel/Render setup, first-boot, monitor and restore runbook.

## Paper ledger export and restore

After validating the Paper account, export its append-only event chain:
```bash
python -m scripts.export_paper_ledger --account default --output /secure-backups/atlas-paper-ledger.json
```

Restore only into a fresh, owner-approved database:
```bash
DATABASE_URL=sqlite:///./restore/atlas-restore.sqlite3 python -m scripts.restore_paper_ledger --input /secure-backups/atlas-paper-ledger.json
```

The backup includes the Paper account and events, not runtime settings, market-data history, encrypted secrets or the encryption master key. It is not a substitute for a full PostgreSQL backup.

## Operator workflow

1. Complete first-run admin setup over HTTPS.
2. Enter the Base RPC URL through the Secure Vault form.
3. Set the Base pool and token addresses and confirm the pool is a V3-compatible USDC pair.
4. Save risk settings. Paper runs Baseline Momentum only; experimental strategies remain isolated to Backtest/Walk-forward until independent validation and the required Paper gate.
5. Start the Paper worker and confirm health/heartbeats.
6. Run backtests on stored closed candles; inspect fees, slippage, gas, drawdown and rejected orders.
7. Run Paper continuously, review events, restart recovery, missing-data behavior and the 30-day evaluation criteria.
8. Do not use Live until a separate execution/security review and explicit human approval.

See [docs/OPERATIONS.md](docs/OPERATIONS.md), [docs/SECURITY.md](docs/SECURITY.md), [docs/BACKTESTING.md](docs/BACKTESTING.md), and [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md).
