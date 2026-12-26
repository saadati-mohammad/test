# Rust risk-engine process boundary

## Build and run

The Rust crate exposes a library and the `risk-engine` executable. Build it with:

```bash
cargo build --release -p risk-engine
```

The executable accepts exactly one V2 JSON request on stdin and emits exactly one V2 JSON response on stdout. Diagnostics go to stderr. Input is capped at 1 MiB. It has no wallet, network, signing or transaction-broadcast dependencies.

Example:

```bash
./target/release/risk-engine < contracts/v2/fixtures/risk-check-request.json
```

## Python invocation

`core.risk_engine_client.RustRiskEngineClient` invokes the executable with a fixed argv list, no shell, UTF-8 input/output and a short timeout. It validates response schema and request ID. Missing executable, timeout, non-zero exit, malformed JSON, unknown contract version, or mismatched request ID all produce a rejected `risk_engine_error` response. There is intentionally no Python decision fallback in the runtime path.

The pure Python validator is retained as a differential test oracle, not as a substitute for Rust authorization.

## Operational requirements

- Persist the request, response, process latency and failure reason in the audit trail before allowing paper execution.
- Any risk-engine error must block the proposed order.
- Use only an absolute executable path from trusted deployment configuration; never accept an executable path from a request or dashboard input.
- The API/worker must not expose arbitrary command execution or stdin passthrough to end users.
- Live signing and transaction broadcast are outside this executable's capability surface.
