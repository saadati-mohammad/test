# Deployment and Operations Runbook

## Intended architecture (implementation branch)

- Vercel: static Persian RTL dashboard from the repository root. Root vercel.json publishes apps/dashboard and deploys a same-origin /api/* proxy.
- Render Web: Docker API service atlas-crypto-agent, with RUN_WORKER=false.
- Render Background Worker: independent Docker process, python -m apps.worker.runner. It owns market ingestion, Paper execution and (only after the separate Live gates) the Live risk-monitor loop.
- Render PostgreSQL: shared runtime store for API and Worker.
- Render environment group: one shared APP_ENCRYPTION_KEY, LIVE_TRADING_FEATURE_ENABLED=false and runtime configuration.

The code and configuration are in the review branch hardening/live-safety-and-backtest-drawdown. No Vercel project, Render Blueprint, database, web service or Worker has been provisioned from this branch. Files in Git are not proof of a hosted deployment.

## Cost and workspace approval

The Render Blueprint requests a Free web service and Free PostgreSQL database, but the Background Worker is configured as 0.5c-512mb, which is a billable compute plan. Review the current workspace, expected monthly cost and storage lifecycle before the first Blueprint sync. Do not approve the Blueprint or create paid resources without explicit owner approval.

Render Free-tier limits remain material:
- Free web services sleep after 15 minutes without inbound traffic and may need about one minute to wake.
- Free compute uses a shared 750 instance-hour monthly allowance.
- Free PostgreSQL is limited to 1 GB, expires 30 days after creation, has a 14-day upgrade grace period before deletion and does not include managed backups.
- Container filesystems are ephemeral. Persist application state in PostgreSQL.
- A 30-day strategy evaluation cannot be treated as durable on an expiring Free database without an export/migration plan or an owner-approved persistent database.
- Do not use frequent keep-warm pings by default; they consume nearly the entire free compute allowance.

## Vercel setup

Create/connect the Vercel project only after the owner has selected the target account/team.
- Repository: saadati-mohammad/test.
- Root Directory: repository root (not apps/dashboard), so the root API function and package scripts are included.
- Framework preset: Other.
- Build/install/output are defined in vercel.json: npm ci, npm run build, output apps/dashboard.
- Configure API_ORIGIN for Preview and Production as the clean HTTPS origin of the Render API service, for example https://<render-api-host>. It must contain no path, query, credentials or fragment.
- Browser calls remain on the Vercel origin. The Vercel function forwards approved /api/* requests, cookies and X-CSRF-Token to Render and returns upstream status and separate Set-Cookie headers.
- The build deliberately fails if API_ORIGIN is missing or not a clean HTTPS origin.

The API health routes remain on Render. A Vercel deployment does not prove that the API or Worker is healthy.

## Render Blueprint resources

The root render.yaml describes:
- atlas-crypto-agent: Docker Web service, Frankfurt, Free plan, /readyz deploy health check, RUN_WORKER=false.
- atlas-crypto-agent-worker: Docker Background Worker, Frankfurt, billable 0.5c-512mb plan and command python -m apps.worker.runner.
- atlas-crypto-agent-db: PostgreSQL in Frankfurt, Free plan.
- Shared environment group atlas-shared-runtime with one generated encryption key and Live hard kill switch pinned to false.

Before syncing, verify the Render workspace/project and review every resource and plan in the Blueprint preview. The API and Worker must use the same PostgreSQL database and the same encryption key. The Worker must be able to decrypt the RPC secret saved by the API.

## First boot and Paper smoke test

1. Confirm the intended Vercel account and Render workspace and approve the cost plan separately.
2. Sync/deploy the Render Blueprint and wait for API /healthz and /readyz checks.
3. Read ADMIN_BOOTSTRAP_TOKEN from the Render API environment screen and complete first-run setup over HTTPS. Never paste the token into chat, Git, screenshots or logs.
4. Save BASE_RPC_URL using the dashboard Secure Vault.
5. Configure the Base V3 Factory, Pool, token pair, fee tier, Router and Quoter; verify that the addresses identify the same intended market.
6. Confirm the shared database and encryption key are present on both API and Worker. Start with trading_mode=paper, automation off and LIVE_TRADING_FEATURE_ENABLED=false.
7. Start the Paper worker and confirm worker_heartbeat_ms, latest block age, latest closed-candle age and processed candle IDs.
8. Verify PostgreSQL persistence across a Worker restart and API redeploy. Confirm one closed candle is processed once and ledger replay succeeds.
9. Only after hosted Paper smoke checks should the 30-day evaluation clock begin.

## Paper ledger export and restore drill

The export contains one verified Paper account and its append-only events. It does not export database users, runtime settings, market-data batches, encrypted secrets or APP_ENCRYPTION_KEY.

Export before database expiry or a restore exercise:
```bash
python -m scripts.export_paper_ledger --account default --output /secure-backups/atlas-paper-ledger.json
```

Set DATABASE_URL in the shell before running the command. The exporter replays the hash chain first, writes a SHA-256 manifest, refuses to overwrite an existing backup and applies owner-only file permissions. Store the file outside the Render ephemeral filesystem and protect it as sensitive financial history.

Restore into a fresh, owner-approved RuntimeStore target:
```bash
DATABASE_URL=sqlite:///./restore/atlas-restore.sqlite3 python -m scripts.restore_paper_ledger --input /secure-backups/atlas-paper-ledger.json
```

Restore checks the export checksum, event hash chain and accounting semantics in a disposable SQLite database before it inserts anything into the target. The target import is transactional and refuses to overwrite an existing account. After restoration, run the usual ledger replay and compare the final sequence/hash with the backup manifest.

This is a Paper-ledger export/restore drill, not a full PostgreSQL backup strategy. Production operations still require a separately approved database-native backup, encryption-key backup/rotation plan, restore of the whole application database, and a tested recovery-time/recovery-point objective.

## Monitoring and incident response

- Watch API /healthz, /readyz, Worker heartbeat, Worker errors, Base snapshot age, candle age and latest processed candle.
- Investigate every worker_error, market_data_rejected, paper_order_rejected, risk_engine_unavailable and ledger-integrity event.
- Verify that API and Worker use the same Postgres and encryption-key environment group after every redeploy.
- Keep a single active Worker instance unless a database-backed leader lease is added and tested.
- Exercise stop, restart and database restore while in Paper mode. Never clear the ledger or delete the database to recover from an application error.
- Keep LIVE_TRADING_FEATURE_ENABLED=false throughout initial deployment, Paper smoke testing and the observation period.
- Live monitoring must continue even when automatic execution is off. A stale risk-monitor heartbeat blocks new Live transactions. Do not manually clear a stale operation lock; reconcile its signed transaction hash on Base first.

## Live pilot controls (not an activation procedure)

The code includes an explicit 15-minute owner arm lease, an independent server kill switch, separate automation control, configured gas caps (zero by default), same-wallet transaction lock, persist-before-broadcast transaction hash and read-only Base transaction reconciliation.

Those controls do not establish production readiness. Do not enable the server flag, configure nonzero gas caps or use a funded wallet until the optional Live pilot has passed independent token/contract/security review, a Base finality policy review, hosted restart/reconciliation exercises and separate owner approval.


### Base transaction finality

A Live receipt is not treated as settled on first inclusion or after a fixed L2 block count. The reconciler reads Base `safe` and `finalized` heads and checks the receipt block hash against the canonical block. It releases the wallet lock only after the receipt block is at or below the Base `finalized` head. A provider without finality tags, a hash mismatch or an unfinalized receipt keeps the lock in place and requires review. This can take materially longer than the initial L2 receipt; do not lower this policy to improve UI latency.


### Strategy selection and Live restriction

Paper execution is pinned to Baseline Momentum. Range Mean-Reversion is selectable only in historical Backtest/Walk-forward and cannot be saved as a runtime setting or executed by the Worker. Keep Phase 15 measurements focused on the baseline; do not move an experimental strategy into Paper until its independent OOS and strategy-specific Paper gates have passed. Live accepts Baseline Momentum only and checks that allowlist independently inside the Live service.
