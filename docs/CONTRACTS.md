# Versioned domain contracts

The canonical Python definitions for contract version 1 live in `core/contracts/v1.py`. All models are immutable, reject unknown fields, and carry `schema_version: 1`. JSON-compatible serialization is the component boundary; do not pass mutable internal objects across modules.

## Money and numeric rules

- Monetary amounts and token quantities are canonical decimal strings, not binary floats. This prevents accidental precision loss at API, persistence, replay, and Python/Rust boundaries.
- Ratios and statistical features use finite numeric values with explicit bounds where applicable.
- EVM addresses must be 20-byte hexadecimal addresses with a `0x` prefix.
- All timestamps are Unix milliseconds. Source observation and local receipt times are stored separately.
- A contract rejects unexpected fields so incompatible changes fail visibly instead of being silently ignored.

## Model inventory

| Model | Purpose |
|---|---|
| `MarketObservation` | Source-labelled, timestamped Base or other EVM market observation |
| `FeatureSnapshot` | Versioned feature values derived from a specific observation |
| `Signal` | Strategy output with rationale and parameter hash; it cannot execute |
| `Position` / `PortfolioSnapshot` | Virtual holdings and reconciled quote-currency equity |
| `OrderIntent` | Proposed paper order, source age, liquidity and slippage estimates |
| `RiskLimits` / `RiskDecision` | Explicit policy limits and auditable authorization outcome |
| `ExecutionEvent` | Append-only paper-order lifecycle event; paper mode is enforced by the schema |
| `RiskCheckRequestV1` / `RiskCheckResponseV1` | Compact Python/Rust serialization contract for the existing Rust validator |

## Compatibility

- New optional fields may be introduced only with an explicit compatibility review.
- Renaming or changing a field's meaning requires a new contract version.
- Never reuse version 1 with incompatible field names, units, enum values, or timestamp semantics.
- Every persisted event and replay fixture records its schema version.
- The shared JSON fixtures in `contracts/v1/fixtures/` are validated by Python and deserialized/serialized by Rust tests.

## Security and execution

MVP order intents are paper-only. `ExecutionEvent.paper_mode` is a literal true field; no contract provides private-key, signer, transaction construction, or broadcast fields. Strategy output is not authorization. Every proposal must pass the independent Rust risk engine before paper execution.


## Risk gate contract version 2

The V1 risk contract remains readable for compatibility but is not sufficient for the MVP policy. V2 request and response models live alongside V1 and carry a separate schema version. V2 includes projected total exposure, current daily loss, current drawdown, pool liquidity, pause state, and all policy limits. Python reference tests and Rust tests share the same request/response JSON fixtures under `contracts/v2/fixtures/`.

V2 validation rejects invalid/non-finite values and invalid limit configuration before evaluating policy. Rejection priority is deterministic: invalid input/configuration, manual pause, stale market data, order limit, per-asset exposure, total exposure, daily loss, drawdown, pool liquidity, and slippage.


V2 also models current versus projected asset and total exposure. A `reduce_only` intent is valid only when it strictly lowers at least one exposure and increases neither. Such an exit remains eligible during a trading pause or daily-loss/drawdown stop, but it must still pass freshness, order-size, liquidity, and slippage constraints. This allows risk reduction without reopening new exposure.
