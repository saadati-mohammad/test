from __future__ import annotations

from collections.abc import Callable
from typing import Any

import httpx
import pytest

from core.market_data.dexscreener import NATIVE_USDC_BASE
from core.market_data.geckoterminal import (
    GeckoTerminalOhlcvAdapter,
    GeckoTerminalPayloadError,
    GeckoTerminalUnavailable,
    UnsupportedGeckoPool,
)

POOL = "0x0000000000000000000000000000000000000011"
BASE_TOKEN = "0x0000000000000000000000000000000000000022"
OTHER_QUOTE = "0x0000000000000000000000000000000000000033"


def payload(
    *,
    base: str = BASE_TOKEN,
    quote: str = NATIVE_USDC_BASE,
    rows: list[list[Any]] | None = None,
) -> dict[str, Any]:
    return {
        "data": {
            "attributes": {
                "ohlcv_list": rows
                if rows is not None
                else [
                    [1_800_000_000, "1.20", "1.30", "1.10", "1.25", "1000.50"],
                    [1_800_000_060, "1.25", "1.35", "1.20", "1.30", "1200.75"],
                ]
            }
        },
        "meta": {
            "base": {"address": base, "symbol": "EX"},
            "quote": {"address": quote, "symbol": "USDC"},
        },
    }


def make_adapter(
    handler: Callable[[httpx.Request], httpx.Response],
    *,
    sleeper: Callable[[float], Any] | None = None,
) -> GeckoTerminalOhlcvAdapter:
    client = httpx.AsyncClient(
        base_url="https://api.geckoterminal.com/api/v2",
        transport=httpx.MockTransport(handler),
    )
    return GeckoTerminalOhlcvAdapter(
        client=client,
        clock_ms=lambda: 1_800_000_123_000,
        sleeper=sleeper or _no_sleep,
        max_requests_per_minute=10,
    )


async def _no_sleep(_: float) -> None:
    return None


@pytest.mark.asyncio
async def test_fetch_candles_normalizes_source_timestamped_quote_ohlcv() -> None:
    async def _handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == f"/api/v2/networks/base/pools/{POOL}/ohlcv/minute"
        assert request.url.params["currency"] == "token"
        assert request.url.params["token"] == "base"
        assert request.headers["Accept"] == "application/json;version=20230203"
        return httpx.Response(200, json=payload())

    adapter = make_adapter(_handler)
    async with adapter._client:
        batch = await adapter.fetch_candles(POOL)

    assert batch.chain_id == 8453
    assert batch.quote_token_address.lower() == NATIVE_USDC_BASE
    assert batch.raw_payload_sha256
    assert batch.raw_payload_json.startswith("{")
    assert len(batch.candles) == 2
    assert batch.candles[0].bucket_start_ms == 1_800_000_000_000
    assert batch.candles[0].open_quote_per_base == "1.20"
    assert batch.candles[1].close_quote_per_base == "1.30"
    assert batch.candles[0].volume_quote == "1000.50"


@pytest.mark.asyncio
async def test_candles_are_sorted_and_duplicate_timestamps_rejected() -> None:
    async def _handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json=payload(
                rows=[
                    [1_800_000_060, "1.25", "1.35", "1.20", "1.30", "1"],
                    [1_800_000_000, "1.20", "1.30", "1.10", "1.25", "1"],
                ]
            ),
        )

    adapter = make_adapter(_handler)
    async with adapter._client:
        batch = await adapter.fetch_candles(POOL)
    assert [c.bucket_start_ms for c in batch.candles] == [
        1_800_000_000_000,
        1_800_000_060_000,
    ]

    async def _duplicate(_: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json=payload(
                rows=[
                    [1_800_000_000, "1.20", "1.30", "1.10", "1.25", "1"],
                    [1_800_000_000, "1.20", "1.30", "1.10", "1.25", "1"],
                ]
            ),
        )

    adapter = make_adapter(_duplicate)
    async with adapter._client:
        with pytest.raises(GeckoTerminalPayloadError, match="duplicate"):
            await adapter.fetch_candles(POOL)


@pytest.mark.asyncio
async def test_quote_token_allowlist_and_ohlc_envelope_are_enforced() -> None:
    async def _wrong_quote(_: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=payload(quote=OTHER_QUOTE))

    adapter = make_adapter(_wrong_quote)
    async with adapter._client:
        with pytest.raises(UnsupportedGeckoPool):
            await adapter.fetch_candles(POOL)

    async def _bad_ohlc(_: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json=payload(rows=[[1_800_000_000, "1.20", "1.19", "1.10", "1.25", "1"]]),
        )

    adapter = make_adapter(_bad_ohlc)
    async with adapter._client:
        with pytest.raises(GeckoTerminalPayloadError, match="high"):
            await adapter.fetch_candles(POOL)


@pytest.mark.asyncio
async def test_retries_rate_limit_and_does_not_retry_not_found() -> None:
    calls = 0

    async def _rate_limited(_: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        if calls == 1:
            return httpx.Response(429, headers={"Retry-After": "0"})
        return httpx.Response(200, json=payload())

    adapter = make_adapter(_rate_limited, sleeper=_no_sleep)
    async with adapter._client:
        batch = await adapter.fetch_candles(POOL)
    assert calls == 2
    assert batch.candles

    calls = 0

    async def _not_found(_: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(404)

    adapter = make_adapter(_not_found)
    async with adapter._client:
        with pytest.raises(GeckoTerminalUnavailable, match="non-retryable HTTP 404"):
            await adapter.fetch_candles(POOL)
    assert calls == 1


@pytest.mark.asyncio
async def test_invalid_request_is_rejected_before_network() -> None:
    async def _handler(_: httpx.Request) -> httpx.Response:
        raise AssertionError("network must not be called for invalid request")

    adapter = make_adapter(_handler)
    async with adapter._client:
        with pytest.raises(ValueError):
            await adapter.fetch_candles(POOL, aggregate=2)
        with pytest.raises(ValueError):
            await adapter.fetch_candles(POOL, limit=1001)


@pytest.mark.asyncio
async def test_fetch_history_uses_decreasing_cursor_and_returns_oldest_first() -> None:
    seen_cursors: list[int | None] = []

    async def _handler(request: httpx.Request) -> httpx.Response:
        cursor = (
            int(request.url.params["before_timestamp"])
            if "before_timestamp" in request.url.params
            else None
        )
        seen_cursors.append(cursor)
        if cursor is None:
            rows = [
                [1_800_000_120, "1.25", "1.35", "1.20", "1.30", "1"],
                [1_800_000_060, "1.20", "1.30", "1.10", "1.25", "1"],
            ]
        else:
            rows = [
                [1_800_000_000, "1.10", "1.20", "1.00", "1.20", "1"],
                [1_799_999_940, "1.00", "1.15", "0.95", "1.10", "1"],
            ]
        return httpx.Response(200, json=payload(rows=rows))

    adapter = make_adapter(_handler)
    async with adapter._client:
        batches = await adapter.fetch_history(POOL, total_limit=4, page_size=2)

    assert len(batches) == 2
    assert seen_cursors == [None, 1_800_000_060]
    assert [
        candle.bucket_start_ms
        for batch in batches
        for candle in batch.candles
    ] == [
        1_799_999_940_000,
        1_800_000_000_000,
        1_800_000_060_000,
        1_800_000_120_000,
    ]


@pytest.mark.asyncio
async def test_fetch_history_rejects_non_decreasing_page_cursor() -> None:
    calls = 0

    async def _handler(_: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(
            200,
            json=payload(rows=[
                [1_800_000_060, "1.25", "1.35", "1.20", "1.30", "1"],
                [1_800_000_000, "1.20", "1.30", "1.10", "1.25", "1"],
            ]),
        )

    adapter = make_adapter(_handler)
    async with adapter._client:
        with pytest.raises(GeckoTerminalPayloadError, match="duplicate candles across pages"):
            await adapter.fetch_history(POOL, total_limit=4, page_size=2)
    assert calls == 2
