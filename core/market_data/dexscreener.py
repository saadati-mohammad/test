"""DEX Screener Base pair adapter.

The adapter is read-only. It never signs, builds, or broadcasts transactions.
Pairs must be explicitly supplied by the caller and must use an allowed quote
token. The API's documented pair lookup quota is much higher than our default
local pacing, which is intentionally conservative.
"""

from __future__ import annotations

import asyncio
import hashlib
import re
import time
from collections.abc import Callable
from datetime import UTC
from decimal import Decimal, InvalidOperation
from email.utils import parsedate_to_datetime
from typing import Any
from uuid import uuid4

import httpx
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from core.contracts.v1 import MarketObservation
from core.market_data.provider import MarketDataEnvelope

BASE_CHAIN_ID = 8453
BASE_CHAIN_SLUG = "base"
DEX_SCREENER_BASE_URL = "https://api.dexscreener.com"
NATIVE_USDC_BASE = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913"
_ADDRESS_RE = re.compile(r"^0x[a-fA-F0-9]{40}$")


class MarketDataProviderError(RuntimeError):
    """Base exception for upstream market-data failures."""


class ProviderUnavailable(MarketDataProviderError):
    """The provider did not return a usable response after bounded retries."""


class ProviderPayloadError(MarketDataProviderError):
    """The provider returned malformed or internally inconsistent data."""


class UnsupportedPoolError(MarketDataProviderError):
    """The requested pool does not match the adapter's safety allowlists."""


class _ApiModel(BaseModel):
    model_config = ConfigDict(extra="ignore")


class _Token(_ApiModel):
    address: str
    symbol: str | None = None


class _Volume(_ApiModel):
    h24: float | None = Field(default=None, ge=0, allow_inf_nan=False)


class _Liquidity(_ApiModel):
    usd: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    base: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    quote: float | None = Field(default=None, ge=0, allow_inf_nan=False)


class _Pair(_ApiModel):
    chain_id: str = Field(alias="chainId")
    dex_id: str = Field(alias="dexId")
    pair_address: str = Field(alias="pairAddress")
    base_token: _Token = Field(alias="baseToken")
    quote_token: _Token = Field(alias="quoteToken")
    price_native: str = Field(alias="priceNative")
    price_usd: str | None = Field(default=None, alias="priceUsd")
    volume: _Volume
    liquidity: _Liquidity | None = None
    pair_created_at: int | None = Field(default=None, alias="pairCreatedAt")
    url: str | None = None


class _PairsResponse(_ApiModel):
    pairs: list[_Pair] | None = None


def _decimal_text(value: str | int | float | Decimal) -> str:
    try:
        parsed = Decimal(str(value))
    except (InvalidOperation, ValueError) as exc:
        raise ProviderPayloadError("provider returned a non-decimal amount") from exc
    if not parsed.is_finite() or parsed < 0:
        raise ProviderPayloadError("provider returned a negative or non-finite amount")
    return format(parsed, "f")


def _retry_after_seconds(value: str | None, now: float) -> float | None:
    if value is None:
        return None
    try:
        return max(0.0, float(value))
    except ValueError:
        try:
            parsed = parsedate_to_datetime(value)
            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=UTC)
            return max(0.0, parsed.timestamp() - now)
        except (TypeError, ValueError, OverflowError):
            return None


class DexScreenerBaseAdapter:
    """Fetch and normalize allowlisted Base/USDC spot pools from DEX Screener."""

    source_name = "dexscreener"

    def __init__(
        self,
        *,
        allowed_quote_tokens: set[str] | None = None,
        max_requests_per_minute: int = 30,
        max_retries: int = 2,
        timeout_seconds: float = 10.0,
        max_retry_after_seconds: float = 30.0,
        client: httpx.AsyncClient | None = None,
        clock_ms: Callable[[], int] | None = None,
        monotonic: Callable[[], float] = time.monotonic,
        sleeper: Callable[[float], Any] = asyncio.sleep,
    ) -> None:
        if max_requests_per_minute < 1 or max_requests_per_minute > 300:
            raise ValueError("max_requests_per_minute must be between 1 and 300")
        if max_retries < 0 or max_retries > 5:
            raise ValueError("max_retries must be between 0 and 5")
        if timeout_seconds <= 0:
            raise ValueError("timeout_seconds must be positive")
        if max_retry_after_seconds < 0:
            raise ValueError("max_retry_after_seconds must be non-negative")

        quote_tokens = allowed_quote_tokens or {NATIVE_USDC_BASE}
        if not quote_tokens or any(not _ADDRESS_RE.fullmatch(token) for token in quote_tokens):
            raise ValueError("allowed_quote_tokens must contain valid EVM addresses")

        self.allowed_quote_tokens = {token.lower() for token in quote_tokens}
        self.max_retries = max_retries
        self.max_retry_after_seconds = max_retry_after_seconds
        self._clock_ms = clock_ms or (lambda: time.time_ns() // 1_000_000)
        self._monotonic = monotonic
        self._sleep = sleeper
        self._minimum_interval = 60.0 / max_requests_per_minute
        self._next_request_at = 0.0
        self._throttle_lock = asyncio.Lock()
        self._owns_client = client is None
        self._client = client or httpx.AsyncClient(
            base_url=DEX_SCREENER_BASE_URL,
            timeout=httpx.Timeout(timeout_seconds, connect=min(timeout_seconds, 5.0)),
            headers={"Accept": "application/json", "User-Agent": "crypto-trading-agent/0.1"},
            follow_redirects=True,
        )

    async def __aenter__(self) -> DexScreenerBaseAdapter:
        return self

    async def __aexit__(self, *_: object) -> None:
        await self.aclose()

    async def aclose(self) -> None:
        if self._owns_client:
            await self._client.aclose()

    async def _throttle(self) -> None:
        async with self._throttle_lock:
            now = self._monotonic()
            delay = max(0.0, self._next_request_at - now)
            if delay:
                await self._sleep(delay)
                now = self._monotonic()
            self._next_request_at = max(now, self._next_request_at) + self._minimum_interval

    async def _get_json(self, path: str) -> tuple[dict[str, Any], str, str]:
        for attempt in range(self.max_retries + 1):
            await self._throttle()
            try:
                response = await self._client.get(path)
            except httpx.TransportError as exc:
                if attempt >= self.max_retries:
                    raise ProviderUnavailable("DEX Screener transport failed") from exc
                await self._sleep(min(0.5 * (2**attempt), self.max_retry_after_seconds))
                continue

            if response.status_code == 429:
                if attempt >= self.max_retries:
                    raise ProviderUnavailable("DEX Screener rate limit persisted after retries")
                requested = _retry_after_seconds(
                    response.headers.get("Retry-After"), time.time()
                )
                delay = requested if requested is not None else 0.5 * (2**attempt)
                await self._sleep(min(delay, self.max_retry_after_seconds))
                continue

            if response.status_code in {500, 502, 503, 504}:
                if attempt >= self.max_retries:
                    raise ProviderUnavailable(
                        f"DEX Screener returned retryable HTTP {response.status_code}"
                    )
                await self._sleep(min(0.5 * (2**attempt), self.max_retry_after_seconds))
                continue

            if response.is_error:
                raise ProviderUnavailable(
                    f"DEX Screener returned non-retryable HTTP {response.status_code}"
                )

            raw_body = response.text
            if not isinstance(raw_body, str) or not raw_body:
                raise ProviderPayloadError("DEX Screener returned an empty response body")
            try:
                payload = response.json()
            except ValueError as exc:
                raise ProviderPayloadError("DEX Screener response was not valid JSON") from exc
            if not isinstance(payload, dict):
                raise ProviderPayloadError("DEX Screener response must be a JSON object")
            digest = hashlib.sha256(response.content).hexdigest()
            return payload, raw_body, digest

        raise ProviderUnavailable("DEX Screener request exhausted retries")

    async def fetch_pool(self, pool_address: str) -> MarketDataEnvelope:
        """Fetch the current public observation for one allowlisted Base pool."""
        if not _ADDRESS_RE.fullmatch(pool_address):
            raise ValueError("pool_address must be a 20-byte EVM address")

        payload, raw_payload_json, raw_payload_sha256 = await self._get_json(
            f"/latest/dex/pairs/{BASE_CHAIN_SLUG}/{pool_address}"
        )
        try:
            response = _PairsResponse.model_validate(payload)
        except ValidationError as exc:
            raise ProviderPayloadError(
                "DEX Screener pair response failed schema validation"
            ) from exc

        matches = [
            pair
            for pair in (response.pairs or [])
            if pair.chain_id.lower() == BASE_CHAIN_SLUG
            and pair.pair_address.lower() == pool_address.lower()
        ]
        if len(matches) != 1:
            raise UnsupportedPoolError(
                "provider response did not contain exactly one matching Base pool"
            )

        pair = matches[0]
        if pair.quote_token.address.lower() not in self.allowed_quote_tokens:
            raise UnsupportedPoolError("pool quote token is not in the configured allowlist")
        if pair.base_token.address.lower() == pair.quote_token.address.lower():
            raise ProviderPayloadError("provider returned an identical base and quote token")

        try:
            price_quote = Decimal(pair.price_native)
            if not price_quote.is_finite() or price_quote <= 0:
                raise ValueError
        except (InvalidOperation, ValueError) as exc:
            raise ProviderPayloadError("provider returned an invalid quote price") from exc

        if pair.volume.h24 is None:
            raise ProviderPayloadError("provider did not return 24-hour volume")
        volume_usd = _decimal_text(pair.volume.h24)

        liquidity_quote: str | None = None
        liquidity_usd: str | None = None
        if pair.liquidity is not None:
            if pair.liquidity.quote is not None:
                liquidity_quote = _decimal_text(pair.liquidity.quote)
            if pair.liquidity.usd is not None:
                liquidity_usd = _decimal_text(pair.liquidity.usd)
        if liquidity_quote is None and liquidity_usd is None:
            raise ProviderPayloadError("provider did not return pool liquidity")

        received_at = self._clock_ms()
        pool_created_at = pair.pair_created_at
        if pool_created_at is not None and pool_created_at <= 0:
            pool_created_at = None

        observation = MarketObservation(
            observation_id=uuid4(),
            chain_id=BASE_CHAIN_ID,
            venue_id=pair.dex_id,
            pool_address=pair.pair_address,
            base_token_address=pair.base_token.address,
            quote_token_address=pair.quote_token.address,
            base_token_symbol=pair.base_token.symbol,
            quote_token_symbol=pair.quote_token.symbol,
            observed_at_ms=received_at,
            received_at_ms=received_at,
            source_timestamp_ms=None,
            pool_created_at_ms=pool_created_at,
            price_quote_per_base=format(price_quote, "f"),
            price_usd=pair.price_usd,
            volume_24h_usd=volume_usd,
            liquidity_quote=liquidity_quote,
            liquidity_usd=liquidity_usd,
            source=self.source_name,
            provider_url=pair.url,
        )
        return MarketDataEnvelope(
            observation=observation,
            raw_payload_json=raw_payload_json,
            raw_payload_sha256=raw_payload_sha256,
        )
