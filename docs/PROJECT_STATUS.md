# Project Status

Last updated: 2026-12-26

## Current release state

**Implementation work-in-progress:** `hardening/live-safety-and-backtest-drawdown` (not merged; CI and independent review pending). This branch adds expiring operator arming, persistent per-wallet execution locking, pre-broadcast transaction-hash persistence, read-only on-chain reconciliation, active-liquidity/quoted-slippage screening, and intrabar backtest drawdown. It does not enable Live, deploy services, or complete any external runtime/evaluation gate.

Default branch: `main`  
Merged release PR: [#11](https://github.com/saadati-mohammad/test/pull/11)  
Merge commit: `cb42788912f6d3dc69bf323b5623b53bc211c183`  
Validated source commit: `64788a499d283e97f23eb91d7e23f5203dc4daea`  
CI run on merged `main`: [51907254636](https://github.com/saadati-mohammad/test/actions/runs/51907254636) — **success**  
Default trading mode: Paper  
Live server feature flag: `LIVE_TRADING_FEATURE_ENABLED=false`  
Deployment target in review branch: Vercel dashboard + Render API Web + separate Render Background Worker + PostgreSQL; deployment is pending workspace selection, Vercel project configuration and first Blueprint sync.

The merged release candidate passes the complete CI workflow. The CI evidence is: Ruff, the additional 100-character Python test-source check, Mypy (32 source files), Pytest/Playwright (106 passed, 1 non-failing dependency deprecation warning), Rust fmt/clippy/tests/release build, and Docker image validation. The responsive browser run covers 320, 360, 390, 430, 600, 768, 820, 1024, 1280, 1440 and 1920 CSS-pixel widths. [Playwright screenshots artifact](https://github.com/saadati-mohammad/test/actions/runs/51907095461/artifacts/17896590308) is retained until 2027-01-02.

Passing CI verifies code and packaging; it does not yet verify a hosted deployment, a continuous live-data Paper session, 30-day performance, or real-money execution.

## Implemented code areas

| Area | State | Notes |
|---|---|---|
| Requirements and architecture | IMPLEMENTED | Versioned product requirements, decisions and architecture documents. |
| Monorepo and CI | DONE | Python, Ruff, Mypy, test-source line-length check, Playwright, Rust and Docker jobs pass on the merged commit. |
| Versioned contracts | IMPLEMENTED | Shared V1/V2 models and fixtures. |
| Base market data | IMPLEMENTED | Read-only Base V3 block snapshots and GeckoTerminal historical OHLCV adapters. |
| Data quality and persistence | IMPLEMENTED | Raw payload hashes, candle validation, closed-candle reads and PostgreSQL runtime store. |
| Feature pipeline and strategy registry | IMPLEMENTED — BASELINE + BACKTEST RESEARCH | Closed-candle indicators include simple-window RSI and close z-score; deterministic regime labels; Baseline Momentum is the only Paper/runtime strategy. Fixed Range Mean-Reversion is isolated to historical Backtest/Walk-forward. |
| Rust Risk Engine | DONE | Independent CLI, V2 policy and fail-closed Python process client; format, Clippy, tests and release build pass. |
| Historical backtesting | PARTIAL | Manual OHLCV backfill and fixed-parameter expanding-window OOS Walk-forward are implemented in the review branch. Per-candle historical pool depth and an independently frozen final holdout remain absent. |
| Paper portfolio and ledger | IMPLEMENTED | Append-only hash-chained ledger with Risk V2 references and tested accounting invariants. |
| Paper worker | IMPLEMENTED — RUNTIME GATE PENDING | Restart-aware market ingestion and Paper decision loop are implemented. Hosted continuous operation, fresh RPC data and restart recovery still need live-environment evidence. |
| Operator API | IMPLEMENTED | Auth, CSRF, dynamic settings, encrypted secrets, event audit and control endpoints. |
| Responsive dashboard | DONE | Persian RTL dashboard; Playwright journey and 11 viewport geometry checks pass. |
| Hosting and deployment | PENDING | Review branch splits Vercel dashboard, Render API and a billable Render Background Worker. No Vercel/Render resources have been created. Workspace and cost approval, API_ORIGIN setup and integration/recovery tests remain. |
| Reliability, security and observability | IN_PROGRESS | Adds same-wallet Live locking/reconciliation and verified Paper ledger export/restore. Full Postgres backup/key recovery, dependency scanning, alert delivery, hosted failure injection and independent review remain. |
| 30-day Paper evaluation | NOT STARTED | Begins only after deployment, source-data validation and a sustained Paper session. A Free Render Postgres database expires after 30 days and is not suitable for long-term persistence without export or an owner-approved alternative. |
| Advanced ML/strategy expansion | DEFERRED | Keep the baseline interpretable until holdout and Paper evidence exists. No model is allowed to bypass the Rust Risk Engine. |
| Multi-chain expansion | DEFERRED | MVP remains Base/USDC; other chains/DEXs need independent data, fee, finality and risk validation. |
| Live pilot | BLOCKED | Review branch adds 15-minute owner arming, continuous risk monitor, cumulative drawdown, two gas ceilings, V3 topology validation, per-wallet locking, pre-broadcast hash persistence and read-only reconciliation. Not merged or CI-verified yet. No real funds or transaction were used. Independent review and separate owner approval remain mandatory. |
| Production 24/7 operations | NOT READY | Free Render service sleeps when idle, has a shared monthly hour cap and no SLA. Production-grade uptime needs a suitable paid/persistent plan and owner approval. |

## Mandatory release and deployment gates

1. **CI on merged main:** PASS — run [51907254636](https://github.com/saadati-mohammad/test/actions/runs/51907254636), merge commit `cb42788912f6d3dc69bf323b5623b53bc211c183`.
2. **Responsive E2E:** PASS — 11 viewport widths, no horizontal overflow/clipping, Playwright screenshots stored as an Actions artifact.
3. **Render deployment:** PENDING — workspace selection, Blueprint plan review and first sync still required.
4. **Hosted integration:** PENDING — verify `/healthz`, `/readyz`, PostgreSQL persistence, first-run admin, encrypted RPC secret entry, worker heartbeat, closed-candle processing, Paper ledger creation, deduplication and restart recovery.
5. **Paper evaluation:** PENDING — collect at least 30 days of valid Paper observations and assess sample size, regimes, drawdown, costs and operational incidents.
6. **Live:** DISABLED — no real-money activity during the initial evaluation.

## Render Free-tier constraints

The current Blueprint requests a Free web service and Free Postgres in Frankfurt. Treat this as a temporary test environment only: Free web services sleep after 15 minutes without inbound traffic and wake-up can take about a minute; the workspace receives 750 Free instance hours per calendar month; Free Postgres has a 1 GB limit, expires after 30 days, has a 14-day upgrade grace period before deletion, and does not include managed backups. A five-minute keep-warm monitor could consume about 720 hours in a 30-day month or 744 hours in a 31-day month. Do not enable one by default. Export required data before database expiry.

Do not approve paid upgrades, attach a payment method, add a paid API/RPC, fund a wallet or enable Live without separate explicit owner approval.


## Implementation branch gates — 2026-12-26

- Live execution controls are being hardened in `hardening/live-safety-and-backtest-drawdown`; they are not yet part of the default branch.
- Regression tests have been added for operation claims, same-wallet serialization, pre-broadcast persistence, lease expiry, unresolved RPC hashes, 12-block receipt depth and intrabar drawdown. The branch CI run is the next code-validation gate.
- No Render/Vercel resource has been provisioned, no external wallet/RPC secret has been entered, no wallet was funded and no transaction was broadcast by this implementation.
- Phase 13 remains pending deployment approval and recovery verification. Phase 15 remains not started and requires the configured observation period and fill sample. Phase 18 remains blocked pending branch CI, independent contract/security review and separate owner approval. Phase 19 remains not ready.


- Live additionally requires an owner-defined maximum gas fee in Gwei (zero by default). Arming performs read-only Base chain-ID and Router/Quoter bytecode checks. The code review branch remains unmerged and the Live feature flag remains disabled.
- Backtest no longer invents per-candle liquidity equal to the configured minimum. With no historical pool-depth feed, orders fail closed unless the operator supplies a clearly disclosed constant-liquidity what-if scenario. Metrics now include annualized volatility, Sortino, Calmar, turnover and market exposure; Buy & Hold includes modeled costs on entry and exit.


- The isolated Live branch now requires owner-configured Factory/Pool/Router/Quoter identity checks and two spending ceilings (per-gas Gwei and total ETH per transaction). Both caps default to zero; the server Live flag is unchanged and no Live mode is armed.
- Manual historical OHLCV backfill is exposed through API and dashboard; it pages with a strictly decreasing timestamp cursor and persists individual raw-source batches.
- Walk-forward expanding-window OOS evaluation is exposed through API and dashboard with fixed baseline parameters. It is not a profitability claim and does not replace the required Paper observation window.

## Additional implementation branch status — 2026-12-26

- Vercel root project configuration, HTTPS same-origin API proxy and Node tests have been added. API_ORIGIN is required at Vercel build/runtime; no Vercel project exists yet.
- Render configuration now separates the API Web process and Worker. The Worker uses the billable 0.5c-512mb plan; no Blueprint sync has been approved or run.
- Manual GeckoTerminal historical OHLCV pagination and fixed-parameter expanding-window Walk-forward API/UI exist. They do not prove profitability, do not fit parameters on training data and still lack historical per-candle V3 executable depth.
- Paper ledger export and restore scripts now verify the hash chain and accounting replay, use a temporary validation database and a transactional target restore. A real hosted restore drill has not yet been performed.
- Latest implementation branch: hardening/live-safety-and-backtest-drawdown. Draft PR #12 remains open and unmerged. Branch CI is being iterated; do not merge until the latest full Python/Ruff/Mypy/Playwright + Node proxy tests, Rust and Docker jobs all pass.
- Main remains Paper-first and has not been modified by this implementation. Live remains disabled, the owner has not supplied gas budgets, no wallet was funded and no transaction was broadcast.

- Live receipt reconciliation now requires Base `finalized` head rather than a fixed block count, due to fast 200 ms L2 blocks after the Denim upgrade. RPC lacking finality-tag support and block-hash mismatches remain fail-closed.

- Phase 16 research foundation has a versioned strategy registry, a deterministic market-regime classifier and a fixed-parameter Range Mean-Reversion prototype. This is not an ML system, not an optimized strategy and not evidence of profitability. Full Phase 16 remains deferred behind out-of-sample and hosted Paper gates.
- Base active quote liquidity is a V3 virtual-reserve estimate capped by quote-token balance, not an executable-depth guarantee. Historical backtesting still lacks a per-candle V3 liquidity/depth feed.

- Signal events persist strategy/version/parameter hash and feature snapshot/candle provenance. The feature schema emitting RSI and close z-score is versioned as 1.1.0. Paper runtime remains Baseline-only; Range Mean-Reversion is historical Backtest/Walk-forward only.
- Public deployment remains blocked by the in-memory login rate limiter using request.client.host. Behind the Vercel-to-Render proxy this host identifies the proxy egress, not an authenticated end-user identity; multi-instance deployments also do not share the limiter. Use a shared identity-aware limit before public exposure.


## Scope and evidence reconciliation — 2026-12-26

- Current `main` remains `d818c6e10dbfdef9532bde503e5d6a9429e21cf9`. Review work is confined to Draft PR #12 and is not merged.
- Review commit `a24dba57b6f7be52ab078cc086beeb171a58a55d`: CI run `51929367141` passed Python, Rust and Docker. CodeQL analyses for Python, Rust, JavaScript/TypeScript and Actions passed in run `51929367145`; dependency audit was still running when checked.
- Range Mean-Reversion is historical Backtest/Walk-forward only. RuntimeSettings, API runtime persistence and the Paper Worker remain Baseline-only. Do not start a second strategy in the hosted Paper evaluation until Phase 15 and the independent strategy gates pass.
- Vercel/Render topology and Paper ledger export/restore are code/configuration only. No Vercel project or Render resource has been provisioned. The Render Background Worker plan is billable and requires explicit owner approval.
- A shared identity-aware login rate limiter is required before public deployment: the current in-memory throttle keys on `request.client.host`, not an end-user identity behind the Vercel proxy, and is not shared across API instances.
