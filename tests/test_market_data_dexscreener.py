from __future__ import annotations

from collections.abc import Callable

import httpx
import pytest

from core.market_data.dexscreener import (
    NATIVE_USDC_BASE,
    DexScreenerBaseAdapter,
    ProviderPayloadError,
    ProviderUnavailable,
    UnsupportedPoolError,
)

POOL = "0x0000000000000000000000000000000000000011"
BASE_TOKEN = "0x0000000000000000000000000000000000000022"
OTHER_TOKEN = "0x0000000000000000000000000000000000000033"


def pair_payload(
    *,
    chain: str = "base",
    pool: str = POOL,
    quote: str = NATIVE_USDC_BASE,
    price: str = "1.25",
    volume: float | None = 250000.0,
    liquidity_usd: float | None = 500000.0,
    liquidity_quote: float | None = 250000.0,
) -> dict[str, object]:
    pair: dict[str, object] = {
        "chainId": chain,
        "dexId": "fixture-dex",
        "pairAddress": pool,
        "baseToken": {"address": BASE_TOKEN, "name": "Example", "symbol": "EX"},
        "quoteToken": {"address": quote, "name": "USD Coin", "symbol": "USDC"},
        "priceNative": price,
        "priceUsd": "1.25",
        "volume": {} if volume is None else {"h24": volume},
        "liquidity": {
            "usd": liquidity_usd,
            "base": 200000.0,
            "quote": liquidity_quote,
        },
        "pairCreatedAt": 1760000000000,
        "url": "https://dexscreener.com/base/fixture",
    }
    return {"schemaVersion": "1.0.0", "pairs": [pair]}


def make_adapter(
    handler: Callable[[httpx.Request], httpx.Response],
    *,
    sleep: Callable[[float], object] | None = None,
    clock_ms: Callable[[], int] | None = None,
    max_retries: int = 2,
) -> DexScreenerBaseAdapter:
    client = httpx.AsyncClient(
        base_url="https://api.dexscreener.com",
        transport=httpx.MockTransport(handler),
    )
    return DexScreenerBaseAdapter(
        client=client,
        clock_ms=clock_ms or (lambda: 1_800_000_000_000),
        sleeper=sleep or _no_sleep,
        max_retries=max_retries,
        max_requests_per_minute=300,
    )


async def _no_sleep(_: float) -> None:
    return None


@pytest.mark.asyncio
async def test_fetch_pool_normalizes_base_native_usdc_pair() -> None:
    async def _handler(request: httpx.Request) -> httpx.Response:
        assert request.url.path == f"/latest/dex/pairs/base/{POOL}"
        return httpx.Response(200, json=pair_payload())

    adapter = make_adapter(_handler)
    async with adapter._client:
        envelope = await adapter.fetch_pool(POOL)

    assert envelope.raw_payload_sha256
    assert envelope.raw_payload_json.startswith("{")
    observation = envelope.observation
    assert observation.chain_id == 8453
    assert observation.venue_id == "fixture-dex"
    assert observation.quote_token_address.lower() == NATIVE_USDC_BASE
    assert observation.price_quote_per_base == "1.25"
    assert observation.volume_24h_usd == "250000.0"
    assert observation.volume_24h_quote is None
    assert observation.liquidity_usd == "500000.0"
    assert observation.liquidity_quote == "250000.0"
    assert observation.source_timestamp_ms is None
    assert observation.observed_at_ms == observation.received_at_ms == 1_800_000_000_000


@pytest.mark.asyncio
async def test_rejects_non_base_pool_even_if_provider_returns_it() -> None:
    async def _handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=pair_payload(chain="ethereum"))

    adapter = make_adapter(_handler)
    async with adapter._client:
        with pytest.raises(UnsupportedPoolError):
            await adapter.fetch_pool(POOL)


@pytest.mark.asyncio
async def test_rejects_non_allowlisted_quote_token() -> None:
    async def _handler(_: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=pair_payload(quote=OTHER_TOKEN))

    adapter = make_adapter(_handler)
    async with adapter._client:
        with pytest.raises(UnsupportedPoolError):
            await adapter.fetch_pool(POOL)


@pytest.mark.asyncio
async def test_rejects_malformed_price_and_missing_volume() -> None:
    async def _handler_bad_price(_: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=pair_payload(price="NaN"))

    adapter = make_adapter(_handler_bad_price)
    async with adapter._client:
        with pytest.raises(ProviderPayloadError):
            await adapter.fetch_pool(POOL)

    async def _handler_missing_volume(_: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=pair_payload(volume=None))

    adapter = make_adapter(_handler_missing_volume)
    async with adapter._client:
        with pytest.raises(ProviderPayloadError):
            await adapter.fetch_pool(POOL)


@pytest.mark.asyncio
async def test_retries_rate_limited_request_and_obeys_retry_after() -> None:
    calls = 0
    sleeps: list[float] = []

    async def _handler(_: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        if calls == 1:
            return httpx.Response(429, headers={"Retry-After": "0"})
        return httpx.Response(200, json=pair_payload())

    async def _sleep(seconds: float) -> None:
        sleeps.append(seconds)

    adapter = make_adapter(_handler, sleep=_sleep)
    async with adapter._client:
        observation = await adapter.fetch_pool(POOL)

    assert calls == 2
    assert sleeps[0] == 0
    assert sleeps[1] == pytest.approx(0.2, abs=0.05)
    assert observation.observation.source == "dexscreener"


@pytest.mark.asyncio
async def test_does_not_retry_non_retryable_http_status() -> None:
    calls = 0

    async def _handler(_: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(404)

    adapter = make_adapter(_handler)
    async with adapter._client:
        with pytest.raises(ProviderUnavailable, match="non-retryable HTTP 404"):
            await adapter.fetch_pool(POOL)

    assert calls == 1


@pytest.mark.asyncio
async def test_rejects_invalid_pool_address_before_network_access() -> None:
    def _handler(_: httpx.Request) -> httpx.Response:
        raise AssertionError("network must not be called for malformed address")

    adapter = make_adapter(_handler)
    async with adapter._client:
        with pytest.raises(ValueError, match="20-byte EVM address"):
            await adapter.fetch_pool("not-an-address")
