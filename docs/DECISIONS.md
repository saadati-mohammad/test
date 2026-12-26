# Architecture Decision Log

## ADR-001: Python and Rust responsibilities
**Status:** Accepted for MVP.

Python owns research, strategy orchestration, backtesting, APIs, and analytics. Rust owns deterministic, side-effect-free risk validation. The boundary uses compact versioned contracts. Binding technology will be selected after a small benchmark; no premature FFI commitment.

## ADR-002: Local-first, free-first development
**Status:** Accepted.

Local development, SQLite, in-process coordination, and public/free data sources are preferred until measured requirements justify them. Any paid resource requires explicit owner approval.

## ADR-003: Paper-only MVP
**Status:** Accepted.

No wallet, signer, transaction builder, or broadcast capability is included in MVP. A future live pilot is optional, separately reviewed, and requires explicit approval.

## ADR-004: Modular monolith before distributed services
**Status:** Accepted.

Keep clear module and event boundaries in one deployable application until measured throughput, fault isolation, or security needs justify splitting services.

## ADR-005: Versioned, language-neutral domain contracts
**Status:** Accepted.

Python domain models use immutable Pydantic v2 models under `core/contracts/v1.py`. Money and token quantities cross component boundaries as decimal strings; statistical features use finite floating-point values. Rust uses Serde models and shared JSON fixtures for the compact risk-engine request/response boundary. Unknown fields and unsupported schema versions fail closed. Any incompatible field, unit, or enum change requires a new contract version.

## ADR-006: Provisional paper research defaults
**Status:** Provisional defaults for research and paper evaluation only; not live-trading authorization.

- Initial chain and venue remain Base spot DEX pools; no leverage, lending, bridging, or shorting.
- Reporting currency is USD. Performance reports compare against both an ETH/USD passive benchmark and a cash/no-trade baseline.
- Initial paper virtual balance is USD 10,000, matching the existing example configuration.
- Initial pool universe is curated/allowlisted Base pools quoted in USDC or WETH. No unrestricted long-tail token discovery is enabled by default; exact token and pool allowlists are selected after data-provider validation in Phase 4.
- Starting paper risk profile: maximum order notional 2% of equity, per-asset exposure 10%, aggregate exposure 25%, daily loss stop 2%, maximum drawdown stop 5%, minimum pool liquidity USD 250,000, maximum estimated slippage 50 bps, and maximum market-data age 2,000 ms.
- The evaluation gate is at least 30 calendar days and 100 completed paper fills, with broader regime coverage where available. Extend the observation period if the sample is insufficient; do not lower the threshold merely to produce a positive report.
- Initial paper operation is local-only. Cloud deployment remains a later, free-tier feasibility decision.

These numeric assumptions are configurable and may be revised before the first paper run when actual Base data quality, pool liquidity, and execution-cost measurements are available. They are not claims of profitability and must never be copied into an automatic live-trading configuration. Live trading remains disabled and requires a separate approval and security review.


## ADR-007: Full MVP risk gate contract V2
**Status:** Accepted.

Keep the minimal V1 contract available for compatibility, but use V2 for full MVP risk checks. V2 explicitly carries current and projected per-asset and total exposure, current daily loss, current drawdown, pool liquidity, market-data age, pause state, and a reduce-only intent flag. Python reference and Rust validator must use identical field semantics and deterministic rejection priority. Invalid numeric inputs or invalid risk configuration fail closed as `invalid_input`. A strictly exposure-reducing exit may bypass new-risk pause, daily-loss, drawdown and projected exposure ceilings, but must still satisfy freshness, order size, liquidity, and slippage checks. No strategy code can set reduce-only without supplying current and lower projected exposure values.


## ADR-008: Operator-armed Live execution and on-chain reconciliation
**Status:** Implemented in an isolated review branch; deployment and activation remain blocked.

- Paper is the default mode. The server-side `LIVE_TRADING_FEATURE_ENABLED` flag remains an independent hard kill switch and defaults to false.
- An authenticated operator must stop automation, explicitly select Live, and enter the exact confirmation phrase. The arm lease expires after 15 minutes. Re-arming requires a fresh confirmation. Selecting Live never turns automation on; starting automatic execution is a separate operator action.
- Manual and automatic Live paths re-check the server gate, mode, automation state (for automatic execution) and unexpired arm lease immediately before the raw transaction is offered to the RPC.
- Every signer wallet is serialized through a persistent wallet lock. Each approval/swap/signal has a persistent idempotency claim. A signed transaction hash is computed locally and persisted before RPC broadcast. A persistence failure aborts before sending.
- An ambiguous or unseen transaction hash stays locked. Reconciliation is a read-only Base RPC operation. The wallet lock is released only after the receipt block is at or below Base's `finalized` head and its block hash matches canonical history. An RPC that has not seen a hash is not proof that broadcast failed and never authorizes an automatic retry.
- Only a claim that is proven to have failed before signing can be released for retry. The optional Live pilot still requires separate owner approval, an independent security review, verified contract addresses/token behavior, and monitored operational readiness. This ADR does not authorize funding a wallet or sending real transactions.


## ADR-009: Verified Base V3 market identity and bounded transaction cost
**Status:** Implemented in review branch; deployment/activation remain blocked.

- Live requires a configured Base Uniswap V3 Factory, Pool, base token, quote token, fee tier, Router and Quoter.
- Before signing capability is exposed, the Factory's `getPool(tokenA, tokenB, fee)` result must match the configured Pool; Pool token0/token1/fee must match; Router and Quoter must report the same Factory. All addresses must contain contract code on Base.
- The owner must configure both a maximum fee per gas in Gwei and a maximum total transaction gas cost. The total ceiling is applied to `gas_limit × max_fee_per_gas` before signing. Both defaults are zero; Live remains locked until both are explicitly set.
- These checks establish on-chain address consistency, not independent source-code verification, security of immutable bytecode, token safety or a funded integration-test result.

## ADR-010: Split web/API/worker deployment and verifiable Paper ledger recovery
**Status:** Implemented in review branch; deployment and operational restore drill remain pending.

- Serve the static dashboard through Vercel. All browser API calls use a same-origin Vercel function that forwards only /api/* requests to a fixed HTTPS API_ORIGIN, forwarding session/CSRF cookies and returning separate Set-Cookie headers.
- Run FastAPI as a Render Web service with RUN_WORKER=false. Run the long-lived market/Paper worker as a separate Render Background Worker. Both must share one PostgreSQL database and one generated APP_ENCRYPTION_KEY environment group.
- The Render Worker plan in the Blueprint is billable; no zero-cost Worker is promised. The first Blueprint sync requires workspace and plan review and explicit owner approval. No resource is created by this code change.
- Paper ledger export replays the chain before export, writes a private non-overwriting file and includes a checksummed manifest. Restore validates the export and semantics in a disposable database before importing the event chain atomically into the target.
- The Paper ledger export does not contain market history, runtime settings, encrypted secrets, database roles or the encryption key. It is not a full Postgres disaster-recovery backup.


## ADR-011: Base L2 transaction settlement uses the finalized block tag
**Status:** Implemented in review branch; production validation still required.

- A fixed number of Base L2 blocks is not a finality guarantee. Base block production is approximately 200 ms per canonical block after the November 2026 Denim upgrade.
- A Live operation is not terminal merely because it has a receipt or a fixed number of L2 descendants. The reconciliation client must read Base `safe` and `finalized` block tags and verify that the receipt's block hash matches the canonical block at that height.
- If the receipt block is above the `finalized` head, it remains included-but-unfinalized and the wallet stays locked. If the receipt/canonical block hash differs, it remains unresolved. If the RPC lacks `safe`/`finalized` support, reconciliation fails closed and the wallet stays locked.
- A receipt is marked confirmed/reverted only once its block is at or below Base's `finalized` head. No automatic rebroadcast is permitted from this path.


## ADR-012: Explicit research strategy registry with a Live allowlist
**Status:** Implemented in review branch; strategy evaluation and Paper gates remain pending.

- The strategy registry allows explicit strategy IDs in Paper settings, Backtest and Walk-forward. Baseline Momentum `1.0.0` remains the default.
- Range Mean-Reversion `0.1.0-research` is a fixed-parameter, long/flat prototype using a hand-written range regime, simple-window RSI and slow-window close z-score. It is intended for comparison and research only.
- RuntimeSettings rejects Range Mean-Reversion in Live mode; the LiveTradeService independently rejects any strategy other than Baseline Momentum. No strategy selector can bypass the Rust Risk Engine.
- The prototype is not a profitability claim. It remains provisional until independent out-of-sample results, realistic DEX execution-cost/liquidity modelling and the full hosted Paper evaluation pass.


## ADR-012: Strategy changes require an idle, flat Paper account
**Status:** Implemented in review branch.

- The Paper account is a shared ledger. Mixing open positions across strategies would allow a new strategy to manage or close inventory opened by a different strategy.
- The API rejects a strategy change while Worker automation is enabled.
- Before a change, the API replays the complete Paper ledger and requires the position quantity to equal zero. A ledger integrity/replay error blocks the change.
- Every generated signal event records the strategy ID/version, parameter hash, feature snapshot ID and source candle ID. This is provenance, not proof of edge or profitability.
- The strategy change does not change RuntimeSettings in Live. Only Baseline Momentum is eligible for Live; the Live service checks this separately.
