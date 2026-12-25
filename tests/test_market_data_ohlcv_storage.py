from __future__ import annotations

from hashlib import sha256
from uuid import NAMESPACE_URL, uuid5

import pytest

from core.contracts.v1 import OhlcvCandle
from core.market_data.provider import OhlcvBatch
from core.storage.sqlite import MarketDataStore, StorageError

POOL = "0x0000000000000000000000000000000000000011"
BASE = "0x0000000000000000000000000000000000000022"
USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bdA02913"


def make_batch(
    *,
    fetched_at_ms: int = 1_800_000_123_000,
    raw: str = '{"source":"fixture","rows":2}',
) -> OhlcvBatch:
    candles = tuple(
        OhlcvCandle(
            candle_id=uuid5(NAMESPACE_URL, f"fixture-minute-{timestamp}"),
            chain_id=8453,
            pool_address=POOL,
            base_token_address=BASE,
            quote_token_address=USDC,
            timeframe="minute",
            aggregate=1,
            interval_seconds=60,
            bucket_start_ms=timestamp,
            open_quote_per_base="1.20",
            high_quote_per_base="1.30",
            low_quote_per_base="1.10",
            close_quote_per_base="1.25",
            volume_quote="1000.50",
            source="geckoterminal",
            fetched_at_ms=fetched_at_ms,
        )
        for timestamp in (1_800_000_000_000, 1_800_000_060_000)
    )
    return OhlcvBatch(
        chain_id=8453,
        pool_address=POOL,
        base_token_address=BASE,
        quote_token_address=USDC,
        timeframe="minute",
        aggregate=1,
        fetched_at_ms=fetched_at_ms,
        candles=candles,
        raw_payload_json=raw,
        raw_payload_sha256=sha256(raw.encode("utf-8")).hexdigest(),
    )


def test_sqlite_persists_ohlcv_batches_and_candles(tmp_path) -> None:
    batch = make_batch()
    with MarketDataStore(tmp_path / "market.sqlite3") as store:
        assert store.insert_ohlcv_batch(batch) is True
        assert store.count_ohlcv_batches() == 1
        candles = store.latest_candles_for_pool(
            chain_id=8453,
            pool_address=POOL,
            timeframe="minute",
            aggregate=1,
            as_of_ms=1_800_000_120_000,
        )
        assert len(candles) == 2
        assert candles[0].bucket_start_ms == 1_800_000_000_000
        assert candles[1].close_quote_per_base == "1.25"


def test_sqlite_ohlcv_batch_insert_is_idempotent(tmp_path) -> None:
    batch = make_batch()
    with MarketDataStore(tmp_path / "market.sqlite3") as store:
        assert store.insert_ohlcv_batch(batch) is True
        assert store.insert_ohlcv_batch(batch) is False
        assert store.count_ohlcv_batches() == 1


def test_sqlite_only_returns_fully_closed_candles(tmp_path) -> None:
    batch = make_batch()
    with MarketDataStore(tmp_path / "market.sqlite3") as store:
        store.insert_ohlcv_batch(batch)
        candles = store.latest_candles_for_pool(
            chain_id=8453,
            pool_address=POOL,
            timeframe="minute",
            aggregate=1,
            as_of_ms=1_800_000_090_000,
        )
        assert len(candles) == 1
        assert candles[0].bucket_start_ms == 1_800_000_000_000


def test_sqlite_preserves_new_candle_snapshots_without_overwriting_old_batch(tmp_path) -> None:
    first = make_batch(fetched_at_ms=1_800_000_123_000)
    second = make_batch(
        fetched_at_ms=1_800_000_183_000,
        raw='{"source":"fixture","rows":2,"revision":2}',
    )
    with MarketDataStore(tmp_path / "market.sqlite3") as store:
        assert store.insert_ohlcv_batch(first) is True
        assert store.insert_ohlcv_batch(second) is True
        assert store.count_ohlcv_batches() == 2
        latest = store.latest_candles_for_pool(
            chain_id=8453,
            pool_address=POOL,
            timeframe="minute",
            aggregate=1,
            as_of_ms=1_800_000_200_000,
        )
        assert len(latest) == 2


def test_sqlite_rejects_ohlcv_batch_with_invalid_payload_digest(tmp_path) -> None:
    batch = make_batch()
    invalid = OhlcvBatch(
        chain_id=batch.chain_id,
        pool_address=batch.pool_address,
        base_token_address=batch.base_token_address,
        quote_token_address=batch.quote_token_address,
        timeframe=batch.timeframe,
        aggregate=batch.aggregate,
        fetched_at_ms=batch.fetched_at_ms,
        candles=batch.candles,
        raw_payload_json=batch.raw_payload_json,
        raw_payload_sha256="0" * 64,
    )
    with MarketDataStore(tmp_path / "market.sqlite3") as store:
        with pytest.raises(StorageError, match="digest"):
            store.insert_ohlcv_batch(invalid)
