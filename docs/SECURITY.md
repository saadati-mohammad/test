# Security and Live Execution Boundaries

## Secrets and operator authentication

- Never commit RPC credentials, wallet keys, admin bootstrap tokens or encryption keys.
- The Secure Vault encrypts RPC credentials and the wallet private key using Fernet with a key derived from `APP_ENCRYPTION_KEY`. Stored ciphertext is persisted in the runtime database.
- The admin password is stored as a scrypt hash. Session tokens are random and stored only as SHA-256 hashes. The browser session cookie is HttpOnly, SameSite Strict; write routes require a CSRF header.
- The first admin bootstrap endpoint is one-time and serialized using a database lock.
- Configure TLS/HTTPS in the hosting platform. The dashboard should only be used over HTTPS in production.
- Back up `APP_ENCRYPTION_KEY` securely. Rotating it requires a planned secret re-encryption migration; do not simply replace it.

## Runtime boundaries

- Strategy and dashboard code cannot sign transactions.
- The Rust Risk Engine is a separate process with a versioned JSON interface. Any missing binary, process failure, timeout, invalid response or request-ID mismatch fails closed.
- A persistent per-wallet lock and operation idempotency claim prevent concurrent signer operations. The locally derived signed transaction hash is persisted before the RPC broadcast call; a persistence failure aborts before network submission.
- A successful RPC receipt is treated as block inclusion, not final settlement. A read-only Base RPC reconciler requires at least 12 subsequent Base blocks before releasing the wallet lock. An unseen hash remains unresolved and is never automatically resubmitted.
- Token Approval is exact-amount only. Unlimited approval is not implemented.
- Live requires a separate environment flag, an armed operator mode, wallet/RPC/Router/Quoter configuration and an explicit human confirmation for manual swaps.
- The Render Blueprint permanently sets `LIVE_TRADING_FEATURE_ENABLED=false`.

## Important limitations before any real funds

The Live adapter supports a configured Uniswap-V3-compatible Router and Quoter ABI. It has not been validated against a funded wallet or every Router deployment. Router/Quoter addresses, ABI compatibility, token behavior, fee-on-transfer/rebasing tokens, pool fee tier, native ETH reserve, nonce replacement, reorgs, transaction status reconciliation, dynamic gas caps, and wallet custody need an independent review. The dashboard and code compiling is not proof of safe trading.

Never run real-money tests as part of CI. Use forked-chain/contract mocks for execution tests; require a separate owner-approved Live pilot and manual monitoring before any real transaction.


## Additional Live execution controls (implementation branch)

- Paper remains the default. Live remains independently disabled by the server environment flag until an owner explicitly enables it outside this code change.
- Operator arming is an explicit 15-minute lease; automation is a separate action. Lease, server flag and mode are rechecked directly before signing/broadcast.
- A Live quote uses the Base pool's active-liquidity virtual-reserve estimate, capped by the quote-token balance, only as a conservative screening estimate. It is not guaranteed executable depth. The risk gate also receives the measured Quoter-output deviation from the block-pinned spot snapshot; the quote and spot snapshot must be within two blocks, and the spot snapshot is limited to five seconds old.
- Live now requires an owner-configured maximum gas fee in Gwei; the default is zero and prevents arming. Both EIP-1559 and legacy fee paths enforce the cap, and gas units have an additional hard ceiling. This is a spending guard, not a guarantee of transaction inclusion. Token allowlisting, token bytecode/owner/tax/blacklist/rebase review, Router/Quoter deployment verification, reorg/finality policy and a funded fork/contract test remain mandatory before a pilot.
- The 12-block confirmation-depth policy is a software guard, not a claim that the Base sequencer/L1 settlement has reached irreversible finality. Production must adopt an independently reviewed Base finality policy and consider more than one RPC provider.


- Arming performs a read-only Base RPC preflight and refuses to arm unless the RPC is connected to chain ID 8453 and the configured Router and Quoter addresses contain contract code. The exact deployed bytecode, owner/admin roles, proxy implementation and verified source must still be reviewed independently.


- Live arming additionally verifies that the configured Base V3 Factory resolves the exact configured token pair and fee tier to the configured Pool, the Pool's token0/token1/fee match, and both Router and Quoter report the same Factory.
- Live now has two separate owner-set gas ceilings: a maximum fee per gas in Gwei and a maximum total worst-case transaction cost in ETH (estimated gas limit multiplied by max fee). Both default to zero and block Live arming until configured.
