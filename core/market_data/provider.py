"""Provider-neutral asynchronous market-data contracts."""

from dataclasses import dataclass
from typing import Literal, Protocol

from core.contracts.v1 import MarketObservation, OhlcvCandle


@dataclass(frozen=True, slots=True)
class MarketDataEnvelope:
    """Normalized observation plus exact provider response for audit/replay."""

    observation: MarketObservation
    raw_payload_json: str
    raw_payload_sha256: str


@dataclass(frozen=True, slots=True)
class OhlcvBatch:
    """Historical candle batch with provider response preserved for audit/replay."""

    chain_id: int
    pool_address: str
    base_token_address: str
    quote_token_address: str
    timeframe: Literal["minute", "hour", "day"]
    aggregate: int
    fetched_at_ms: int
    candles: tuple[OhlcvCandle, ...]
    raw_payload_json: str
    raw_payload_sha256: str


class MarketDataProvider(Protocol):
    """Fetch one normalized observation for an explicitly selected pool."""

    async def fetch_pool(self, pool_address: str) -> MarketDataEnvelope: ...


class HistoricalOhlcvProvider(Protocol):
    """Fetch source-timestamped historical candles for an explicitly selected pool."""

    async def fetch_candles(
        self,
        pool_address: str,
        *,
        timeframe: Literal["minute", "hour", "day"] = "minute",
        aggregate: int = 1,
        limit: int = 500,
        before_timestamp_seconds: int | None = None,
    ) -> OhlcvBatch: ...
