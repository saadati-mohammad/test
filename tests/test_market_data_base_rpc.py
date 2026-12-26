from __future__ import annotations

import json
from decimal import Decimal

import httpx
import pytest

from core.market_data.base_rpc import BaseRpcError, BaseV3RpcProvider

POOL = "0x0000000000000000000000000000000000000011"
BASE = "0x0000000000000000000000000000000000000022"
USDC = "0x0000000000000000000000000000000000000033"
TIMESTAMP = 1_800_000_000


def word(value: int) -> str:
    return f"{value:064x}"


def address_word(value: str) -> str:
    return word(int(value, 16))


def test_base_rpc_reads_block_pinned_v3_pool_snapshot() -> None:
    sqrt_price = int((Decimal("1.5").sqrt()) * (Decimal(2) ** 96))
    slot0 = "0x" + "".join(
        [
            word(sqrt_price),
            word(0),
            word(0),
            word(10),
            word(10),
            word(0),
            word(1),
        ]
    )
    selectors = {
        "0x0dfe1681": "0x" + address_word(BASE),
        "0xd21220a7": "0x" + address_word(USDC),
        "0x3850c7bd": slot0,
        "0x1a686502": "0x" + word(123456),
        "0x313ce567": "0x" + word(6),
    }

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        method = body["method"]
        if method == "eth_blockNumber":
            result = "0x10"
        elif method == "eth_getBlockByNumber":
            result = {"timestamp": hex(TIMESTAMP)}
        else:
            data = body["params"][0]["data"]
            selector = data[:10]
            if selector == "0x70a08231":
                balance = (
                    500_000 * 10**6
                    if body["params"][0]["to"].lower() == USDC
                    else 100_000 * 10**6
                )
                result = "0x" + word(balance)
            else:
                result = selectors[selector]
        return httpx.Response(
            200,
            json={"jsonrpc": "2.0", "id": body["id"], "result": result},
        )

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = BaseV3RpcProvider(
        pool_address=POOL,
        base_token_address=BASE,
        quote_token_address=USDC,
        rpc_url="https://rpc.test",
        http_client=client,
        clock_ms=lambda: TIMESTAMP * 1000 + 500,
    )

    async def run():
        snapshot = await provider.fetch_snapshot()
        await client.aclose()
        return snapshot

    import asyncio

    snapshot = asyncio.run(run())
    assert snapshot.chain_id == 8453
    assert snapshot.block_number == 16
    assert snapshot.block_timestamp_ms == TIMESTAMP * 1000
    assert snapshot.market_data_age_ms == 500
    assert Decimal(snapshot.price_quote_per_base) == pytest.approx(
        Decimal("1.5"), rel=Decimal("1e-12")
    )
    assert Decimal(snapshot.quote_reserve_quote) == Decimal("500000")
    assert snapshot.liquidity_is_reserve_proxy is True
    assert Decimal(snapshot.active_quote_liquidity_estimate) > 0
    assert Decimal(snapshot.active_quote_liquidity_estimate) < Decimal(snapshot.quote_reserve_quote)


def test_base_rpc_rejects_pair_mismatch() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        if body["method"] == "eth_blockNumber":
            result = "0x10"
        elif body["method"] == "eth_getBlockByNumber":
            result = {"timestamp": hex(TIMESTAMP)}
        elif body["params"][0]["data"][:10] == "0x0dfe1681":
            other_token = "0x0000000000000000000000000000000000000099"
            result = "0x" + address_word(other_token)
        elif body["params"][0]["data"][:10] == "0xd21220a7":
            result = "0x" + address_word(BASE)
        else:
            result = "0x" + word(1)
        return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "result": result})

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = BaseV3RpcProvider(
        pool_address=POOL, base_token_address=BASE, quote_token_address=USDC,
        rpc_url="https://rpc.test", http_client=client,
        clock_ms=lambda: TIMESTAMP * 1000,
    )
    async def run():
        with pytest.raises(BaseRpcError, match="do not match"):
            await provider.fetch_snapshot()
        await client.aclose()
    import asyncio
    asyncio.run(run())


def test_base_rpc_rejects_future_block_timestamp() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        if body["method"] == "eth_blockNumber":
            result = "0x10"
        else:
            result = {"timestamp": hex(TIMESTAMP + 10)}
        return httpx.Response(200, json={"jsonrpc": "2.0", "id": body["id"], "result": result})

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    provider = BaseV3RpcProvider(
        pool_address=POOL, base_token_address=BASE, quote_token_address=USDC,
        rpc_url="https://rpc.test", http_client=client,
        clock_ms=lambda: TIMESTAMP * 1000,
    )
    async def run():
        with pytest.raises(BaseRpcError, match="future"):
            await provider.fetch_snapshot()
        await client.aclose()
    import asyncio
    asyncio.run(run())
