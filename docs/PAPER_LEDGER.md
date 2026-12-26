# Paper portfolio ledger

The virtual portfolio uses an append-only event stream in the shared RuntimeStore. Local development uses SQLite; the hosted API/Worker topology uses PostgreSQL. Each account has a SHA-256 hash chain. The genesis event records quote currency, initial cash and a configuration digest. Every later event includes a monotonic sequence, timestamp, canonical JSON payload, previous event hash and computed event hash. Database triggers prevent UPDATE and DELETE on both account metadata and event history.

A simulated fill must reference a preceding Risk V2 request/response pair with a matching request ID and side. The fill cannot exceed the approved quote notional; a single approval can authorize only one fill. The ledger validates cash sufficiency, position inventory, price/quantity/notional arithmetic, fees and gas. Replay verifies the entire chain and rebuilds cash, inventory, cost basis, realized PnL, costs and latest mark.

## Export and restore

`python -m scripts.export_paper_ledger` verifies a full account replay, then writes a checksummed, non-overwriting JSON export with owner-only file permissions. `python -m scripts.restore_paper_ledger` validates the envelope checksum, event hash chain and accounting semantics in a disposable SQLite database before transactionally restoring into an empty target store.

This export covers one Paper account and its events only. It excludes market-data batches, RuntimeSettings, sessions, database roles, encrypted RPC/wallet secrets and `APP_ENCRYPTION_KEY`. It is not a full PostgreSQL backup or disaster-recovery strategy. Protect the file outside ephemeral container filesystems and separately back up the database and encryption key.

Hash chaining provides tamper evidence; it does not protect against a privileged administrator who can rewrite the database and recompute the entire chain. Backups and OS-level/database access protection remain required.
