# Dashboard application

Planned operator dashboard (Roadmap Phase 12), intended for Vercel after a working API exists.

The dashboard will show system mode, health, market-data freshness, signals and rationale, paper activity, PnL, drawdown, risk events, and the audit history. It will consume the API only; it must never connect to RPC endpoints, a database, or an execution adapter directly.

Playwright is included in the repository's Python development toolchain now. Dashboard-specific browser tests and the frontend toolchain will be added with the actual UI implementation, rather than introducing an unused second package manager in the foundation phase.
