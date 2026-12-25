"""SQLite persistence for raw market responses and normalized observations."""

from __future__ import annotations

import hashlib
import json
import sqlite3
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from uuid import NAMESPACE_URL, uuid5

from core.contracts.v1 import MarketObservation, OhlcvCandle
from core.market_data.provider import MarketDataEnvelope, OhlcvBatch
from core.market_data.quality import MarketDataQualityReport

SCHEMA_VERSION = 2


class StorageError(RuntimeError):
    """Raised when the SQLite data store cannot safely operate."""


@dataclass(frozen=True, slots=True)
class StoredMarketData:
    observation: MarketObservation
    raw_payload_json: str
    raw_payload_sha256: str
    quality_report: dict[str, Any]
    eligible_for_trading: bool


class MarketDataStore:
    """Single-process SQLite repository with WAL and idempotent inserts."""

    def __init__(self, database_path: str | Path) -> None:
        self.database_path = str(database_path)
        self._connection = sqlite3.connect(
            self.database_path,
            timeout=5.0,
            isolation_level=None,
        )
        self._connection.row_factory = sqlite3.Row
        self._connection.execute("PRAGMA foreign_keys = ON")
        self._connection.execute("PRAGMA busy_timeout = 5000")
        self._connection.execute("PRAGMA journal_mode = WAL")
        self._initialize()

    def _initialize(self) -> None:
        version = int(self._connection.execute("PRAGMA user_version").fetchone()[0])
        if version > SCHEMA_VERSION:
            raise StorageError(
                f"database schema version {version} is newer than supported {SCHEMA_VERSION}"
            )
        if version == SCHEMA_VERSION:
            return

        try:
            self._connection.executescript(
                """
                BEGIN IMMEDIATE;

                CREATE TABLE IF NOT EXISTS market_observations (
                    observation_id TEXT PRIMARY KEY,
                    chain_id INTEGER NOT NULL CHECK (chain_id > 0),
                    venue_id TEXT NOT NULL,
                    pool_address TEXT NOT NULL,
                    base_token_address TEXT NOT NULL,
                    quote_token_address TEXT NOT NULL,
                    observed_at_ms INTEGER NOT NULL CHECK (observed_at_ms > 0),
                    received_at_ms INTEGER NOT NULL CHECK (received_at_ms > 0),
                    source_name TEXT NOT NULL,
                    observation_json TEXT NOT NULL CHECK (json_valid(observation_json)),
                    raw_payload_json TEXT NOT NULL CHECK (json_valid(raw_payload_json)),
                    raw_payload_sha256 TEXT NOT NULL
                        CHECK (length(raw_payload_sha256) = 64),
                    quality_report_json TEXT NOT NULL CHECK (json_valid(quality_report_json)),
                    eligible_for_trading INTEGER NOT NULL CHECK (eligible_for_trading IN (0, 1))
                );

                CREATE TABLE IF NOT EXISTS ohlcv_batches (
                    batch_id TEXT PRIMARY KEY,
                    chain_id INTEGER NOT NULL CHECK (chain_id > 0),
                    pool_address TEXT NOT NULL,
                    base_token_address TEXT NOT NULL,
                    quote_token_address TEXT NOT NULL,
                    timeframe TEXT NOT NULL CHECK (timeframe IN ('minute', 'hour', 'day')),
                    aggregate INTEGER NOT NULL CHECK (aggregate > 0),
                    fetched_at_ms INTEGER NOT NULL CHECK (fetched_at_ms > 0),
                    raw_payload_json TEXT NOT NULL CHECK (json_valid(raw_payload_json)),
                    raw_payload_sha256 TEXT NOT NULL CHECK (length(raw_payload_sha256) = 64),
                    candle_count INTEGER NOT NULL CHECK (candle_count > 0)
                );

                CREATE TABLE IF NOT EXISTS ohlcv_candles (
                    candle_snapshot_id TEXT PRIMARY KEY,
                    batch_id TEXT NOT NULL REFERENCES ohlcv_batches(batch_id) ON DELETE RESTRICT,
                    candle_id TEXT NOT NULL,
                    chain_id INTEGER NOT NULL CHECK (chain_id > 0),
                    pool_address TEXT NOT NULL,
                    timeframe TEXT NOT NULL CHECK (timeframe IN ('minute', 'hour', 'day')),
                    aggregate INTEGER NOT NULL CHECK (aggregate > 0),
                    bucket_start_ms INTEGER NOT NULL CHECK (bucket_start_ms > 0),
                    interval_seconds INTEGER NOT NULL CHECK (interval_seconds > 0),
                    fetched_at_ms INTEGER NOT NULL CHECK (fetched_at_ms > 0),
                    candle_json TEXT NOT NULL CHECK (json_valid(candle_json)),
                    UNIQUE(batch_id, candle_id)
                );

                CREATE INDEX IF NOT EXISTS idx_ohlcv_candles_history
                    ON ohlcv_candles (
                        chain_id, pool_address, timeframe, aggregate,
                        bucket_start_ms ASC, fetched_at_ms DESC
                    );
                CREATE INDEX IF NOT EXISTS idx_ohlcv_batches_pool_time
                    ON ohlcv_batches (chain_id, pool_address, fetched_at_ms DESC);

                CREATE INDEX IF NOT EXISTS idx_market_observations_pool_time
                    ON market_observations (chain_id, pool_address, received_at_ms DESC);
                CREATE INDEX IF NOT EXISTS idx_market_observations_source_time
                    ON market_observations (source_name, received_at_ms DESC);
                CREATE INDEX IF NOT EXISTS idx_market_observations_tradable
                    ON market_observations (eligible_for_trading, received_at_ms DESC);

                PRAGMA user_version = 2;
                COMMIT;
                """
            )
        except sqlite3.Error as exc:
            self._connection.rollback()
            raise StorageError("failed to initialize market-data SQLite schema") from exc

    def insert(
        self,
        envelope: MarketDataEnvelope,
        quality_report: MarketDataQualityReport,
    ) -> bool:
        observation = envelope.observation
        if quality_report.observation_id != str(observation.observation_id):
            raise StorageError("quality report does not belong to the supplied observation")
        try:
            json.loads(envelope.raw_payload_json)
        except (json.JSONDecodeError, TypeError) as exc:
            raise StorageError("raw provider payload must be valid JSON") from exc
        if len(envelope.raw_payload_sha256) != 64:
            raise StorageError("raw payload digest must be a SHA-256 hex string")

        try:
            cursor = self._connection.execute(
                """
                INSERT INTO market_observations (
                    observation_id, chain_id, venue_id, pool_address,
                    base_token_address, quote_token_address,
                    observed_at_ms, received_at_ms, source_name,
                    observation_json, raw_payload_json, raw_payload_sha256,
                    quality_report_json, eligible_for_trading
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(observation_id) DO NOTHING
                """,
                (
                    str(observation.observation_id),
                    observation.chain_id,
                    observation.venue_id,
                    observation.pool_address.lower(),
                    observation.base_token_address.lower(),
                    observation.quote_token_address.lower(),
                    observation.observed_at_ms,
                    observation.received_at_ms,
                    observation.source,
                    observation.model_dump_json(),
                    envelope.raw_payload_json,
                    envelope.raw_payload_sha256.lower(),
                    json.dumps(quality_report.to_dict(), sort_keys=True, separators=(",", ":")),
                    int(quality_report.eligible_for_trading),
                ),
            )
        except sqlite3.Error as exc:
            raise StorageError("failed to persist market observation") from exc
        return cursor.rowcount == 1

    def latest_for_pool(
        self,
        *,
        chain_id: int,
        pool_address: str,
        limit: int = 100,
    ) -> list[StoredMarketData]:
        if chain_id <= 0:
            raise ValueError("chain_id must be positive")
        if limit < 1 or limit > 10_000:
            raise ValueError("limit must be between 1 and 10000")
        if len(pool_address) != 42 or not pool_address.startswith("0x"):
            raise ValueError("pool_address must be an EVM address")

        rows = self._connection.execute(
            """
            SELECT observation_json, raw_payload_json, raw_payload_sha256,
                   quality_report_json, eligible_for_trading
            FROM market_observations
            WHERE chain_id = ? AND pool_address = ?
            ORDER BY received_at_ms DESC, observation_id DESC
            LIMIT ?
            """,
            (chain_id, pool_address.lower(), limit),
        ).fetchall()

        results: list[StoredMarketData] = []
        for row in rows:
            try:
                observation = MarketObservation.model_validate_json(row["observation_json"])
                quality = json.loads(row["quality_report_json"])
            except (ValueError, json.JSONDecodeError) as exc:
                raise StorageError("stored market-data row failed integrity validation") from exc
            results.append(
                StoredMarketData(
                    observation=observation,
                    raw_payload_json=row["raw_payload_json"],
                    raw_payload_sha256=row["raw_payload_sha256"],
                    quality_report=quality,
                    eligible_for_trading=bool(row["eligible_for_trading"]),
                )
            )
        return results



    def insert_ohlcv_batch(self, batch: OhlcvBatch) -> bool:
        """Append one raw OHLCV response and its normalized candle snapshots.

        A repeated identical batch is idempotent. New provider responses are
        retained as new snapshots so revisions to recently-closed candles do
        not overwrite the exact data used by an earlier backtest.
        """
        if not batch.candles:
            raise StorageError("OHLCV batch must contain at least one candle")
        raw_bytes = batch.raw_payload_json.encode("utf-8")
        digest = hashlib.sha256(raw_bytes).hexdigest()
        if digest != batch.raw_payload_sha256.lower():
            raise StorageError("raw OHLCV payload digest does not match its content")

        expected = {
            "chain_id": batch.chain_id,
            "pool_address": batch.pool_address.lower(),
            "base_token_address": batch.base_token_address.lower(),
            "quote_token_address": batch.quote_token_address.lower(),
            "timeframe": batch.timeframe,
            "aggregate": batch.aggregate,
            "fetched_at_ms": batch.fetched_at_ms,
        }
        seen_ids: set[str] = set()
        for candle in batch.candles:
            actual = {
                "chain_id": candle.chain_id,
                "pool_address": candle.pool_address.lower(),
                "base_token_address": candle.base_token_address.lower(),
                "quote_token_address": candle.quote_token_address.lower(),
                "timeframe": candle.timeframe,
                "aggregate": candle.aggregate,
                "fetched_at_ms": candle.fetched_at_ms,
            }
            if actual != expected:
                raise StorageError("OHLCV candle metadata does not match its batch")
            candle_id = str(candle.candle_id)
            if candle_id in seen_ids:
                raise StorageError("OHLCV batch contains duplicate candle IDs")
            seen_ids.add(candle_id)

        batch_id = str(
            uuid5(
                NAMESPACE_URL,
                f"{batch.chain_id}:{batch.pool_address.lower()}:{batch.timeframe}:"
                f"{batch.aggregate}:{batch.fetched_at_ms}:{digest}",
            )
        )
        try:
            self._connection.execute("BEGIN IMMEDIATE")
            cursor = self._connection.execute(
                """
                INSERT INTO ohlcv_batches (
                    batch_id, chain_id, pool_address, base_token_address,
                    quote_token_address, timeframe, aggregate, fetched_at_ms,
                    raw_payload_json, raw_payload_sha256, candle_count
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(batch_id) DO NOTHING
                """,
                (
                    batch_id,
                    batch.chain_id,
                    batch.pool_address.lower(),
                    batch.base_token_address.lower(),
                    batch.quote_token_address.lower(),
                    batch.timeframe,
                    batch.aggregate,
                    batch.fetched_at_ms,
                    batch.raw_payload_json,
                    digest,
                    len(batch.candles),
                ),
            )
            if cursor.rowcount == 0:
                self._connection.rollback()
                return False

            for candle in batch.candles:
                snapshot_id = str(uuid5(NAMESPACE_URL, f"{batch_id}:{candle.candle_id}"))
                self._connection.execute(
                    """
                    INSERT INTO ohlcv_candles (
                        candle_snapshot_id, batch_id, candle_id, chain_id,
                        pool_address, timeframe, aggregate, bucket_start_ms,
                        interval_seconds, fetched_at_ms, candle_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        snapshot_id,
                        batch_id,
                        str(candle.candle_id),
                        candle.chain_id,
                        candle.pool_address.lower(),
                        candle.timeframe,
                        candle.aggregate,
                        candle.bucket_start_ms,
                        candle.interval_seconds,
                        batch.fetched_at_ms,
                        candle.model_dump_json(),
                    ),
                )
            self._connection.commit()
        except sqlite3.Error as exc:
            self._connection.rollback()
            raise StorageError("failed to persist OHLCV batch") from exc
        return True

    def latest_candles_for_pool(
        self,
        *,
        chain_id: int,
        pool_address: str,
        timeframe: str,
        aggregate: int,
        as_of_ms: int,
        limit: int = 1000,
    ) -> list[OhlcvCandle]:
        """Return the latest version of each fully closed candle, oldest first."""
        if chain_id <= 0 or aggregate <= 0 or as_of_ms <= 0:
            raise ValueError("chain_id, aggregate, and as_of_ms must be positive")
        if timeframe not in {"minute", "hour", "day"}:
            raise ValueError("unsupported OHLCV timeframe")
        if len(pool_address) != 42 or not pool_address.startswith("0x"):
            raise ValueError("pool_address must be an EVM address")
        if not 1 <= limit <= 10_000:
            raise ValueError("limit must be between 1 and 10000")

        rows = self._connection.execute(
            """
            SELECT candle_json
            FROM (
                SELECT
                    candle_json,
                    bucket_start_ms,
                    ROW_NUMBER() OVER (
                        PARTITION BY candle_id
                        ORDER BY fetched_at_ms DESC, candle_snapshot_id DESC
                    ) AS version_rank
                FROM ohlcv_candles
                WHERE chain_id = ?
                  AND pool_address = ?
                  AND timeframe = ?
                  AND aggregate = ?
                  AND bucket_start_ms + interval_seconds * 1000 <= ?
            )
            WHERE version_rank = 1
            ORDER BY bucket_start_ms DESC
            LIMIT ?
            """,
            (
                chain_id,
                pool_address.lower(),
                timeframe,
                aggregate,
                as_of_ms,
                limit,
            ),
        ).fetchall()

        candles: list[OhlcvCandle] = []
        for row in rows:
            try:
                candles.append(OhlcvCandle.model_validate_json(row["candle_json"]))
            except ValueError as exc:
                raise StorageError("stored OHLCV candle failed integrity validation") from exc
        candles.sort(key=lambda candle: candle.bucket_start_ms)
        return candles

    def count_ohlcv_batches(self) -> int:
        row = self._connection.execute(
            "SELECT COUNT(*) AS count FROM ohlcv_batches"
        ).fetchone()
        return int(row["count"])

    def count(self) -> int:
        row = self._connection.execute(
            "SELECT COUNT(*) AS count FROM market_observations"
        ).fetchone()
        return int(row["count"])

    def close(self) -> None:
        self._connection.close()

    def __enter__(self) -> MarketDataStore:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()
