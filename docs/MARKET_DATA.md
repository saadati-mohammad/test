# Base market-data ingestion

## Initial provider

The first provider adapter is DEX Screener's read-only pair lookup endpoint:

`GET https://api.dexscreener.com/latest/dex/pairs/base/{pairAddress}`

The official reference documents a 300 requests/minute rate limit for pair lookups. The adapter deliberately paces itself at 30 requests/minute by default, uses bounded retries for network/5xx errors, respects `Retry-After` on HTTP 429, and does not retry other 4xx responses. There is no API key or transaction capability in the adapter.

Official documentation: https://docs.dexscreener.com/api/reference

## Chain and quote-token restrictions

- Base Mainnet chain ID is 8453.
- Initial quote-token allowlist is native USDC only:
  `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`
- The adapter validates chain, exact pool address, and quote-token contract address. It never trusts a token symbol alone.
- USDbC is not implicitly accepted as native USDC. Bridged and native assets have different contract addresses and must be explicitly reviewed and allowed.
- The adapter fetches only caller-supplied pool addresses; it does not automatically trade or discover/trust arbitrary tokens.

Base chain metadata: https://docs.base.org/get-started/connect-to-base  
Native USDC details: https://docs.base.org/base-chain/network-information/ecosystem-bridges

## Timestamp and unit semantics

DEX Screener's pair response does not provide a source timestamp for the precise market snapshot. Therefore:

- `observed_at_ms` and `received_at_ms` are the local retrieval timestamp.
- `source_timestamp_ms` stays null; it must not be fabricated from pair creation time.
- `pool_created_at_ms` is separate metadata and is never used as market-data freshness.
- `price_quote_per_base` uses the pair's native quote-token units per base token.
- `volume_24h_usd` and `liquidity_usd` preserve USD-denominated provider values.
- `liquidity_quote` preserves the quote-token reserve amount when supplied.
- The API's h24 volume is not relabelled as quote-token volume.

Provider data is untrusted external input. Missing, invalid, non-finite, stale, unsupported-chain, or unsupported-quote observations must be rejected before they enter the strategy or paper execution path.

## Limits

The free public endpoint is suitable for early research and conservative polling, not a production availability guarantee. Provider coverage, response caching, and update cadence may change. The public Base RPC is also free and rate-limited; Base documentation says it is best-effort and not suitable for production applications. The system must expose provider health and data age, and must have a second provider adapter before any live pilot.

No paid data or RPC subscription is provisioned.


## Audit persistence and trading eligibility

The adapter returns a `MarketDataEnvelope` containing the normalized observation, exact raw JSON response, and SHA-256 digest. The local SQLite repository stores both raw and normalized forms, source metadata, timestamps, quality outcomes, and an eligibility bit. Inserts are idempotent by observation ID; indexes support time-ordered pool history.

Storage validity and trading eligibility are separate. DEX Screener does not provide a trustworthy timestamp for the exact snapshot in the pair response. The adapter therefore leaves `source_timestamp_ms` null. The default quality gate marks that observation **research-only**, not eligible for strategy-to-order flow, even if its local retrieval is recent and its displayed liquidity is high. That is a deliberate fail-closed restriction, not a bug. A second source with verifiable source timestamps or on-chain event/block timestamps is required before live-data paper signals can be considered fresh for execution simulation.

Quality checks also reject future/too-old receipts, future/stale provider timestamps, quote-token contracts outside the allowlist, and pools below the configured liquidity threshold. Raw observations remain available for forensic review and research.


## V3 active quote liquidity estimate

The Base V3 RPC snapshot derives a current virtual quote-side reserve estimate from `active_liquidity_raw` and `sqrtPriceX96`, then caps that value by the observed quote-token balance in the pool. The worker uses this value as a first-pass liquidity screening input.

This is not executable depth: it does not calculate the exact output for a proposed trade, walk ticks, include route impact/MEV or model inclusion delay. A Live swap still requires an amount-specific Quoter result and a separate Rust risk decision. Backtesting has no historical per-candle V3 active-liquidity feed and therefore rejects orders without an explicit constant-liquidity what-if assumption. Do not interpret the estimate as a guarantee that a target order can be filled at the displayed price.
