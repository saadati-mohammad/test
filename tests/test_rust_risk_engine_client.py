from __future__ import annotations

import json
import subprocess
from types import SimpleNamespace

from core.contracts.v1 import RejectReason, RiskCheckRequestV2
from core.risk_engine_client import RustRiskEngineClient


def request() -> RiskCheckRequestV2:
    return RiskCheckRequestV2(
        request_id="client-test-001",
        intent={
            "notional": 25.0,
            "current_asset_exposure": 40.0,
            "proposed_asset_exposure": 50.0,
            "current_total_exposure": 80.0,
            "proposed_total_exposure": 100.0,
            "reduce_only": False,
            "current_daily_loss": 10.0,
            "current_drawdown_fraction": 0.02,
            "pool_liquidity": 500_000.0,
            "estimated_slippage_bps": 10.0,
            "market_data_age_ms": 100,
        },
        limits={
            "max_order_notional": 100.0,
            "max_asset_exposure": 250.0,
            "max_total_exposure": 500.0,
            "max_daily_loss": 200.0,
            "max_drawdown_fraction": 0.05,
            "min_pool_liquidity": 250_000.0,
            "max_slippage_bps": 50.0,
            "max_market_data_age_ms": 2_000,
            "trading_paused": False,
        },
    )


def response(request_id: str = "client-test-001") -> str:
    return json.dumps(
        {
            "schema_version": 2,
            "request_id": request_id,
            "approved": True,
            "reject_reason": None,
            "evaluated_at_ms": 1_800_000_000_000,
        }
    )


def test_client_invokes_rust_process_without_a_shell(monkeypatch) -> None:
    captured: dict[str, object] = {}

    def fake_run(command: list[str], **kwargs: object) -> SimpleNamespace:
        captured["command"] = command
        captured.update(kwargs)
        return SimpleNamespace(stdout=response(), stderr="", returncode=0)

    monkeypatch.setattr(subprocess, "run", fake_run)
    result = RustRiskEngineClient("/tmp/risk-engine").evaluate(request())
    assert result.approved is True
    assert captured["command"] == ["/tmp/risk-engine"]
    assert captured["shell"] is False
    assert captured["timeout"] == 1.0
    assert json.loads(str(captured["input"]))["schema_version"] == 2


def test_client_fails_closed_on_timeout(monkeypatch) -> None:
    def timeout(*_: object, **__: object) -> None:
        raise subprocess.TimeoutExpired(cmd="risk-engine", timeout=1.0)

    monkeypatch.setattr(subprocess, "run", timeout)
    result = RustRiskEngineClient(
        "/tmp/risk-engine", clock_ms=lambda: 1234
    ).evaluate(request())
    assert result.approved is False
    assert result.reject_reason is RejectReason.RISK_ENGINE_ERROR
    assert result.evaluated_at_ms == 1234


def test_client_fails_closed_when_executable_is_missing(monkeypatch) -> None:
    def missing(*_: object, **__: object) -> None:
        raise FileNotFoundError("missing")

    monkeypatch.setattr(subprocess, "run", missing)
    result = RustRiskEngineClient("/missing/risk-engine").evaluate(request())
    assert result.approved is False
    assert result.reject_reason is RejectReason.RISK_ENGINE_ERROR


def test_client_fails_closed_on_invalid_or_mismatched_response(monkeypatch) -> None:
    outputs = iter(["not json", response("wrong-id")])

    def fake_run(*_: object, **__: object) -> SimpleNamespace:
        return SimpleNamespace(stdout=next(outputs), stderr="", returncode=0)

    monkeypatch.setattr(subprocess, "run", fake_run)
    client = RustRiskEngineClient("/tmp/risk-engine")
    assert client.evaluate(request()).reject_reason is RejectReason.RISK_ENGINE_ERROR
    assert client.evaluate(request()).reject_reason is RejectReason.RISK_ENGINE_ERROR
