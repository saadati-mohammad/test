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
