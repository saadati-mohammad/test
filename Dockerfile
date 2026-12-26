# syntax=docker/dockerfile:1

FROM rust:1.88-bookworm AS risk-build
WORKDIR /build
COPY . .
RUN cargo build --release -p risk-engine

FROM python:3.11-slim-bookworm AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    APP_ENV=production \
    LIVE_TRADING_FEATURE_ENABLED=false \
    RUN_WORKER=false \
    RISK_ENGINE_PATH=/usr/local/bin/risk-engine \
    PORT=10000
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*
COPY pyproject.toml README.md ./
COPY core ./core
COPY apps ./apps
COPY config ./config
COPY docs ./docs
COPY crates ./crates
COPY contracts ./contracts
COPY tests ./tests
COPY --from=risk-build /build/target/release/risk-engine /usr/local/bin/risk-engine
RUN pip install --no-cache-dir . \
    && useradd --system --uid 10001 --create-home appuser \
    && mkdir -p /app/data \
    && chown -R appuser:appuser /app /usr/local/bin/risk-engine \
    && chmod 0755 /usr/local/bin/risk-engine
USER appuser
EXPOSE 10000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 CMD curl --fail --silent http://127.0.0.1:10000/healthz || exit 1
CMD ["uvicorn", "apps.api.main:app", "--host", "0.0.0.0", "--port", "10000", "--workers", "1", "--proxy-headers"]
