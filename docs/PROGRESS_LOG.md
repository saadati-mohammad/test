# دفترچه پیشرفت پروژه

این فایل تاریخچه‌ای و append-only است. ورودی‌های قبلی را حذف یا بازنویسی نکنید. تصویر وضعیت فعلی در [PROJECT_STATUS.md](PROJECT_STATUS.md) نگهداری می‌شود.

## 2026-12-26 — ایجاد منبع حقیقت و بررسی وضعیت اولیه
- اسناد ROADMAP، PROJECT_STATUS، PROGRESS_LOG، AI_HANDOFF و AGENTS ایجاد/همسان‌سازی شدند.
- CI اولیه با Ruff UP042 در Python و rustfmt در Rust شکست خورد.
- هیچ Paper Trading یا Live Trading پیاده‌سازی نشده است.

## 2026-12-26 — اصلاح Python و دور اول Rust
- Python: استفاده از StrEnum برای رفع Ruff UP042 ثبت شد.
- Rust: قالب‌بندی اولیه اصلاح شد، اما CI نشان داد یک شرط چندخطی هنوز با rustfmt هم‌خوان نیست.
- [run 51854733092](https://github.com/saadati-mohammad/test/actions/runs/51854733092): Python job موفق (Ruff، mypy، pytest)؛ Rust job در cargo fmt شکست خورد، پس clippy و cargo test اجرا نشدند.

## 2026-12-26 — اصلاح نهایی مورد rustfmt و انتظار CI
- شرط اعتبارسنجی در crates/risk-engine/src/lib.rs مطابق قالب دقیق rustfmt چندخطی شد؛ منطق ریسک تغییر نکرد.
- Commit کد و وضعیت جاری در همین تغییر ثبت شد.
- فاز ۲ تا دریافت نتیجه اجرای CI جدید BLOCKED باقی می‌ماند.
- پس از تأیید کامل CI، برای شروع فاز پیاده‌سازی بعدی منتظر دستور صریح مالک پروژه می‌مانیم.

## 2026-12-26 — تأیید کامل CI فاز ۲
- [run 51854854903](https://github.com/saadati-mohammad/test/actions/runs/51854854903) روی commit [8d616057](https://github.com/saadati-mohammad/test/commit/8d61605721109d354d3817634b418c9b70ba4270) با نتیجه success پایان یافت.
- Python: Ruff، mypy و pytest موفق شدند.
- Rust: cargo fmt، cargo clippy و cargo test موفق شدند.
- وضعیت فاز ۲ از BLOCKED به IN_PROGRESS تغییر کرد؛ clean checkout محلی هنوز اجرا و تأیید نشده است، پس فاز DONE نیست.
- قدم بعدی فقط تأیید clean checkout است. شروع فاز پیاده‌سازی بعدی منوط به دستور صریح مالک پروژه است.


## 2026-12-26 — Production deployment candidate

- Added PostgreSQL-backed runtime storage, admin bootstrap/session handling, CSRF, encrypted RPC/wallet vault, runtime settings and operator controls.
- Added real FastAPI operator API, responsive Persian RTL dashboard, market/system status, events, settings, backtest and guarded Live quote/approval/swap UI.
- Added restart-aware Base market/Paper worker and deterministic backtest configuration shared with the dashboard.
- Added explicitly gated Uniswap V3 execution adapter with quote, exact allowance, persisted transaction intent/hash and fresh Rust risk authorization. Live remains disabled by default.
- Added Docker multi-stage build, Render free Blueprint, UptimeRobot operational instructions and Playwright E2E across 11 viewport widths.
- Release gates still pending: full branch CI, Render sync/deploy, live health/readiness verification, PostgreSQL persistence after restart and continuous Paper evaluation. No real-money transaction has been sent.


## 2026-12-26 — PR #11 merged; release CI verified green

- Merged [PR #11](https://github.com/saadati-mohammad/test/pull/11) to `main`; merge commit: `cb42788912f6d3dc69bf323b5623b53bc211c183`.
- CI on the exact merged commit: [run 51907254636](https://github.com/saadati-mohammad/test/actions/runs/51907254636) — all three jobs SUCCESS.
- Python: Ruff passed; the dedicated test-source check confirmed every Python test line is at most 100 characters; Mypy reported no issues in 32 source files; Pytest + Playwright: **106 passed, 1 warning** (dependency deprecation only).
- Browser E2E checked widths 320, 360, 390, 430, 600, 768, 820, 1024, 1280, 1440 and 1920 CSS px. Responsive screenshots: [artifact 17896590308](https://github.com/saadati-mohammad/test/actions/runs/51907095461/artifacts/17896590308), retained until 2027-01-02.
- Rust: fmt, Clippy, workspace tests and release build passed. Docker production image validation passed.
- CI-driven fixes included Base RPC test/provider naming, Scrypt OpenSSL memory budget, V3 pair/future block validation, backtest close/open timing and duplicate ordering, Paper sell sizing, dashboard paper serialization, API Live-mode server guards, responsive mobile navigation visibility and the E2E navigation path.
- Ruff's code selection now uses explicit standard Ruff E/F/I/UP/B rule groups; a dedicated script independently enforces the 100-character limit across all Python test sources. The two long lines reported in the older main-branch run were wrapped.
- No wallet keys, funded wallet, Live enablement or real transaction were used.
- Render deployment remains pending the owner's explicit selection of the available workspace. The Free plan is only a temporary test environment: 15-minute idle spin-down, shared 750 monthly instance hours, and Free Postgres expiry at 30 days/1 GB/no managed backups.


## 2026-12-26 — Live safety and execution reconciliation hardening (review branch)
- Added a persistent claim ledger and exclusive wallet lock for approvals/swaps so separate simultaneous quotes cannot race a single EOA nonce.
- Computes the signed raw-transaction hash locally and persists it before RPC broadcast. The executor verifies that the RPC hash matches the local hash; database failure before persistence prevents broadcast.
- Added a 15-minute operator Live arm lease, independent server kill switch and separate automation control. The lease is checked again immediately before broadcast.
- Added read-only operation reconciliation: an unseen transaction remains unresolved, a pending transaction remains locked, and a receipt needs 12 Base blocks of depth before the wallet lock is released. No recovery path broadcasts a transaction.
- Added active V3 liquidity estimate and Quoter-versus-spot slippage measurement to the risk input, with a five-second Live spot-snapshot age ceiling and a two-block quote/snapshot bound.
- Backtest maximum drawdown now includes a conservative high-before-low intrabar path. CI Ruff steps are non-mutating. Regression tests cover the principal new safety states.
- All changes are isolated on `hardening/live-safety-and-backtest-drawdown`; not yet CI-verified or merged. No deployment, wallet funding, key entry or real transaction occurred. Profitability and the 30-day/100-fill Paper evaluation remain separate owner-side gates.


## 2026-12-26 — V3 topology validation, gas budget and research tooling
- Added owner-supplied Base V3 Factory configuration. Before exposing the signer, the configured Factory must resolve the exact Pool for the selected token pair/Fee Tier; Pool token0/token1/fee, Router.factory and Quoter.factory must all agree.
- Added an absolute per-transaction worst-case gas spend ceiling in ETH in addition to the max-fee-per-gas ceiling. Both default to zero and prevent Live arming until explicitly configured.
- Added paginated manual GeckoTerminal history backfill (oldest-first cursor, duplicate-page detection, raw batch persistence) with API and dashboard controls.
- Added expanding-window Walk-forward evaluation controls to the dashboard. Parameters remain fixed; training candles only warm indicators and test folds start with fresh simulated capital.
- CI, source lint and type checking are still being iterated; no service deployment, wallet funding, key entry or real transaction occurred.

## 2026-12-26 — Vercel/Render split, API proxy and Paper recovery
- Added a standalone Worker CLI and split Render Blueprint into API Web, billable Background Worker and shared PostgreSQL, with one shared generated encryption-key environment group. The API no longer embeds the Worker in this deployment.
- Added root Vercel configuration for the static dashboard and a same-origin /api/* proxy. The proxy validates HTTPS API_ORIGIN, allowlists methods/paths, forwards cookies and CSRF, caps request bodies, times out upstream calls and preserves separate Set-Cookie headers. Node tests cover forwarding and rejection boundaries.
- Added Paper ledger export/restore. Export verifies replay before writing, creates a mode-0600 non-overwriting file and embeds a SHA-256 manifest. Restore validates in a disposable DB, then writes the ledger chain atomically to the target. The export intentionally excludes secrets, runtime settings and market data.
- Added a cumulative Live drawdown peak that survives UTC day rollover while daily-loss baseline resets; stale monitor heartbeat remains a Live transaction block.
- Deployment remains pending: no Vercel project, Render workspace sync, Worker service or paid resource has been created. The Render Worker plan is billable and requires explicit owner approval.
- Branch CI remains in progress; changes are not merged. No wallet key, funding or real transaction was used.


## 2026-12-26 — Research strategy registry and UI selection
- Added deterministic simple-window RSI, slow-window close z-score and a rule-based market-regime classifier to closed-candle features.
- Added the versioned strategy registry: Baseline Momentum remains the default; Range Mean-Reversion is a fixed-parameter, long/flat research prototype.
- Paper Worker and Backtest/Walk-forward dispatch through the explicit strategy ID. Dashboard exposes Paper strategy selection and a separate Backtest/Walk-forward selector; reports show strategy version and parameter hash.
- RuntimeSettings and LiveTradeService independently reject non-baseline strategy IDs in Live. No research strategy can bypass Rust Risk Engine.
- This is a research prototype only. No parameter optimization, ML model, final holdout or 30-day Paper evaluation is claimed. Phase 16 remains open.

 
## 2026-12-26 — Strategy switch safety and feature provenance
- Strategy changes now require Paper automation to be stopped and the shared Paper ledger to replay cleanly with zero open position. Ledger integrity failures fail closed.
- Signal events record strategy ID/version, parameter hash, feature snapshot ID and source candle ID for auditability.
- Feature schema version was bumped from 1.0.0 to 1.1.0 for RSI and close z-score; added an assertion in the feature pipeline tests.
- Public deployment remains blocked on a shared identity-aware login rate limiter because the current per-request.client.host in-memory throttle is not valid behind a multi-user reverse proxy/multi-instance API.


## 2026-12-26 — Requirements and strategy-scope reconciliation
- The product requirements and Phase 15→16 sequence require baseline Paper evidence before experimental strategies enter Paper. Range Mean-Reversion is restricted to historical Backtest/Walk-forward.
- RuntimeSettings and the Paper Worker remain Baseline-only; the Paper settings UI exposes no experimental strategy selector.
- Historical research code and feature calculations remain versioned for comparison, but do not complete Phase 16 or change the 30-day baseline Paper evaluation.
- Updated strategy/architecture/runbook/security/app README and handoff documentation to match the executable runtime boundary and deployment blockers.
