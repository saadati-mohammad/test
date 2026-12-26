# Base read-only pool snapshot adapter

The adapter reads only a configured Uniswap-V3-compatible pool on Base using public JSON-RPC calls. It pins every `eth_call` to the same block as the block timestamp so token metadata, slot0, active liquidity and token balances form one coherent snapshot. The quote/base orientation and decimal scaling are calculated with high-precision Decimal arithmetic.

The block header timestamp is the source timestamp; local receipt time is stored separately and market-data age is calculated. Invalid JSON-RPC IDs/errors, unsupported pool ABI, token mismatch, missing ABI words, invalid decimals, zero price and excessive future clock skew fail closed.

The current `active_quote_liquidity_estimate` is derived from the pool's active V3 liquidity and `sqrtPriceX96`, then capped by the observed quote-token balance. It is a virtual reserve/screening estimate, not guaranteed executable depth, not a route-specific amount-out and not a Quoter result. It does not traverse ticks for a proposed size, account for route impact/MEV or model inclusion delay.

This adapter is read-only and cannot sign or broadcast transactions. Any Live swap separately requires the amount-specific Quoter output, min-out/deadline checks, Rust risk authorization and the independently gated executor. Historical Backtesting has no per-candle V3 liquidity/depth feed and must not treat a current estimate as historical observed depth.
