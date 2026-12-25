# Architecture Decision Log

## ADR-001: Python and Rust responsibilities
**Status:** Accepted for MVP.

Python owns research, strategy orchestration, backtesting, APIs, and analytics. Rust owns deterministic, side-effect-free risk validation. The boundary uses compact versioned contracts. Binding technology will be selected after a small benchmark; no premature FFI commitment.

## ADR-002: Local-first, free-first development
**Status:** Accepted.

Local development, SQLite, in-process coordination, and public/free data sources are preferred until measured requirements justify a hosted or paid alternative. Any paid resource requires explicit owner approval.

## ADR-003: Paper-only MVP
**Status:** Accepted.

No wallet, signer, transaction builder, or broadcast capability is included in MVP. A future live pilot is optional, separately reviewed, and requires explicit approval.

## ADR-004: Modular monolith before distributed services
**Status:** Accepted.

Keep clear module and event boundaries in one deployable application until measured throughput, fault isolation, or security needs justify splitting services.
