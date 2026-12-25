"""Provider-neutral asynchronous market-data contracts."""

from typing import Protocol

from core.contracts.v1 import MarketObservation


class MarketDataProvider(Protocol):
    """Fetch one normalized observation for an explicitly selected pool."""

    async def fetch_pool(self, pool_address: str) -> MarketObservation: ...
