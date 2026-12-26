# Browser E2E

The end-to-end suite starts the real FastAPI app against an isolated temporary SQLite database, launches Chromium, creates the first operator account, persists runtime settings and a demo RPC credential, checks CSRF and Live gating, drives operator controls, and inspects layout overflow at 11 viewport widths from 320px to 1920px. Screenshots are written to `test-results/` and uploaded as a CI artifact; they are never committed.

Run locally:

```bash
python -m pip install -e ".[dev]"
python -m playwright install chromium
pytest tests/e2e -v
```

The test-only bootstrap token and RPC URL are dummy values. No funded wallet, private key, real transaction, or external RPC request is used.
