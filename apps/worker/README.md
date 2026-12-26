# Worker application

Executable standalone market-data ingestion and Paper/Live-risk-monitor process (Roadmap Phase 10).

Run locally from the repository root:
```bash
DATABASE_URL=sqlite:///./data/atlas.sqlite3 \
APP_ENCRYPTION_KEY=replace-with-a-local-random-secret-at-least-32-bytes \
LIVE_TRADING_FEATURE_ENABLED=false \
python -m apps.worker.runner
```

The worker owns the data → features → explicitly selected strategy → Rust Risk Engine → Paper execution pipeline, process heartbeat, bounded retry and graceful cancellation. Baseline Momentum is the default. Range Mean-Reversion is a fixed-parameter research prototype selectable only for Paper and backtests; the Live service rejects it independently. The worker uses virtual Paper balances by default and fails closed on stale data, invalid configuration or missing risk-engine output.

When explicitly armed for the optional Live pilot, the Worker continues the read-only Live risk monitor even when automatic execution is off. It does not activate Live or configure the server kill switch. An expired/missing monitor heartbeat blocks new Live transactions.

Hosted deployment runs this process as a separate Render Background Worker with its own compute plan. It shares the same Postgres database and encryption key as the API. Do not start multiple Worker instances until a database-backed leader lease and duplicate-processing tests exist.
