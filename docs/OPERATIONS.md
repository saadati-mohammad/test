# Server Operations — Render

## Blueprint resources

- One Docker web service: `atlas-crypto-agent`
- One PostgreSQL database: `atlas-crypto-agent-db`
- Region: Frankfurt
- Plan: Free
- Health route: `/healthz`
- Readiness/deploy gate: `/readyz` (database + Rust Risk Engine)
- CI gate: deploy only after connected Git checks pass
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

## Free-tier constraints and monitoring

This Blueprint requests a Free web service and Free Postgres. Treat it as a short-lived test environment, not production:

- The web service spins down after 15 minutes without inbound traffic; waking it can take about one minute.
- Free compute uses a shared allowance of 750 instance hours per workspace and calendar month. A five-minute keep-warm ping could keep this one instance active for roughly 720 hours in a 30-day month (744 hours in a 31-day month), leaving little room for any other Free services. Do not create a keep-warm monitor by default.
- Free Postgres has 1 GB fixed storage, expires 30 days after creation, has a 14-day upgrade grace period before deletion, and does not include managed backups.
- Free web filesystems are ephemeral. Persist application state in PostgreSQL, not the container filesystem.
- Export the Paper ledger and any data needed for later analysis before database expiry. A 30-day Paper evaluation cannot be treated as durable on this database without an export/migration plan or an owner-approved persistent database.
- `/readyz` is the Render deploy health check; `/healthz` is the basic process/database liveness endpoint. Neither proves fresh market data is flowing; inspect worker heartbeat, latest block age and candle age.

If uninterrupted observation or durable data is required, propose a persistent database/compute alternative and obtain separate owner approval before any paid resource is created.

## Operational checklist

- Watch `worker_heartbeat_ms`, `worker_last_error`, latest block age and candle age.
- Investigate every `worker_error`, `market_data_rejected`, `paper_order_rejected` and ledger-integrity event.
- Verify restart behavior by redeploying while in Paper mode and confirming the next closed candle is processed once.
- Never delete the database or reset the ledger to address an application error.
- Keep one web process while the embedded worker is enabled; do not scale horizontally without moving the worker to a single-instance background worker or using a database-backed lease.
- Keep `LIVE_TRADING_FEATURE_ENABLED=false` through the entire initial testing period.
