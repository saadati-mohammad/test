# Server Operations — Render

## Blueprint resources

- One Docker web service: `atlas-crypto-agent`
- One PostgreSQL database: `atlas-crypto-agent-db`
- Region: Frankfurt
- Plan: Free
- Health route: `/healthz`
- Readiness/deploy gate: `/readyz` (database + Rust Risk Engine)
- Worker: embedded in the single API process (`RUN_WORKER=true`)

The Blueprint pins the Live feature flag to false and generates both the encryption master key and one-time admin bootstrap token. Do not paste either value into Git, logs, screenshots or chat.

## First boot

1. Deploy/sync the Blueprint from `main`.
2. Wait for the Docker image build and `/healthz`.
3. Read `ADMIN_BOOTSTRAP_TOKEN` from the service environment screen.
4. Open the public HTTPS service URL and create the first operator.
5. Record the encryption-key backup procedure securely. Losing or rotating `APP_ENCRYPTION_KEY` without re-encrypting stored rows makes existing secrets unreadable.
6. Add the Base RPC URL through Settings → Secure Vault. Do not paste RPC credentials into ordinary settings fields.
7. Select and verify the pool and token contracts, then save settings.
8. Keep Live locked and start Paper monitoring.

## Uptime monitoring

Create an UptimeRobot HTTP(s) monitor with a five-minute interval:
`https://<service>.onrender.com/healthz`

This route checks whether the API can reach its database. It is suitable for keeping a free web instance active during a short Paper evaluation. Monitor `/readyz` separately to detect a missing Rust binary. Do not rely on `/healthz` alone as proof that the worker is ingesting fresh market data; inspect the dashboard heartbeat and market-data age.

A keep-warm monitor does not create an SLA. Render free instance hours are shared across services in the workspace, and free PostgreSQL is temporary. Export/backup test results before the free database's 30-day lifecycle ends. For sustained unattended operations, use a paid/persistent database and compute plan only after owner approval.

## Operational checklist

- Watch `worker_heartbeat_ms`, `worker_last_error`, latest block age and candle age.
- Investigate every `worker_error`, `market_data_rejected`, `paper_order_rejected` and ledger-integrity event.
- Verify restart behavior by redeploying while in Paper mode and confirming the next closed candle is processed once.
- Never delete the database or reset the ledger to address an application error.
- Keep one web process while the embedded worker is enabled; do not scale horizontally without moving the worker to a single-instance background worker or using a database-backed lease.
- Keep `LIVE_TRADING_FEATURE_ENABLED=false` through the entire initial testing period.
