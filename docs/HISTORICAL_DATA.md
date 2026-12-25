# Historical OHLCV ingestion

## Provider and endpoint

The history adapter uses the public GeckoTerminal API v2 endpoint:

`GET /networks/base/pools/{pool_address}/ohlcv/{timeframe}`

It pins the documented API version in the `Accept` header and requests quote-token-denominated candles (`currency=token`, `token=base`). Supported aggregates follow the provider schema: minute 1/5/15, hour 1/4/12, and day 1. Public responses are limited to 1,000 candles per request.

Official API reference: https://api.geckoterminal.com/docs/index.html

## Public API limits

The public API is beta, cached for one minute, and its official documentation states roughly 10 requests/minute. The adapter defaults to 6 calls/minute, uses bounded retry for 429/5xx/transient transport errors, honors `Retry-After`, and does not retry ordinary 4xx responses. No API key or signing capability is required.

## Data correctness

- Chain is fixed to Base (chain ID 8453); token contract addresses are validated, not their symbols.
- Quote-token contracts are checked against the allowlist; default is native Base USDC only.
- Candle bucket timestamps come from the provider and are converted from epoch seconds to milliseconds.
- OHLCV numbers are decoded from their raw JSON number representation as Decimal.
- Each candle must have positive OHLC prices, a nonnegative volume, a valid high/low envelope, an aligned timestamp, and a supported aggregation.
- Candles are sorted chronologically and duplicate bucket timestamps are rejected.
- Exact response JSON and SHA-256 are retained in the batch.

The most recent candle may still be forming. Historical simulation must exclude the active/incomplete candle and only evaluate fully closed buckets. The provider caches responses for one minute, so repeated requests in that window are not independent fresh observations.

This adapter provides historical candles only. It does not create execution quotes or send transactions. Pool and provider completeness must still be checked before an automated strategy can use the data.
