"""Provider-neutral asynchronous market-data contracts."""

from dataclasses import dataclass
from typing import Protocol

from core.contracts.v1 import MarketObservation


@dataclass(frozen=True, slots=True)
class MarketDataEnvelope:
    """Normalized observation plus exact provider response for audit/replay."""

    observation: MarketObservation
    raw_payload_json: str
    raw_payload_sha256: str


class MarketDataProvider(Protocol):
    """Fetch one normalized observation for an explicitly selected pool."""

    async def fetch_pool(self, pool_address: str) -> MarketDataEnvelope: ...
