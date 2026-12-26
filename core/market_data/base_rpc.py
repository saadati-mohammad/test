"""Read-only Base JSON-RPC adapter for Uniswap-V3-compatible pools."""

from __future__ import annotations

import asyncio
import time
from collections.abc import Callable
from dataclasses import dataclass
from decimal import Decimal, localcontext

import httpx

BASE_CHAIN_ID = 8453
DEFAULT_BASE_RPC_URL = "https://mainnet.base.org"
Q192 = Decimal(2) ** 192
MAX_UINT = (1 << 256) - 1


class BaseRpcError(RuntimeError):
    """Base RPC request or pool response could not be trusted."""


@dataclass(frozen=True, slots=True)
class BaseV3PoolSnapshot:
    chain_id: int
    pool_address: str
    base_token_address: str
    quote_token_address: str
    token0_address: str
    token1_address: str
    base_decimals: int
    quote_decimals: int
    price_quote_per_base: str
    sqrt_price_x96: int
    active_liquidity_raw: int
    quote_reserve_quote: str
    block_number: int
    block_timestamp_ms: int
    fetched_at_ms: int
    market_data_age_ms: int
    liquidity_is_reserve_proxy: bool = True

    @property
    def active_quote_liquidity_estimate(self) -> str:
        """Return a virtual quote-side reserve estimate, not guaranteed executable depth."""
        if self.active_liquidity_raw <= 0 or self.sqrt_price_x96 <= 0:
            return "0"
        with localcontext() as context:
            context.prec = 80
            sqrt_price = Decimal(self.sqrt_price_x96) / (Decimal(2) ** 96)
            if self.token0_address.lower() == self.quote_token_address.lower():
                virtual_quote_raw = Decimal(self.active_liquidity_raw) / sqrt_price
            else:
                virtual_quote_raw = Decimal(self.active_liquidity_raw) * sqrt_price
            virtual_quote = virtual_quote_raw / (Decimal(10) ** self.quote_decimals)
            balance_proxy = Decimal(self.quote_reserve_quote)
            estimate = min(virtual_quote, balance_proxy) if balance_proxy > 0 else Decimal("0")
            if not estimate.is_finite() or estimate <= 0:
                return "0"
            return format(estimate.normalize(), "f")


def _address(value: str, field: str) -> str:
    if (
        len(value) != 42
        or not value.startswith("0x")
        or any(char not in "0123456789abcdefABCDEF" for char in value[2:])
    ):
        raise ValueError(f"{field} must be a valid EVM address")
    return value.lower()


def _uint_word(data: str, word_index: int = 0) -> int:
    if not isinstance(data, str) or not data.startswith("0x"):
        raise BaseRpcError("eth_call returned malformed hex data")
    raw = data[2:]
    start = word_index * 64
    word = raw[start : start + 64]
    if len(word) != 64:
        raise BaseRpcError("eth_call returned an incomplete ABI word")
    try:
        return int(word, 16)
    except ValueError as exc:
        raise BaseRpcError("eth_call returned non-hex ABI data") from exc


def _address_word(data: str) -> str:
    value = _uint_word(data)
    if value > (1 << 160) - 1:
        raise BaseRpcError("ABI address exceeds 160 bits")
    return "0x" + f"{value:040x}"


def _decimal_text(value: Decimal) -> str:
    if not value.is_finite() or value <= 0:
        raise BaseRpcError("pool returned a non-positive or non-finite price")
    return format(value.normalize(), "f")


class BaseV3RpcProvider:
    """Fetch one coherent, block-pinned read of a V3-style Base pool.

    This adapter never signs or broadcasts transactions. The quote-reserve
    figure is a balance proxy, not a swap quote or proof of executable depth.
    """

    def __init__(
        self,
        *,
        pool_address: str,
        base_token_address: str,
        quote_token_address: str,
        rpc_url: str = DEFAULT_BASE_RPC_URL,
        timeout_seconds: float = 8.0,
        max_clock_skew_ms: int = 2_000,
        http_client: httpx.AsyncClient | None = None,
        clock_ms: Callable[[], int] | None = None,
    ) -> None:
        self.pool_address = _address(pool_address, "pool_address")
        self.base_token_address = _address(base_token_address, "base_token_address")
        self.quote_token_address = _address(quote_token_address, "quote_token_address")
        if self.base_token_address == self.quote_token_address:
            raise ValueError("base and quote token must be different")
        if timeout_seconds <= 0 or max_clock_skew_ms < 0:
            raise ValueError("timeout and clock-skew configuration are invalid")
        if not rpc_url.startswith(("https://", "http://127.0.0.1", "http://localhost")):
            raise ValueError("RPC URL must use HTTPS except for localhost testing")
        self.rpc_url = rpc_url
        self.max_clock_skew_ms = max_clock_skew_ms
        self._clock_ms = clock_ms or (lambda: time.time_ns() // 1_000_000)
        self._request_id = 0
        self._owns_client = http_client is None
        self._client = http_client or httpx.AsyncClient(
            timeout=timeout_seconds,
            headers={"Accept": "application/json", "User-Agent": "crypto-trading-agent/0.1"},
        )

    async def close(self) -> None:
        if self._owns_client:
            await self._client.aclose()

    async def __aenter__(self) -> BaseV3RpcProvider:
        return self

    async def __aexit__(self, *_: object) -> None:
        await self.close()

    async def _rpc(self, method: str, params: list[object]) -> object:
        self._request_id += 1
        request_id = self._request_id
        body = {"jsonrpc": "2.0", "id": request_id, "method": method, "params": params}
        try:
            response = await self._client.post(self.rpc_url, json=body)
            response.raise_for_status()
            payload = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise BaseRpcError(f"Base RPC request failed: {method}") from exc
        if not isinstance(payload, dict) or payload.get("id") != request_id:
            raise BaseRpcError("Base RPC response ID does not match request")
        if payload.get("error") is not None:
            raise BaseRpcError(f"Base RPC returned an error for {method}")
        if "result" not in payload:
            raise BaseRpcError(f"Base RPC response omitted result for {method}")
        return payload["result"]

    async def _eth_call(self, to: str, data: str, block_tag: str) -> str:
        result = await self._rpc(
            "eth_call",
            [{"to": to, "data": data}, block_tag],
        )
        if not isinstance(result, str):
            raise BaseRpcError("eth_call result must be hex text")
        return result

    async def fetch_snapshot(self) -> BaseV3PoolSnapshot:
        block_hex = await self._rpc("eth_blockNumber", [])
        if not isinstance(block_hex, str):
            raise BaseRpcError("eth_blockNumber did not return hex")
        try:
            block_number = int(block_hex, 16)
        except ValueError as exc:
            raise BaseRpcError("latest block number is invalid") from exc
        block_tag = hex(block_number)

        block = await self._rpc("eth_getBlockByNumber", [block_tag, False])
        if not isinstance(block, dict) or not isinstance(block.get("timestamp"), str):
            raise BaseRpcError("latest block response is incomplete")
        try:
            block_timestamp_ms = int(block["timestamp"], 16) * 1000
        except ValueError as exc:
            raise BaseRpcError("block timestamp is invalid") from exc

        now_ms = int(self._clock_ms())
        if block_timestamp_ms > now_ms + self.max_clock_skew_ms:
            raise BaseRpcError("Base block timestamp is too far in the future")
        if block_timestamp_ms <= 0:
            raise BaseRpcError("Base block timestamp must be positive")

        pool = self.pool_address
        token0_raw, token1_raw, slot0_raw, liquidity_raw = await asyncio.gather(
            self._eth_call(pool, "0x0dfe1681", block_tag),
            self._eth_call(pool, "0xd21220a7", block_tag),
            self._eth_call(pool, "0x3850c7bd", block_tag),
            self._eth_call(pool, "0x1a686502", block_tag),
        )
        token0 = _address_word(token0_raw)
        token1 = _address_word(token1_raw)
        if token0 == token1:
            raise BaseRpcError("pool reports identical token0 and token1")
        if {token0, token1} != {self.base_token_address, self.quote_token_address}:
            raise BaseRpcError("configured base/quote tokens do not match pool token0/token1")

        base_balance_data = "0x70a08231" + pool[2:].rjust(64, "0")
        quote_balance_data = base_balance_data
        base_contract = self.base_token_address
        quote_contract = self.quote_token_address
        base_decimals_raw, quote_decimals_raw, base_balance_raw, quote_balance_raw = (
            await asyncio.gather(
                self._eth_call(base_contract, "0x313ce567", block_tag),
                self._eth_call(quote_contract, "0x313ce567", block_tag),
                self._eth_call(base_contract, base_balance_data, block_tag),
                self._eth_call(quote_contract, quote_balance_data, block_tag),
            )
        )
        base_decimals = _uint_word(base_decimals_raw)
        quote_decimals = _uint_word(quote_decimals_raw)
        if base_decimals > 36 or quote_decimals > 36:
            raise BaseRpcError("token decimals exceed supported range")

        sqrt_price_x96 = _uint_word(slot0_raw)
        if sqrt_price_x96 == 0 or sqrt_price_x96 > MAX_UINT:
            raise BaseRpcError("pool sqrtPriceX96 is invalid")
        active_liquidity_raw = _uint_word(liquidity_raw)
        _uint_word(base_balance_raw)  # Validate the base-token balance ABI response.
        quote_balance = _uint_word(quote_balance_raw)

        with localcontext() as context:
            context.prec = 80
            raw_ratio = Decimal(sqrt_price_x96) ** 2 / Q192
            token1_per_token0 = (
                raw_ratio
                * (Decimal(10) ** _uint_word(
                    base_decimals_raw if token0 == self.base_token_address else quote_decimals_raw
                ))
                / (Decimal(10) ** _uint_word(
                    quote_decimals_raw if token1 == self.quote_token_address else base_decimals_raw
                ))
            )
            if token0 == self.base_token_address and token1 == self.quote_token_address:
                price = token1_per_token0
            else:
                price = Decimal(1) / token1_per_token0
            quote_reserve = Decimal(quote_balance) / (Decimal(10) ** quote_decimals)

        return BaseV3PoolSnapshot(
            chain_id=BASE_CHAIN_ID,
            pool_address=pool,
            base_token_address=self.base_token_address,
            quote_token_address=self.quote_token_address,
            token0_address=token0,
            token1_address=token1,
            base_decimals=base_decimals,
            quote_decimals=quote_decimals,
            price_quote_per_base=_decimal_text(price),
            sqrt_price_x96=sqrt_price_x96,
            active_liquidity_raw=active_liquidity_raw,
            quote_reserve_quote=_decimal_text(quote_reserve) if quote_reserve > 0 else "0",
            block_number=block_number,
            block_timestamp_ms=block_timestamp_ms,
            fetched_at_ms=now_ms,
            market_data_age_ms=max(0, now_ms - block_timestamp_ms),
        )
