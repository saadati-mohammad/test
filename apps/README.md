# Application boundaries

This directory contains deployable application entry points. Python domain logic belongs in `core/`, `backtesting/`, and `paper_trading/`; applications compose those modules and must not duplicate business rules.

- `api/`: FastAPI operator/query API. It must not bypass the risk gate or own strategy logic.
- `worker/`: long-running data and paper-trading orchestration. It must not contain credentials or live transaction signing.
- `dashboard/`: browser operator interface. It talks to the API and has no direct database, RPC, or execution access.

Each application will receive an executable package, pinned dependencies, health checks, and its own integration/E2E tests when its roadmap phase begins.
