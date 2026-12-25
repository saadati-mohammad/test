# Worker application

Planned entry point for long-running market-data ingestion and paper-trading orchestration (Roadmap Phases 4 and 10).

The worker will own lifecycle/recovery of the data → features → strategy → Rust risk gate → paper execution pipeline. It must use virtual balances only and fail closed on stale data, invalid configuration, or risk-engine failure.

Do not deploy this as a short-lived serverless function. Build, health checks, process supervision, and recovery tests will be added before hosted deployment.
