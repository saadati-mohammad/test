# Development setup

The repository is local-first. The supported baseline uses Python 3.11+, stable Rust, SQLite, and Playwright with Chromium. No cloud account, wallet, API key, or paid service is required for the current development checks.

## System prerequisites

- Python 3.11 or newer.
- Rust stable with Cargo (install through rustup).
- Git.
- GNU Make is optional; the commands below can be run directly on Windows or other systems.

## Fresh checkout

```bash
git clone https://github.com/saadati-mohammad/test.git
cd test
python -m venv .venv
```

Activate the virtual environment:

- Linux/macOS: `source .venv/bin/activate`
- Windows PowerShell: `.venv\\Scripts\\Activate.ps1`

Install the Python development dependencies:

```bash
python -m pip install --upgrade pip
python -m pip install -e ".[dev]"
python -m playwright install chromium
```

Playwright browser dependencies on Ubuntu CI are installed by `python -m playwright install --with-deps chromium`. On Linux developer machines, install the operating-system libraries required by the Playwright documentation if Chromium reports missing shared libraries.

## Verification

Run the complete local quality gate:

```bash
make check
```

Equivalent individual commands:

```bash
ruff check .
mypy core
pytest
cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
```

The Python test suite includes a small browser-runtime smoke test. It opens a local in-memory page in Chromium; it does not depend on an external website. Product-specific browser tests will live under `tests/e2e/` and must exercise the actual dashboard and deployed staging URL once those applications exist.

## Safety boundary

- The current system is research/backtest/paper only.
- Never put secrets, private keys, seed phrases, wallet files, or real credentials in Git, fixtures, logs, or browser recordings.
- Do not set `LIVE_TRADING_ENABLED=true`. No MVP component should read or use a signing key.
- Use only synthetic or public market data in automated tests.
