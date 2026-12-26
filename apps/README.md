# Application boundaries

This directory contains the executable application entry points. Python domain logic belongs in `core/`; applications compose those modules and must not duplicate business rules.

- `api/`: FastAPI operator/query API. It validates runtime settings, exposes the historical Backtest/Walk-forward research interface, and does not bypass the risk gate.
- `worker/`: long-running market-data and Paper orchestration. The Paper worker is Baseline-only and rejects experimental research strategies as runtime settings. Optional Live adapter code is isolated behind a separate kill switch and owner gate; it is not part of MVP operation.
- `dashboard/`: browser operator interface. It talks to the API and has no direct database, RPC, signer or execution access. The API proxy lives at the repository root for Vercel.

The API and Worker share one database and encryption-key environment group in the proposed Render deployment. The Worker is a separate long-running process, not a short-lived serverless function.
