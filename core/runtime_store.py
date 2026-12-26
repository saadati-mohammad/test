"""Runtime database for operator state, encrypted settings, market history and paper events."""

from __future__ import annotations

import hashlib
import json
import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any
from uuid import NAMESPACE_URL, uuid5


class RuntimeStoreError(RuntimeError):
    """Runtime database operation failed."""


class RuntimeStore:
    """SQLite for local development and PostgreSQL for hosted deployment."""

    def __init__(self, database_url: str) -> None:
        if not database_url:
            raise ValueError("DATABASE_URL is required")
        self.database_url = database_url
        self.is_postgres = database_url.startswith(("postgres://", "postgresql://"))
        if not self.is_postgres and not database_url.startswith("sqlite:///"):
            raise ValueError("DATABASE_URL must use PostgreSQL or SQLite")
        if not self.is_postgres:
            self.sqlite_path = database_url.removeprefix("sqlite:///")
            if self.sqlite_path != ":memory:":
                Path(self.sqlite_path).parent.mkdir(parents=True, exist_ok=True)
        self._initialize()

    def _sql(self, statement: str) -> str:
        return statement if self.is_postgres else statement.replace("%s", "?")

    @contextmanager
    def _connection(self) -> Iterator[Any]:
        conn: Any
        if self.is_postgres:
            import psycopg
            from psycopg.rows import dict_row

            url = self.database_url.replace("postgres://", "postgresql://", 1)
            try:
                with psycopg.connect(url, row_factory=dict_row, connect_timeout=8) as conn:
                    yield conn
            except psycopg.Error as exc:
                raise RuntimeStoreError("PostgreSQL operation failed") from exc
        else:
            conn = sqlite3.connect(self.sqlite_path, timeout=8.0, isolation_level=None)
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA foreign_keys = ON")
            conn.execute("PRAGMA busy_timeout = 8000")
            conn.execute("PRAGMA journal_mode = WAL")
            try:
                conn.execute("BEGIN IMMEDIATE")
                yield conn
                conn.commit()
            except Exception:
                conn.rollback()
                raise
            finally:
                conn.close()

    def _initialize(self) -> None:
        statements = [
            """CREATE TABLE IF NOT EXISTS app_admin (
                username TEXT PRIMARY KEY, password_hash TEXT NOT NULL, created_at_ms BIGINT NOT NULL
            )""",
            """CREATE TABLE IF NOT EXISTS app_bootstrap_lock (
                lock_id BIGINT PRIMARY KEY
            )""",
            """CREATE TABLE IF NOT EXISTS app_sessions (
                session_hash TEXT PRIMARY KEY,
                username TEXT NOT NULL REFERENCES app_admin(username) ON DELETE CASCADE,
                csrf_hash TEXT NOT NULL, created_at_ms BIGINT NOT NULL,
                expires_at_ms BIGINT NOT NULL, last_seen_at_ms BIGINT NOT NULL
            )""",
            "CREATE INDEX IF NOT EXISTS idx_app_sessions_expiry ON app_sessions (expires_at_ms)",
            """CREATE TABLE IF NOT EXISTS app_settings (
                setting_key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at_ms BIGINT NOT NULL
            )""",
            """CREATE TABLE IF NOT EXISTS app_secrets (
                secret_name TEXT PRIMARY KEY, encrypted_value TEXT NOT NULL, updated_at_ms BIGINT NOT NULL
            )""",
            """CREATE TABLE IF NOT EXISTS runtime_events (
                event_id TEXT PRIMARY KEY, event_type TEXT NOT NULL, severity TEXT NOT NULL,
                occurred_at_ms BIGINT NOT NULL, payload_json TEXT NOT NULL
            )""",
            "CREATE INDEX IF NOT EXISTS idx_runtime_events_time ON runtime_events (occurred_at_ms DESC)",
            """CREATE TABLE IF NOT EXISTS market_snapshots (
                snapshot_id TEXT PRIMARY KEY, chain_id BIGINT NOT NULL, pool_address TEXT NOT NULL,
                block_number BIGINT NOT NULL, block_timestamp_ms BIGINT NOT NULL,
                fetched_at_ms BIGINT NOT NULL, snapshot_json TEXT NOT NULL
            )""",
            """CREATE TABLE IF NOT EXISTS ohlcv_batches (
                batch_id TEXT PRIMARY KEY, chain_id BIGINT NOT NULL, pool_address TEXT NOT NULL,
                timeframe TEXT NOT NULL, aggregate BIGINT NOT NULL, fetched_at_ms BIGINT NOT NULL,
                raw_payload_json TEXT NOT NULL, raw_payload_sha256 TEXT NOT NULL,
                candle_count BIGINT NOT NULL
            )""",
            """CREATE TABLE IF NOT EXISTS ohlcv_candles (
                snapshot_id TEXT PRIMARY KEY,
                batch_id TEXT NOT NULL REFERENCES ohlcv_batches(batch_id) ON DELETE RESTRICT,
                candle_id TEXT NOT NULL, chain_id BIGINT NOT NULL, pool_address TEXT NOT NULL,
                timeframe TEXT NOT NULL, aggregate BIGINT NOT NULL, bucket_start_ms BIGINT NOT NULL,
                interval_seconds BIGINT NOT NULL, fetched_at_ms BIGINT NOT NULL, candle_json TEXT NOT NULL
            )""",
            """CREATE INDEX IF NOT EXISTS idx_runtime_candles_history
                ON ohlcv_candles
                (chain_id, pool_address, timeframe, aggregate, bucket_start_ms, fetched_at_ms)""",
            """CREATE TABLE IF NOT EXISTS paper_accounts (
                account_id TEXT PRIMARY KEY, quote_currency TEXT NOT NULL, initial_cash_quote TEXT NOT NULL,
                config_hash TEXT NOT NULL, created_at_ms BIGINT NOT NULL
            )""",
            """CREATE TABLE IF NOT EXISTS paper_events (
                account_id TEXT NOT NULL REFERENCES paper_accounts(account_id) ON DELETE RESTRICT,
                sequence BIGINT NOT NULL, occurred_at_ms BIGINT NOT NULL, event_type TEXT NOT NULL,
                payload_json TEXT NOT NULL, previous_hash TEXT NOT NULL, event_hash TEXT NOT NULL,
                PRIMARY KEY (account_id, sequence), UNIQUE (account_id, event_hash)
            )""",
            """CREATE INDEX IF NOT EXISTS idx_runtime_paper_events
                ON paper_events (account_id, occurred_at_ms, sequence)""",
            """CREATE TABLE IF NOT EXISTS live_execution_claims (
                operation_id TEXT PRIMARY KEY, quote_id TEXT NOT NULL, owner TEXT NOT NULL,
                wallet_address TEXT NOT NULL, operation TEXT NOT NULL, state TEXT NOT NULL,
                transaction_hash TEXT, created_at_ms BIGINT NOT NULL, updated_at_ms BIGINT NOT NULL
            )""",
            "CREATE INDEX IF NOT EXISTS idx_live_execution_quote ON live_execution_claims (quote_id)",
            """CREATE TABLE IF NOT EXISTS live_wallet_locks (
                wallet_address TEXT PRIMARY KEY, operation_id TEXT NOT NULL UNIQUE,
                acquired_at_ms BIGINT NOT NULL
            )""",
        ]
        with self._connection() as conn:
            for statement in statements:
                conn.execute(self._sql(statement))
            conn.execute(
                self._sql("INSERT INTO app_bootstrap_lock (lock_id) VALUES (1) ON CONFLICT(lock_id) DO NOTHING")
            )
            if self.is_postgres:
                conn.execute(
                    """CREATE OR REPLACE FUNCTION reject_paper_mutation() RETURNS trigger AS $$
                    BEGIN RAISE EXCEPTION 'paper ledger is append-only'; END;
                    $$ LANGUAGE plpgsql"""
                )
                for table in ("paper_events", "paper_accounts"):
                    trigger = f"trg_{table}_immutable"
                    conn.execute(f"DROP TRIGGER IF EXISTS {trigger} ON {table}")
                    conn.execute(
                        f"CREATE TRIGGER {trigger} BEFORE UPDATE OR DELETE ON {table} "
                        "FOR EACH ROW EXECUTE FUNCTION reject_paper_mutation()"
                    )
            else:
                conn.execute(
                    """CREATE TRIGGER IF NOT EXISTS paper_events_no_update
                    BEFORE UPDATE ON paper_events BEGIN
                    SELECT RAISE(ABORT, 'paper events are append-only'); END"""
                )
                conn.execute(
                    """CREATE TRIGGER IF NOT EXISTS paper_events_no_delete
                    BEFORE DELETE ON paper_events BEGIN
                    SELECT RAISE(ABORT, 'paper events are append-only'); END"""
                )
                conn.execute(
                    """CREATE TRIGGER IF NOT EXISTS paper_accounts_no_update
                    BEFORE UPDATE ON paper_accounts BEGIN
                    SELECT RAISE(ABORT, 'paper accounts are immutable'); END"""
                )
                conn.execute(
                    """CREATE TRIGGER IF NOT EXISTS paper_accounts_no_delete
                    BEFORE DELETE ON paper_accounts BEGIN
                    SELECT RAISE(ABORT, 'paper accounts are immutable'); END"""
                )

    def ping(self) -> bool:
        with self._connection() as conn:
            row = conn.execute(self._sql("SELECT 1 AS ok")).fetchone()
            return int(row["ok"]) == 1

    def admin_exists(self) -> bool:
        with self._connection() as conn:
            return conn.execute(self._sql("SELECT username FROM app_admin LIMIT 1")).fetchone() is not None

    def create_admin(self, username: str, password_hash: str, created_at_ms: int) -> None:
        try:
            with self._connection() as conn:
                lock_suffix = " FOR UPDATE" if self.is_postgres else ""
                conn.execute(
                    self._sql("SELECT lock_id FROM app_bootstrap_lock WHERE lock_id = 1" + lock_suffix)
                ).fetchone()
                if conn.execute(self._sql("SELECT username FROM app_admin LIMIT 1")).fetchone():
                    raise RuntimeStoreError("admin account has already been initialized")
                conn.execute(
                    self._sql(
                        "INSERT INTO app_admin (username, password_hash, created_at_ms) "
                        "VALUES (%s, %s, %s)"
                    ),
                    (username, password_hash, created_at_ms),
                )
        except RuntimeStoreError:
            raise
        except Exception as exc:
            raise RuntimeStoreError("admin account already exists or could not be created") from exc

    def get_admin(self, username: str) -> dict[str, Any] | None:
        with self._connection() as conn:
            row = conn.execute(
                self._sql("SELECT username, password_hash, created_at_ms FROM app_admin WHERE username = %s"),
                (username,),
            ).fetchone()
            return dict(row) if row is not None else None

    def create_session(
        self, *, session_hash: str, username: str, csrf_hash: str,
        created_at_ms: int, expires_at_ms: int,
    ) -> None:
        with self._connection() as conn:
            conn.execute(
                self._sql(
                    "INSERT INTO app_sessions "
                    "(session_hash, username, csrf_hash, created_at_ms, expires_at_ms, last_seen_at_ms) "
                    "VALUES (%s, %s, %s, %s, %s, %s)"
                ),
                (session_hash, username, csrf_hash, created_at_ms, expires_at_ms, created_at_ms),
            )

    def get_session(self, session_hash: str, now_ms: int) -> dict[str, Any] | None:
        with self._connection() as conn:
            row = conn.execute(
                self._sql(
                    "SELECT session_hash, username, csrf_hash, expires_at_ms FROM app_sessions "
                    "WHERE session_hash = %s AND expires_at_ms > %s"
                ),
                (session_hash, now_ms),
            ).fetchone()
            if row is None:
                return None
            conn.execute(
                self._sql("UPDATE app_sessions SET last_seen_at_ms = %s WHERE session_hash = %s"),
                (now_ms, session_hash),
            )
            return dict(row)

    def delete_session(self, session_hash: str) -> None:
        with self._connection() as conn:
            conn.execute(self._sql("DELETE FROM app_sessions WHERE session_hash = %s"), (session_hash,))

    def delete_expired_sessions(self, now_ms: int) -> int:
        with self._connection() as conn:
            cursor = conn.execute(
                self._sql("DELETE FROM app_sessions WHERE expires_at_ms <= %s"), (now_ms,)
            )
            return int(cursor.rowcount)

    def get_setting(self, key: str) -> Any | None:
        with self._connection() as conn:
            row = conn.execute(
                self._sql("SELECT value_json FROM app_settings WHERE setting_key = %s"), (key,)
            ).fetchone()
            return json.loads(row["value_json"]) if row else None

    def put_setting(self, key: str, value: Any, updated_at_ms: int) -> None:
        serialized = json.dumps(
            value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False
        )
        with self._connection() as conn:
            conn.execute(
                self._sql(
                    "INSERT INTO app_settings (setting_key, value_json, updated_at_ms) "
                    "VALUES (%s, %s, %s) ON CONFLICT(setting_key) DO UPDATE SET "
                    "value_json = excluded.value_json, updated_at_ms = excluded.updated_at_ms"
                ),
                (key, serialized, updated_at_ms),
            )

    def secret_names(self) -> set[str]:
        with self._connection() as conn:
            rows = conn.execute(self._sql("SELECT secret_name FROM app_secrets")).fetchall()
            return {str(row["secret_name"]) for row in rows}

    def put_secret(self, name: str, encrypted_value: str, updated_at_ms: int) -> None:
        with self._connection() as conn:
            conn.execute(
                self._sql(
                    "INSERT INTO app_secrets (secret_name, encrypted_value, updated_at_ms) "
                    "VALUES (%s, %s, %s) ON CONFLICT(secret_name) DO UPDATE SET "
                    "encrypted_value = excluded.encrypted_value, updated_at_ms = excluded.updated_at_ms"
                ),
                (name, encrypted_value, updated_at_ms),
            )

    def get_secret(self, name: str) -> str | None:
        with self._connection() as conn:
            row = conn.execute(
                self._sql("SELECT encrypted_value FROM app_secrets WHERE secret_name = %s"),
                (name,),
            ).fetchone()
            return str(row["encrypted_value"]) if row else None

    def delete_secret(self, name: str) -> None:
        with self._connection() as conn:
            conn.execute(self._sql("DELETE FROM app_secrets WHERE secret_name = %s"), (name,))

    def insert_event(
        self, *, event_id: str, event_type: str, severity: str,
        occurred_at_ms: int, payload: dict[str, Any],
    ) -> None:
        payload_json = json.dumps(
            payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False
        )
        with self._connection() as conn:
            conn.execute(
                self._sql(
                    "INSERT INTO runtime_events "
                    "(event_id, event_type, severity, occurred_at_ms, payload_json) "
                    "VALUES (%s, %s, %s, %s, %s) ON CONFLICT(event_id) DO NOTHING"
                ),
                (event_id, event_type, severity, occurred_at_ms, payload_json),
            )

    def latest_events(self, limit: int = 50) -> list[dict[str, Any]]:
        if not 1 <= limit <= 500:
            raise ValueError("limit must be between 1 and 500")
        with self._connection() as conn:
            rows = conn.execute(
                self._sql(
                    "SELECT event_id, event_type, severity, occurred_at_ms, payload_json "
                    "FROM runtime_events ORDER BY occurred_at_ms DESC, event_id DESC LIMIT %s"
                ),
                (limit,),
            ).fetchall()
        return [
            {
                "event_id": row["event_id"], "event_type": row["event_type"],
                "severity": row["severity"], "occurred_at_ms": int(row["occurred_at_ms"]),
                "payload": json.loads(row["payload_json"]),
            }
            for row in rows
        ]

    def claim_live_execution(
        self,
        *,
        operation_id: str,
        quote_id: str,
        owner: str,
        wallet_address: str,
        operation: str,
        created_at_ms: int,
    ) -> bool:
        """Atomically claim a wallet and operation; only proven pre-sign aborts are retryable."""
        wallet = wallet_address.lower() if isinstance(wallet_address, str) else ""
        if (
            not operation_id
            or len(operation_id) > 256
            or not quote_id
            or len(quote_id) > 128
            or not owner
            or len(owner) > 128
            or len(wallet) != 42
            or not wallet.startswith("0x")
            or any(char not in "0123456789abcdef" for char in wallet[2:])
            or operation not in {"swap", "signal", "approval"}
            or type(created_at_ms) is not int
            or created_at_ms <= 0
        ):
            raise ValueError("live execution claim metadata is invalid")
        with self._connection() as conn:
            lock = conn.execute(
                self._sql(
                    "INSERT INTO live_wallet_locks (wallet_address, operation_id, acquired_at_ms) "
                    "VALUES (%s, %s, %s) ON CONFLICT(wallet_address) DO NOTHING"
                ),
                (wallet, operation_id, created_at_ms),
            )
            if lock.rowcount != 1:
                return False
            cursor = conn.execute(
                self._sql(
                    "INSERT INTO live_execution_claims "
                    "(operation_id, quote_id, owner, wallet_address, operation, state, "
                    "transaction_hash, created_at_ms, updated_at_ms) "
                    "VALUES (%s, %s, %s, %s, %s, 'claimed', NULL, %s, %s) "
                    "ON CONFLICT(operation_id) DO UPDATE SET "
                    "quote_id = excluded.quote_id, owner = excluded.owner, "
                    "wallet_address = excluded.wallet_address, operation = excluded.operation, "
                    "state = 'claimed', transaction_hash = NULL, "
                    "updated_at_ms = excluded.updated_at_ms "
                    "WHERE live_execution_claims.state = 'aborted'"
                ),
                (
                    operation_id, quote_id, owner, wallet, operation,
                    created_at_ms, created_at_ms,
                ),
            )
            if cursor.rowcount != 1:
                conn.execute(
                    self._sql(
                        "DELETE FROM live_wallet_locks WHERE wallet_address = %s AND operation_id = %s"
                    ),
                    (wallet, operation_id),
                )
                return False
            return True

    def update_live_execution(
        self,
        *,
        operation_id: str,
        state: str,
        transaction_hash: str | None,
        updated_at_ms: int,
    ) -> None:
        """Persist a transaction hash and enforce monotonic state transitions."""
        transitions = {
            "broadcast_pending": ("claimed",),
            "submitted": ("broadcast_pending",),
            "confirmed": ("submitted", "broadcast_pending", "reconciliation_required"),
            "reverted": ("submitted", "broadcast_pending", "reconciliation_required"),
            "reconciliation_required": ("broadcast_pending", "submitted"),
            "already_sufficient": ("claimed",),
            "aborted": ("claimed",),
        }
        if (
            not operation_id
            or state not in transitions
            or type(updated_at_ms) is not int
            or updated_at_ms <= 0
        ):
            raise ValueError("live execution update is invalid")
        if transaction_hash is not None and (
            len(transaction_hash) != 66
            or not transaction_hash.startswith("0x")
            or any(char not in "0123456789abcdefABCDEF" for char in transaction_hash[2:])
        ):
            raise ValueError("transaction hash must be a 32-byte hex hash")
        allowed = transitions[state]
        placeholders = ", ".join(["%s"] * len(allowed))
        statement = (
            "UPDATE live_execution_claims SET state = %s, transaction_hash = %s, "
            f"updated_at_ms = %s WHERE operation_id = %s AND state IN ({placeholders}) "
            "AND (transaction_hash IS NULL OR transaction_hash = %s)"
        )
        with self._connection() as conn:
            cursor = conn.execute(
                self._sql(statement),
                (
                    state, transaction_hash, updated_at_ms, operation_id,
                    *allowed, transaction_hash,
                ),
            )
            if cursor.rowcount != 1:
                raise RuntimeStoreError("live execution claim is missing or state transition is invalid")
            if state in {"confirmed", "reverted", "already_sufficient", "aborted"}:
                conn.execute(
                    self._sql("DELETE FROM live_wallet_locks WHERE operation_id = %s"),
                    (operation_id,),
                )

    def live_execution(self, operation_id: str) -> dict[str, Any] | None:
        with self._connection() as conn:
            row = conn.execute(
                self._sql(
                    "SELECT operation_id, quote_id, owner, wallet_address, operation, state, transaction_hash, "
                    "created_at_ms, updated_at_ms FROM live_execution_claims "
                    "WHERE operation_id = %s"
                ),
                (operation_id,),
            ).fetchone()
        return dict(row) if row is not None else None

    def live_executions(self, limit: int = 50, *, unresolved_only: bool = True) -> list[dict[str, Any]]:
        if not 1 <= limit <= 200:
            raise ValueError("limit must be between 1 and 200")
        where = (
            "WHERE state IN ('claimed', 'broadcast_pending', 'submitted', 'reconciliation_required')"
            if unresolved_only else ""
        )
        with self._connection() as conn:
            rows = conn.execute(
                self._sql(
                    "SELECT operation_id, quote_id, owner, wallet_address, operation, state, "
                    "transaction_hash, created_at_ms, updated_at_ms "
                    f"FROM live_execution_claims {where} "
                    "ORDER BY updated_at_ms DESC, operation_id DESC LIMIT %s"
                ),
                (limit,),
            ).fetchall()
        return [dict(row) for row in rows]

    def save_snapshot(self, snapshot: dict[str, Any]) -> None:
        snapshot_id = str(uuid5(NAMESPACE_URL, json.dumps(snapshot, sort_keys=True)))
        with self._connection() as conn:
            conn.execute(
                self._sql(
                    "INSERT INTO market_snapshots "
                    "(snapshot_id, chain_id, pool_address, block_number, block_timestamp_ms, fetched_at_ms, snapshot_json) "
                    "VALUES (%s, %s, %s, %s, %s, %s, %s) ON CONFLICT(snapshot_id) DO NOTHING"
                ),
                (
                    snapshot_id, int(snapshot["chain_id"]), str(snapshot["pool_address"]).lower(),
                    int(snapshot["block_number"]), int(snapshot["block_timestamp_ms"]),
                    int(snapshot["fetched_at_ms"]),
                    json.dumps(snapshot, sort_keys=True, separators=(",", ":")),
                ),
            )

    def latest_snapshot(self, pool_address: str) -> dict[str, Any] | None:
        with self._connection() as conn:
            row = conn.execute(
                self._sql(
                    "SELECT snapshot_json FROM market_snapshots WHERE pool_address = %s "
                    "ORDER BY fetched_at_ms DESC LIMIT 1"
                ),
                (pool_address.lower(),),
            ).fetchone()
            return json.loads(row["snapshot_json"]) if row else None

    def store_ohlcv_batch(self, batch: Any) -> bool:
        digest = hashlib.sha256(batch.raw_payload_json.encode("utf-8")).hexdigest()
        if digest != batch.raw_payload_sha256.lower() or not batch.candles:
            raise RuntimeStoreError("OHLCV batch payload digest or candles are invalid")
        batch_id = str(uuid5(
            NAMESPACE_URL,
            f"{batch.chain_id}:{batch.pool_address.lower()}:{batch.timeframe}:"
            f"{batch.aggregate}:{batch.fetched_at_ms}:{digest}",
        ))
        with self._connection() as conn:
            cursor = conn.execute(
                self._sql(
                    "INSERT INTO ohlcv_batches "
                    "(batch_id, chain_id, pool_address, timeframe, aggregate, fetched_at_ms, "
                    "raw_payload_json, raw_payload_sha256, candle_count) "
                    "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s) "
                    "ON CONFLICT(batch_id) DO NOTHING"
                ),
                (
                    batch_id, batch.chain_id, batch.pool_address.lower(), batch.timeframe,
                    batch.aggregate, batch.fetched_at_ms, batch.raw_payload_json,
                    digest, len(batch.candles),
                ),
            )
            if cursor.rowcount == 0:
                return False
            for candle in batch.candles:
                snapshot_id = str(uuid5(NAMESPACE_URL, f"{batch_id}:{candle.candle_id}"))
                conn.execute(
                    self._sql(
                        "INSERT INTO ohlcv_candles "
                        "(snapshot_id, batch_id, candle_id, chain_id, pool_address, timeframe, "
                        "aggregate, bucket_start_ms, interval_seconds, fetched_at_ms, candle_json) "
                        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)"
                    ),
                    (
                        snapshot_id, batch_id, str(candle.candle_id), candle.chain_id,
                        batch.pool_address.lower(), candle.timeframe, candle.aggregate,
                        candle.bucket_start_ms, candle.interval_seconds, batch.fetched_at_ms,
                        candle.model_dump_json(),
                    ),
                )
        return True

    def load_closed_candles(
        self, *, chain_id: int, pool_address: str, timeframe: str,
        aggregate: int, as_of_ms: int, limit: int = 1000,
    ) -> list[Any]:
        if not 1 <= limit <= 10000:
            raise ValueError("limit must be between 1 and 10000")
        with self._connection() as conn:
            rows = conn.execute(
                self._sql(
                    "SELECT candle_id, bucket_start_ms, candle_json FROM ohlcv_candles "
                    "WHERE chain_id = %s AND pool_address = %s AND timeframe = %s "
                    "AND aggregate = %s AND bucket_start_ms + interval_seconds * 1000 <= %s "
                    "ORDER BY fetched_at_ms DESC, bucket_start_ms DESC"
                ),
                (chain_id, pool_address.lower(), timeframe, aggregate, as_of_ms),
            ).fetchall()
        latest: dict[int, str] = {}
        for row in rows:
            bucket = int(row["bucket_start_ms"])
            if bucket not in latest:
                latest[bucket] = str(row["candle_json"])
        from core.contracts.v1 import OhlcvCandle

        ordered = [latest[key] for key in sorted(latest.keys())[-limit:]]
        return [OhlcvCandle.model_validate_json(payload) for payload in ordered]

    def create_paper_account(
        self, *, account_id: str, quote_currency: str, initial_cash_quote: str,
        config_hash: str, created_at_ms: int,
    ) -> dict[str, Any]:
        from decimal import Decimal

        cash = Decimal(initial_cash_quote)
        if not cash.is_finite() or cash <= 0 or created_at_ms <= 0:
            raise ValueError("paper account cash and creation time must be positive")
        if not account_id or not quote_currency or len(config_hash) != 64:
            raise ValueError("paper account identity or config hash is invalid")
        currency = quote_currency.upper()
        payload_json = json.dumps(
            {"quote_currency": currency, "initial_cash_quote": format(cash, "f"),
             "config_hash": config_hash.lower()},
            sort_keys=True, separators=(",", ":"),
        )
        previous_hash = "0" * 64
        event_hash = hashlib.sha256(
            f"{account_id}|1|{created_at_ms}|account_opened|{payload_json}|{previous_hash}".encode()
        ).hexdigest()
        with self._connection() as conn:
            conn.execute(
                self._sql(
                    "INSERT INTO paper_accounts "
                    "(account_id, quote_currency, initial_cash_quote, config_hash, created_at_ms) "
                    "VALUES (%s, %s, %s, %s, %s)"
                ),
                (account_id, currency, format(cash, "f"), config_hash.lower(), created_at_ms),
            )
            conn.execute(
                self._sql(
                    "INSERT INTO paper_events "
                    "(account_id, sequence, occurred_at_ms, event_type, payload_json, previous_hash, event_hash) "
                    "VALUES (%s, 1, %s, 'account_opened', %s, %s, %s)"
                ),
                (account_id, created_at_ms, payload_json, previous_hash, event_hash),
            )
        return {
            "account_id": account_id, "sequence": 1, "occurred_at_ms": created_at_ms,
            "event_type": "account_opened", "payload_json": payload_json,
            "previous_hash": previous_hash, "event_hash": event_hash,
        }

    def append_paper_event(
        self, *, account_id: str, occurred_at_ms: int, event_type: str,
        payload: dict[str, Any],
    ) -> dict[str, Any]:
        if not account_id or type(occurred_at_ms) is not int or occurred_at_ms <= 0 or not event_type:
            raise ValueError("invalid paper event metadata")
        payload_json = json.dumps(
            payload, sort_keys=True, separators=(",", ":"), ensure_ascii=True, allow_nan=False
        )
        if len(payload_json.encode("utf-8")) > 1_048_576:
            raise ValueError("paper event payload exceeds 1 MiB")
        with self._connection() as conn:
            lock_suffix = " FOR UPDATE" if self.is_postgres else ""
            latest = conn.execute(
                self._sql(
                    "SELECT sequence, occurred_at_ms, event_hash FROM paper_events "
                    "WHERE account_id = %s ORDER BY sequence DESC LIMIT 1" + lock_suffix
                ),
                (account_id,),
            ).fetchone()
            if latest is None:
                raise RuntimeStoreError("paper account has no genesis event")
            if occurred_at_ms < int(latest["occurred_at_ms"]):
                raise RuntimeStoreError("paper event timestamp cannot move backwards")
            sequence = int(latest["sequence"]) + 1
            previous_hash = str(latest["event_hash"])
            event_hash = hashlib.sha256(
                f"{account_id}|{sequence}|{occurred_at_ms}|{event_type}|{payload_json}|{previous_hash}".encode()
            ).hexdigest()
            conn.execute(
                self._sql(
                    "INSERT INTO paper_events "
                    "(account_id, sequence, occurred_at_ms, event_type, payload_json, previous_hash, event_hash) "
                    "VALUES (%s, %s, %s, %s, %s, %s, %s)"
                ),
                (account_id, sequence, occurred_at_ms, event_type, payload_json, previous_hash, event_hash),
            )
        return {
            "account_id": account_id, "sequence": sequence, "occurred_at_ms": occurred_at_ms,
            "event_type": event_type, "payload_json": payload_json,
            "previous_hash": previous_hash, "event_hash": event_hash,
        }

    def paper_account(self, account_id: str) -> dict[str, Any] | None:
        with self._connection() as conn:
            row = conn.execute(
                self._sql(
                    "SELECT account_id, quote_currency, initial_cash_quote, config_hash, created_at_ms "
                    "FROM paper_accounts WHERE account_id = %s"
                ),
                (account_id,),
            ).fetchone()
            return dict(row) if row else None

    def paper_events(self, account_id: str) -> list[dict[str, Any]]:
        with self._connection() as conn:
            rows = conn.execute(
                self._sql(
                    "SELECT account_id, sequence, occurred_at_ms, event_type, payload_json, "
                    "previous_hash, event_hash FROM paper_events WHERE account_id = %s "
                    "ORDER BY sequence ASC"
                ),
                (account_id,),
            ).fetchall()
            return [dict(row) for row in rows]

    def count_paper_events(self, account_id: str) -> int:
        with self._connection() as conn:
            row = conn.execute(
                self._sql("SELECT COUNT(*) AS count FROM paper_events WHERE account_id = %s"),
                (account_id,),
            ).fetchone()
            return int(row["count"])

    def restore_paper_account(
        self,
        *,
        account: dict[str, Any],
        events: list[dict[str, Any]],
    ) -> None:
        """Restore one verified paper account and its full event chain atomically."""
        required_account = {
            "account_id", "quote_currency", "initial_cash_quote", "config_hash", "created_at_ms"
        }
        if set(account) != required_account or not events:
            raise ValueError("paper restore account metadata or event list is invalid")
        account_id = account["account_id"]
        currency = account["quote_currency"]
        initial_cash = account["initial_cash_quote"]
        config_hash = account["config_hash"]
        created_at_ms = account["created_at_ms"]
        if (
            not isinstance(account_id, str)
            or not account_id
            or not isinstance(currency, str)
            or not currency
            or not isinstance(initial_cash, str)
            or not isinstance(config_hash, str)
            or len(config_hash) != 64
            or any(char not in "0123456789abcdef" for char in config_hash.lower())
            or type(created_at_ms) is not int
            or created_at_ms <= 0
        ):
            raise ValueError("paper restore account metadata is invalid")

        previous_hash = "0" * 64
        prior_timestamp = 0
        for expected_sequence, event in enumerate(events, start=1):
            required_event = {
                "account_id", "sequence", "occurred_at_ms", "event_type",
                "payload_json", "previous_hash", "event_hash",
            }
            if set(event) != required_event:
                raise ValueError("paper restore event has unexpected fields")
            if (
                event["account_id"] != account_id
                or type(event["sequence"]) is not int
                or event["sequence"] != expected_sequence
                or type(event["occurred_at_ms"]) is not int
                or event["occurred_at_ms"] < prior_timestamp
                or not isinstance(event["event_type"], str)
                or not isinstance(event["payload_json"], str)
                or event["previous_hash"] != previous_hash
            ):
                raise ValueError("paper restore event sequence or metadata is invalid")
            try:
                payload = json.loads(event["payload_json"])
            except (TypeError, ValueError) as exc:
                raise ValueError("paper restore event payload is invalid JSON") from exc
            if not isinstance(payload, dict):
                raise ValueError("paper restore event payload must be a JSON object")
            digest = hashlib.sha256(
                (
                    f"{account_id}|{expected_sequence}|{event['occurred_at_ms']}|"
                    f"{event['event_type']}|{event['payload_json']}|{previous_hash}"
                ).encode("utf-8")
            ).hexdigest()
            if event["event_hash"] != digest:
                raise ValueError("paper restore event hash chain is invalid")
            if expected_sequence == 1:
                if (
                    event["event_type"] != "account_opened"
                    or event["occurred_at_ms"] != created_at_ms
                    or payload != {
                        "quote_currency": currency.upper(),
                        "initial_cash_quote": initial_cash,
                        "config_hash": config_hash.lower(),
                    }
                ):
                    raise ValueError("paper restore genesis does not match account metadata")
            previous_hash = digest
            prior_timestamp = event["occurred_at_ms"]

        with self._connection() as conn:
            existing = conn.execute(
                self._sql("SELECT 1 FROM paper_accounts WHERE account_id = %s"),
                (account_id,),
            ).fetchone()
            if existing is not None:
                raise RuntimeStoreError("paper account already exists; restore was not applied")
            orphaned = conn.execute(
                self._sql("SELECT 1 FROM paper_events WHERE account_id = %s LIMIT 1"),
                (account_id,),
            ).fetchone()
            if orphaned is not None:
                raise RuntimeStoreError("orphaned paper events exist; restore was not applied")
            conn.execute(
                self._sql(
                    "INSERT INTO paper_accounts "
                    "(account_id, quote_currency, initial_cash_quote, config_hash, created_at_ms) "
                    "VALUES (%s, %s, %s, %s, %s)"
                ),
                (account_id, currency.upper(), initial_cash, config_hash.lower(), created_at_ms),
            )
            for event in events:
                conn.execute(
                    self._sql(
                        "INSERT INTO paper_events "
                        "(account_id, sequence, occurred_at_ms, event_type, payload_json, "
                        "previous_hash, event_hash) "
                        "VALUES (%s, %s, %s, %s, %s, %s, %s)"
                    ),
                    (
                        event["account_id"], event["sequence"], event["occurred_at_ms"],
                        event["event_type"], event["payload_json"], event["previous_hash"],
                        event["event_hash"],
                    ),
                )

    def close(self) -> None:
        return None
