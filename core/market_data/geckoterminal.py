"""Read-only GeckoTerminal OHLCV adapter for allowlisted Base pools."""

from __future__ import annotations

import asyncio
import hashlib
import json
import re
import time
from collections.abc import Callable
from datetime import UTC
from decimal import Decimal, InvalidOperation
from email.utils import parsedate_to_datetime
from typing import Any, Literal
from uuid import NAMESPACE_URL, uuid5

import httpx

from core.contracts.v1 import OhlcvCandle
from core.market_data.dexscreener import NATIVE_USDC_BASE
from core.market_data.provider import OhlcvBatch

BASE_CHAIN_ID = 8453
BASE_URL = "https://api.geckoterminal.com/api/v2"
API_VERSION = "20230203"
ADDRESS_PATTERN = re.compile(r"^0x[a-fA-F0-9]{40}$")
TIMEFRAME_SECONDS = {"minute": 60, "hour": 3600, "day": 86400}
AGGREGATES = {"minute": {1, 5, 15}, "hour": {1, 4, 12}, "day": {1}}


class GeckoTerminalError(RuntimeError):
    """Base exception for historical market-data provider failures."""


class GeckoTerminalUnavailable(GeckoTerminalError):
    """Provider unavailable after bounded retries."""


class GeckoTerminalPayloadError(GeckoTerminalError):
    """Provider returned malformed or inconsistent market data."""


class UnsupportedGeckoPool(GeckoTerminalError):
    """Pool metadata does not satisfy the configured allowlist."""


def _decimal(value: Any, *, allow_zero: bool) -> Decimal:
    if isinstance(value, bool):
        raise GeckoTerminalPayloadError("boolean is not a valid market numeric")
    try:
        parsed = value if isinstance(value, Decimal) else Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError) as exc:
        raise GeckoTerminalPayloadError("provider returned a non-decimal value") from exc
    if not parsed.is_finite() or parsed < 0 or (not allow_zero and parsed == 0):
        raise GeckoTerminalPayloadError("provider returned negative, zero, or non-finite data")
    return parsed


def _retry_after(value: str | None) -> float | None:
    if value is None:
        return None
    try:
        return max(0.0, float(value))
    except ValueError:
        try:
            parsed = parsedate_to_datetime(value)
            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=UTC)
            return max(0.0, parsed.timestamp() - time.time())
        except (TypeError, ValueError, OverflowError):
            return None


class GeckoTerminalOhlcvAdapter:
    """Fetch Base OHLCV in quote-token units; it has no signing or execution capability."""

    source_name = "geckoterminal"

    def __init__(
        self,
        *,
        allowed_quote_tokens: set[str] | None = None,
        max_requests_per_minute: int = 6,
        max_retries: int = 2,
        timeout_seconds: float = 12.0,
        max_retry_after_seconds: float = 30.0,
        client: httpx.AsyncClient | None = None,
        clock_ms: Callable[[], int] | None = None,
        monotonic: Callable[[], float] = time.monotonic,
        sleeper: Callable[[float], Any] = asyncio.sleep,
    ) -> None:
        if not 1 <= max_requests_per_minute <= 10:
            raise ValueError("max_requests_per_minute must be between 1 and 10")
        if not 0 <= max_retries <= 5:
            raise ValueError("max_retries must be between 0 and 5")
        if timeout_seconds <= 0 or max_retry_after_seconds < 0:
            raise ValueError("invalid timeout or retry cap")
        quotes = allowed_quote_tokens or {NATIVE_USDC_BASE}
        if not quotes or any(not ADDRESS_PATTERN.fullmatch(address) for address in quotes):
            raise ValueError("allowed_quote_tokens must contain EVM addresses")

        self.allowed_quote_tokens = {address.lower() for address in quotes}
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
            base_url=BASE_URL,
            timeout=httpx.Timeout(timeout_seconds, connect=min(timeout_seconds, 5.0)),
            headers={
                "Accept": f"application/json;version={API_VERSION}",
                "User-Agent": "crypto-trading-agent/0.1",
            },
            follow_redirects=True,
        )

    async def __aenter__(self) -> GeckoTerminalOhlcvAdapter:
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

    async def _get_json(
        self, path: str, params: dict[str, str | int]
    ) -> tuple[dict[str, Any], str, str]:
        for attempt in range(self.max_retries + 1):
            await self._throttle()
            try:
                response = await self._client.get(
                    path,
                    params=params,
                    headers={
                        "Accept": f"application/json;version={API_VERSION}",
                        "User-Agent": "crypto-trading-agent/0.1",
                    },
                )
            except httpx.TransportError as exc:
                if attempt >= self.max_retries:
                    raise GeckoTerminalUnavailable("GeckoTerminal transport failed") from exc
                await self._sleep(min(0.5 * (2**attempt), self.max_retry_after_seconds))
                continue

            if response.status_code == 429 or response.status_code in {500, 502, 503, 504}:
                if attempt >= self.max_retries:
                    raise GeckoTerminalUnavailable("GeckoTerminal retryable status persisted")
                delay = _retry_after(response.headers.get("Retry-After"))
                await self._sleep(
                    min(
                        delay if delay is not None else 0.5 * (2**attempt),
                        self.max_retry_after_seconds,
                    )
                )
                continue
            if response.is_error:
                raise GeckoTerminalUnavailable(
                    f"GeckoTerminal returned non-retryable HTTP {response.status_code}"
                )

            raw_body = response.text
            if not raw_body:
                raise GeckoTerminalPayloadError("GeckoTerminal returned an empty body")
            try:
                payload = json.loads(raw_body, parse_float=Decimal)
            except (ValueError, json.JSONDecodeError) as exc:
                raise GeckoTerminalPayloadError(
                    "GeckoTerminal response was not valid JSON"
                ) from exc
            if not isinstance(payload, dict):
                raise GeckoTerminalPayloadError("GeckoTerminal response must be a JSON object")
            return payload, raw_body, hashlib.sha256(response.content).hexdigest()

        raise GeckoTerminalUnavailable("GeckoTerminal request exhausted retries")

    async def fetch_candles(
        self,
        pool_address: str,
        *,
        timeframe: Literal["minute", "hour", "day"] = "minute",
        aggregate: int = 1,
        limit: int = 500,
        before_timestamp_seconds: int | None = None,
    ) -> OhlcvBatch:
        if not ADDRESS_PATTERN.fullmatch(pool_address):
            raise ValueError("pool_address must be a 20-byte EVM address")
        if aggregate not in AGGREGATES[timeframe]:
            raise ValueError("aggregate is unsupported for the selected timeframe")
        if not 1 <= limit <= 1000:
            raise ValueError("limit must be between 1 and 1000")
        if before_timestamp_seconds is not None and before_timestamp_seconds <= 0:
            raise ValueError("before_timestamp_seconds must be positive")

        params: dict[str, str | int] = {
            "aggregate": aggregate,
            "limit": limit,
            "currency": "token",
            "token": "base",
        }
        if before_timestamp_seconds is not None:
            params["before_timestamp"] = before_timestamp_seconds

        payload, raw_payload_json, raw_payload_sha256 = await self._get_json(
            f"/networks/base/pools/{pool_address}/ohlcv/{timeframe}",
            params,
        )
        try:
            data = payload["data"]
            meta = payload["meta"]
            if not isinstance(data, dict) or not isinstance(meta, dict):
                raise TypeError
            attributes = data["attributes"]
            base_meta = meta["base"]
            quote_meta = meta["quote"]
            if not isinstance(attributes, dict) or not isinstance(base_meta, dict):
                raise TypeError
            if not isinstance(quote_meta, dict):
                raise TypeError
            rows = attributes["ohlcv_list"]
            base_address = str(base_meta["address"])
            quote_address = str(quote_meta["address"])
        except (KeyError, TypeError) as exc:
            raise GeckoTerminalPayloadError("OHLCV response is missing required fields") from exc

        if not isinstance(rows, list) or not rows:
            raise GeckoTerminalPayloadError("provider returned no OHLCV candles")
        if not ADDRESS_PATTERN.fullmatch(base_address) or not ADDRESS_PATTERN.fullmatch(
            quote_address
        ):
            raise GeckoTerminalPayloadError("provider returned invalid token contract addresses")
        if quote_address.lower() not in self.allowed_quote_tokens:
            raise UnsupportedGeckoPool("pool quote token is not in the configured allowlist")
        if base_address.lower() == quote_address.lower():
            raise GeckoTerminalPayloadError("base and quote tokens must be different")

        interval_seconds = TIMEFRAME_SECONDS[timeframe] * aggregate
        fetched_at_ms = self._clock_ms()
        candles: list[OhlcvCandle] = []
        seen: set[int] = set()

        for row in rows:
            if not isinstance(row, list) or len(row) != 6:
                raise GeckoTerminalPayloadError("each OHLCV row must contain six values")
            timestamp = row[0]
            if isinstance(timestamp, bool) or not isinstance(timestamp, int) or timestamp <= 0:
                raise GeckoTerminalPayloadError("candle timestamp must be positive epoch seconds")
            if timestamp in seen:
                raise GeckoTerminalPayloadError("duplicate candle timestamp")
            seen.add(timestamp)

            open_price, high_price, low_price, close_price, volume = (
                _decimal(value, allow_zero=index == 4)
                for index, value in enumerate(row[1:])
            )
            if high_price < max(open_price, high_price, low_price, close_price):
                raise GeckoTerminalPayloadError("candle high is below another OHLC value")
            if low_price > min(open_price, high_price, low_price, close_price):
                raise GeckoTerminalPayloadError("candle low is above another OHLC value")

            candle = OhlcvCandle(
                candle_id=uuid5(
                    NAMESPACE_URL,
                    f"{BASE_CHAIN_ID}:{pool_address.lower()}:{timeframe}:{aggregate}:{timestamp}",
                ),
                chain_id=BASE_CHAIN_ID,
                pool_address=pool_address,
                base_token_address=base_address,
                quote_token_address=quote_address,
                timeframe=timeframe,
                aggregate=aggregate,
                interval_seconds=interval_seconds,
                bucket_start_ms=timestamp * 1000,
                open_quote_per_base=format(open_price, "f"),
                high_quote_per_base=format(high_price, "f"),
                low_quote_per_base=format(low_price, "f"),
                close_quote_per_base=format(close_price, "f"),
                volume_quote=format(volume, "f"),
                source=self.source_name,
                fetched_at_ms=fetched_at_ms,
            )
            candles.append(candle)

        candles.sort(key=lambda candle: candle.bucket_start_ms)
        return OhlcvBatch(
            chain_id=BASE_CHAIN_ID,
            pool_address=pool_address,
            base_token_address=base_address,
            quote_token_address=quote_address,
            timeframe=timeframe,
            aggregate=aggregate,
            fetched_at_ms=fetched_at_ms,
            candles=tuple(candles),
            raw_payload_json=raw_payload_json,
            raw_payload_sha256=raw_payload_sha256,
        )

    async def fetch_history(
        self,
        pool_address: str,
        *,
        timeframe: Literal["minute", "hour", "day"] = "minute",
        aggregate: int = 1,
        total_limit: int = 3000,
        page_size: int = 1000,
    ) -> tuple[OhlcvBatch, ...]:
        """Fetch older pages with a strictly decreasing timestamp cursor.

        Pages are returned oldest first for chronological replay. Each page keeps
        its own exact raw response and checksum for idempotent persistence.
        """
        if not 1 <= total_limit <= 10_000:
            raise ValueError("total_limit must be between 1 and 10000")
        if not 1 <= page_size <= 1000:
            raise ValueError("page_size must be between 1 and 1000")
        batches_newest_first: list[OhlcvBatch] = []
        cursor: int | None = None
        received_ids: set[str] = set()
        remaining = total_limit

        while remaining > 0:
            batch = await self.fetch_candles(
                pool_address,
                timeframe=timeframe,
                aggregate=aggregate,
                limit=min(page_size, remaining),
                before_timestamp_seconds=cursor,
            )
            if not batch.candles:
                break
            page_ids = {str(candle.candle_id) for candle in batch.candles}
            if len(page_ids) != len(batch.candles) or received_ids.intersection(page_ids):
                raise GeckoTerminalPayloadError(
                    "historical pagination returned duplicate candles across pages"
                )
            received_ids.update(page_ids)
            batches_newest_first.append(batch)
            remaining -= len(batch.candles)

            oldest_seconds = min(
                candle.bucket_start_ms for candle in batch.candles
            ) // 1000
            next_cursor = oldest_seconds
            if cursor is not None and next_cursor >= cursor:
                raise GeckoTerminalPayloadError(
                    "historical pagination cursor did not move backwards"
                )
            if len(batch.candles) < min(page_size, remaining + len(batch.candles)):
                break
            cursor = next_cursor

        return tuple(reversed(batches_newest_first))
