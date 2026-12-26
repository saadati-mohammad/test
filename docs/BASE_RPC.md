# Base read-only pool snapshot adapter

The adapter reads only a configured Uniswap-V3-compatible pool on Base using public JSON-RPC calls. It pins every `eth_call` to the same block as the block timestamp so token metadata, slot0, active liquidity and token balances form one coherent snapshot. The quote/base orientation and decimal scaling are calculated with high-precision Decimal arithmetic.

The block header timestamp is the source timestamp; local receipt time is stored separately and market-data age is calculated. Invalid JSON-RPC IDs/errors, unsupported pool ABI, token mismatch, missing ABI words, invalid decimals, zero price and excessive future clock skew fail closed.

The quote token balance held by the pool is explicitly a reserve proxy, not an executable swap quote or guaranteed active liquidity depth. This component is for observability and paper-mode pricing only. A production execution path would require a pool-specific quoter/swap simulation and a separately audited execution adapter. This adapter cannot sign or broadcast transactions.
