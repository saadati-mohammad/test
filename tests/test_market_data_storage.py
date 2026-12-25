import json
from hashlib import sha256

import pytest

from core.contracts.v1 import MarketObservation
from core.market_data.provider import MarketDataEnvelope
from core.market_data.quality import MarketDataQualityGate
from core.storage.sqlite import MarketDataStore, StorageError

ADDRESS_A = "0x0000000000000000000000000000000000000001"
ADDRESS_B = "0x0000000000000000000000000000000000000002"
USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"


def make_envelope(observation_id: str, received_at_ms: int) -> MarketDataEnvelope:
    observation = MarketObservation(
        observation_id=observation_id,
        chain_id=8453,
        venue_id="fixture-dex",
        pool_address=ADDRESS_A,
        base_token_address=ADDRESS_A,
        quote_token_address=USDC,
        observed_at_ms=received_at_ms,
        received_at_ms=received_at_ms,
        source_timestamp_ms=received_at_ms,
        price_quote_per_base="1.25",
        volume_24h_usd="1000000",
        liquidity_quote="250000",
        liquidity_usd="500000",
        source="fixture",
    )
    raw = json.dumps({"fixture": "market-data", "received_at_ms": received_at_ms})
    return MarketDataEnvelope(
        observation=observation,
        raw_payload_json=raw,
        raw_payload_sha256=sha256(raw.encode("utf-8")).hexdigest(),
    )


def test_sqlite_round_trip_preserves_raw_payload_and_quality(tmp_path) -> None:
    envelope = make_envelope("00000000-0000-4000-8000-000000000001", 1000)
    gate = MarketDataQualityGate(clock_ms=lambda: 1000)
    report = gate.evaluate(envelope.observation)

    with MarketDataStore(tmp_path / "market.sqlite3") as store:
        assert store.insert(envelope, report) is True
        assert store.count() == 1
        rows = store.latest_for_pool(chain_id=8453, pool_address=ADDRESS_A)
        assert len(rows) == 1
        assert rows[0].observation.observation_id == envelope.observation.observation_id
        assert rows[0].raw_payload_json == envelope.raw_payload_json
        assert rows[0].raw_payload_sha256 == envelope.raw_payload_sha256
        assert rows[0].eligible_for_trading is True
        assert rows[0].quality_report["eligible_for_trading"] is True


def test_sqlite_insert_is_idempotent_by_observation_id(tmp_path) -> None:
    envelope = make_envelope("00000000-0000-4000-8000-000000000001", 1000)
    gate = MarketDataQualityGate(clock_ms=lambda: 1000)
    report = gate.evaluate(envelope.observation)

    with MarketDataStore(tmp_path / "market.sqlite3") as store:
        assert store.insert(envelope, report) is True
        assert store.insert(envelope, report) is False
        assert store.count() == 1


def test_sqlite_orders_pool_history_newest_first(tmp_path) -> None:
    first = make_envelope("00000000-0000-4000-8000-000000000001", 1000)
    second = make_envelope("00000000-0000-4000-8000-000000000002", 2000)
    gate = MarketDataQualityGate(clock_ms=lambda: 2000)

    with MarketDataStore(tmp_path / "market.sqlite3") as store:
        assert store.insert(first, gate.evaluate(first.observation))
        assert store.insert(second, gate.evaluate(second.observation))
        rows = store.latest_for_pool(chain_id=8453, pool_address=ADDRESS_A, limit=2)
        assert [row.observation.received_at_ms for row in rows] == [2000, 1000]


def test_sqlite_validates_quality_report_owner(tmp_path) -> None:
    envelope = make_envelope("00000000-0000-4000-8000-000000000001", 1000)
    gate = MarketDataQualityGate(clock_ms=lambda: 1000)
    report = gate.evaluate(envelope.observation)
    wrong = make_envelope("00000000-0000-4000-8000-000000000002", 1000)

    with MarketDataStore(tmp_path / "market.sqlite3") as store:
        assert wrong.observation.observation_id != report.observation_id
        try:
            store.insert(wrong, report)
        except Exception as exc:
            assert "does not belong" in str(exc)
        else:
            raise AssertionError("mismatched quality report must be rejected")
