# API application

Executable FastAPI operator and query API (Roadmap Phase 11).

- Authenticated bootstrap/login, HttpOnly sessions, CSRF-protected mutations and security headers.
- Health/readiness, market freshness, closed OHLCV reads, settings and encrypted Secure Vault.
- Paper ledger and Baseline Paper execution; Backtest/Walk-forward accept Baseline or the research-only Range Mean-Reversion prototype. Runtime settings and the Paper Worker reject experimental strategies.
- Authenticated operator controls, Live quote/approval/swap workflow and read-only Base transaction reconciliation.
- Paginated GeckoTerminal history backfill.

The API does not embed the background Worker in the intended hosted topology. Render Web uses `RUN_WORKER=false`; the standalone Worker process is `python -m apps.worker.runner`. Both share the same Postgres database and `APP_ENCRYPTION_KEY`.

The Vercel dashboard calls the API through the root `api/[...path].js` same-origin proxy. Configure `API_ORIGIN` as a clean HTTPS Render API origin in Vercel Preview and Production.

Live remains disabled by default. The API must never enable its server kill switch, approve a paid resource or send a transaction by itself.
