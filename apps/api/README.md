# API application

Planned entry point for the FastAPI operator and read-only query API (Roadmap Phase 11).

The API will expose health, data freshness, strategy state, signals, paper orders, positions, PnL, risk events, and operator pause controls. It must not initiate market orders, hold wallet credentials, or bypass the independent risk engine.

Build and test commands will be added with the first executable API implementation. Until then this directory is a documented application boundary, not a deployable service.
