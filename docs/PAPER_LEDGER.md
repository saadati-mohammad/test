# Paper portfolio ledger

The virtual portfolio uses an append-only SQLite event stream with a SHA-256 hash chain per account. The genesis event records quote currency, initial cash and a configuration digest. Every later event includes a monotonic sequence, timestamp, canonical JSON payload, previous event hash and computed event hash. SQLite triggers prevent UPDATE and DELETE on both account metadata and event history.

A simulated fill must reference a preceding Risk V2 request/response pair with a matching request ID and side. The fill cannot exceed the approved quote notional; a single approval can authorize only one fill. The ledger validates cash sufficiency, position inventory, price/quantity/notional arithmetic, fees and gas. Replay verifies the entire chain and rebuilds cash, inventory, cost basis, realized PnL, costs and latest mark.

This is local virtual accounting only. Hash chaining provides tamper evidence; it does not protect against a privileged administrator who can rewrite the database and recompute the entire chain. Backups and OS-level file protection remain required.
