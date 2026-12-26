# Dashboard application

Executable static Persian RTL operator dashboard (Roadmap Phase 12), intended for Vercel.

The dashboard shows system mode, API/Worker health, market-data freshness, signals and rationale, Paper activity, PnL, drawdown, risk events, audit history, and operator pause/stop controls. It consumes the API only; it never connects to RPC endpoints, a database or an execution adapter directly.

Paper settings expose Baseline Momentum only. Experimental Range Mean-Reversion is available only in the Backtest/Walk-forward research panel and is never submitted to the Paper Worker.

The repository-root `vercel.json` publishes `apps/dashboard` and deploys a same-origin `/api/*` proxy function. Configure `API_ORIGIN` to the clean HTTPS Render API origin for Preview and Production. Browser cookies and CSRF headers remain on the Vercel origin.
