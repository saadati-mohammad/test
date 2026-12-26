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

## Paper ledger backup and recovery

- python -m scripts.export_paper_ledger replays the account before export, writes a SHA-256 manifest, refuses to overwrite an existing backup and sets the output file to owner read/write only.
- python -m scripts.restore_paper_ledger checks the export envelope checksum, event hash chain and full Paper accounting replay in a disposable SQLite database before the target store is modified. The target insert runs in a single transaction and refuses an existing account.
- This export contains only one Paper account/event history. It does not back up market data, application settings, sessions, database roles, encrypted RPC/wallet secrets or APP_ENCRYPTION_KEY. A full disaster-recovery plan still needs a database-native backup, encryption-key backup/rotation, restore drill and access-control review.
- Keep backup files outside ephemeral container filesystems and protect them as sensitive financial records, even though no wallet key is included.

## Deployment and proxy boundary

- The dashboard is intended to be static on Vercel. Browser API calls go to the Vercel same-origin /api/* function, which permits only GET/POST/PUT/DELETE, validates a fixed HTTPS API_ORIGIN, caps the body at 1 MiB and forwards only the minimal content/cookie/CSRF headers.
- The proxy never accepts a user-controlled upstream host. It disables caching and does not log Cookie, body, API_ORIGIN or upstream error contents.
- Render API and Worker must share the same database and encryption key. A split key would make the Worker's stored RPC credential undecryptable. The Worker runs independently and does not use the container filesystem for persistence.


- Live transaction settlement now requires the Base `finalized` block tag and a matching canonical block hash. A receipt with many L2 descendants but a block above the finalized head remains unresolved and retains the exclusive wallet lock. RPC providers without finality-tag support fail closed; there is no block-count fallback.


## Strategy execution boundary

- Baseline Momentum remains the only strategy accepted by Live.
- The Range Mean-Reversion research prototype is selectable only in historical Backtest/Walk-forward. RuntimeSettings and the Paper Worker reject it for every runtime mode; LiveTradeService independently permits Baseline Momentum only.
- Strategy selection does not authorize an order. Paper proposals still pass through the Rust Risk Engine; strategy code has no signer or broadcast capability.


## Login throttling behind the Vercel API proxy

The current login throttle is an in-memory per-`request.client.host` deque. In the split deployment, requests reach Render from Vercel's proxy infrastructure, so the remote peer address is not a reliable end-user key; multiple API instances would also have independent counters. Do not treat this as a robust internet-facing brute-force control. Before public exposure, implement a shared, atomic rate limit keyed at minimum by normalized username and a trusted client-origin identity, with alerting and lockout/backoff policy. Do not trust a browser-supplied forwarding header unless the API can authenticate that it came through the trusted proxy.
