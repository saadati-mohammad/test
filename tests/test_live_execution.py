from __future__ import annotations

import time

import pytest

from core.app_settings import RuntimeSettings
from core.execution.live_service import LiveTradeService, LiveTradeServiceError


class SettingsStore:
    def __init__(self, values: dict[str, object]) -> None:
        self.values = values

    def get_setting(self, key: str) -> object | None:
        return self.values.get(key)


def build_service(*, expires_at_ms: int, automation_enabled: bool = False):
    store = SettingsStore({
        "live_armed": True,
        "live_arm_expires_at_ms": expires_at_ms,
    })
    settings = RuntimeSettings(
        trading_mode="live",
        automation_enabled=automation_enabled,
    )
    return LiveTradeService(store, None, settings)


def test_live_execution_remains_locked_by_server_flag(monkeypatch) -> None:
    monkeypatch.setenv("LIVE_TRADING_FEATURE_ENABLED", "false")
    expiry = time.time_ns() // 1_000_000 + 60_000
    service = build_service(expires_at_ms=expiry)
    with pytest.raises(LiveTradeServiceError, match="server kill switch"):
        service._require_armed()


def test_live_arm_lease_must_be_unexpired(monkeypatch) -> None:
    monkeypatch.setenv("LIVE_TRADING_FEATURE_ENABLED", "true")
    expiry = time.time_ns() // 1_000_000 - 1
    service = build_service(expires_at_ms=expiry)
    with pytest.raises(LiveTradeServiceError, match="lease expired"):
        service._require_armed()


def test_manual_live_mode_does_not_enable_worker_automation(monkeypatch) -> None:
    monkeypatch.setenv("LIVE_TRADING_FEATURE_ENABLED", "true")
    expiry = time.time_ns() // 1_000_000 + 60_000
    service = build_service(expires_at_ms=expiry, automation_enabled=False)
    service._require_armed()
    with pytest.raises(LiveTradeServiceError, match="automation is not enabled"):
        service._require_armed(automatic=True)
