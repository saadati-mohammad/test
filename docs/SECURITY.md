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
- The worker writes a durable transaction intent before Live broadcast and records the transaction hash immediately after broadcast. If a transaction was submitted but confirmation is uncertain, it must be reconciled on-chain; never blindly resubmit.
- Token Approval is exact-amount only. Unlimited approval is not implemented.
- Live requires a separate environment flag, an armed operator mode, wallet/RPC/Router/Quoter configuration and an explicit human confirmation for manual swaps.
- The Render Blueprint permanently sets `LIVE_TRADING_FEATURE_ENABLED=false`.

## Important limitations before any real funds

The Live adapter supports a configured Uniswap-V3-compatible Router and Quoter ABI. It has not been validated against a funded wallet or every Router deployment. Router/Quoter addresses, ABI compatibility, token behavior, fee-on-transfer/rebasing tokens, pool fee tier, native ETH reserve, nonce replacement, reorgs, transaction status reconciliation, dynamic gas caps, and wallet custody need an independent review. The dashboard and code compiling is not proof of safe trading.

Never run real-money tests as part of CI. Use forked-chain/contract mocks for execution tests; require a separate owner-approved Live pilot and manual monitoring before any real transaction.
