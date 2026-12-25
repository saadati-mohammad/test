"""SQLite persistence for raw market responses and normalized observations."""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

import json
import sqlite3

from core.contracts.v1 import MarketObservation
from core.market_data.provider import MarketDataEnvelope
from core.market_data.quality import MarketDataQualityReport


SCHEMA_VERSION = 1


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

                CREATE INDEX IF NOT EXISTS idx_market_observations_pool_time
                    ON market_observations (chain_id, pool_address, received_at_ms DESC);
                CREATE INDEX IF NOT EXISTS idx_market_observations_source_time
                    ON market_observations (source_name, received_at_ms DESC);
                CREATE INDEX IF NOT EXISTS idx_market_observations_tradable
                    ON market_observations (eligible_for_trading, received_at_ms DESC);

                PRAGMA user_version = 1;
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
