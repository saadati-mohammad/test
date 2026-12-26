from __future__ import annotations

import asyncio
import time
from decimal import Decimal
from types import SimpleNamespace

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
        "live_risk_monitor_heartbeat_ms": time.time_ns() // 1_000_000,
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



class _FakeVault:
    def decrypt(self, value: str) -> str:
        return "https://base-rpc.example.invalid"


def _claim_live_operation(store, *, operation_id: str, owner: str = "operator",
                          state: str = "submitted", transaction_hash: str | None = None,
                          created_at_ms: int | None = None) -> None:
    now = time.time_ns() // 1_000_000
    claim_time = created_at_ms if created_at_ms is not None else now
    assert store.claim_live_execution(
        operation_id=operation_id,
        quote_id="quote-" + operation_id[-12:],
        owner=owner,
        wallet_address="0x0000000000000000000000000000000000000001",
        operation="swap",
        created_at_ms=claim_time,
    )
    if state == "claimed":
        return
    store.update_live_execution(
        operation_id=operation_id,
        state="broadcast_pending",
        transaction_hash=transaction_hash,
        updated_at_ms=claim_time + 1,
    )
    if state == "submitted":
        store.update_live_execution(
            operation_id=operation_id,
            state="submitted",
            transaction_hash=transaction_hash,
            updated_at_ms=claim_time + 2,
        )


def test_reconciliation_does_not_unlock_a_hash_not_seen_by_rpc(tmp_path, monkeypatch) -> None:
    from core.runtime_store import RuntimeStore

    now = time.time_ns() // 1_000_000
    store = RuntimeStore(f"sqlite:///{tmp_path / 'reconcile-unseen.sqlite3'}")
    store.put_secret("BASE_RPC_URL", "encrypted-rpc", now)
    operation_id = "swap:unseen-transaction"
    tx_hash = "0x" + "b" * 64
    _claim_live_operation(
        store, operation_id=operation_id, state="submitted", transaction_hash=tx_hash
    )
    service = LiveTradeService(store, _FakeVault(), RuntimeSettings())

    monkeypatch.setattr(
        LiveTradeService,
        "_read_transaction_status",
        staticmethod(lambda rpc, tx: {"status": "not_seen_unresolved"}),
    )
    result = asyncio.run(service.reconcile_operation(
        operation_id=operation_id, owner="operator"
    ))

    assert result["status"] == "not_seen_unresolved"
    assert result["retryable"] is False
    assert store.live_execution(operation_id)["state"] == "submitted"
    assert store.claim_live_execution(
        operation_id="swap:other",
        quote_id="quote-other",
        owner="operator",
        wallet_address="0x0000000000000000000000000000000000000001",
        operation="swap",
        created_at_ms=now + 10,
    ) is False
    store.close()


def test_reconciliation_releases_wallet_only_after_finalized_head(tmp_path, monkeypatch) -> None:
    from core.runtime_store import RuntimeStore

    now = time.time_ns() // 1_000_000
    store = RuntimeStore(f"sqlite:///{tmp_path / 'reconcile-confirmed.sqlite3'}")
    store.put_secret("BASE_RPC_URL", "encrypted-rpc", now)
    operation_id = "swap:confirmed-transaction"
    tx_hash = "0x" + "c" * 64
    _claim_live_operation(
        store, operation_id=operation_id, state="submitted", transaction_hash=tx_hash
    )
    service = LiveTradeService(store, _FakeVault(), RuntimeSettings())
    monkeypatch.setattr(
        LiveTradeService,
        "_read_transaction_status",
        staticmethod(lambda rpc, tx: {
            "status": "confirmed",
            "block_number": 100,
            "confirmations": 120,
            "safe_confirmations": 60,
            "safe_block_number": 159,
            "finalized_confirmations": 12,
            "finalized_block_number": 111,
            "finality_policy": "base_finalized_block_tag",
            "gas_used": 21_000,
            "effective_gas_price_wei": 1,
        }),
    )

    result = asyncio.run(service.reconcile_operation(
        operation_id=operation_id, owner="operator"
    ))

    assert result["status"] == "confirmed"
    assert result["finality_policy"] == "base_finalized_block_tag"
    assert result["finalized_confirmations"] == 12
    assert store.live_execution(operation_id)["state"] == "confirmed"
    assert store.claim_live_execution(
        operation_id="swap:after-finality",
        quote_id="quote-after",
        owner="operator",
        wallet_address="0x0000000000000000000000000000000000000001",
        operation="swap",
        created_at_ms=now + 20,
    ) is True
    store.close()


def test_stale_pre_sign_claim_can_be_reconciled_as_aborted(tmp_path) -> None:
    from core.runtime_store import RuntimeStore

    now = time.time_ns() // 1_000_000
    store = RuntimeStore(f"sqlite:///{tmp_path / 'reconcile-abort.sqlite3'}")
    operation_id = "swap:stale-before-sign"
    _claim_live_operation(
        store,
        operation_id=operation_id,
        state="claimed",
        created_at_ms=now - 130_000,
    )
    service = LiveTradeService(store, _FakeVault(), RuntimeSettings())

    result = asyncio.run(service.reconcile_operation(
        operation_id=operation_id, owner="operator"
    ))

    assert result == {
        "operation_id": operation_id,
        "status": "aborted",
        "retryable": True,
    }
    assert store.live_execution(operation_id)["state"] == "aborted"
    store.close()



def test_live_worker_reuses_pending_quote_until_operator_approves(tmp_path, monkeypatch) -> None:
    from core.runtime_store import RuntimeStore
    now = time.time_ns() // 1_000_000
    store = RuntimeStore(f"sqlite:///{tmp_path / 'worker-pending.sqlite3'}")
    pending = {
        "quote_id": "worker-quote-stable",
        "owner": "worker",
        "side": "buy",
        "signal_id": "candle-signal-1",
        "expires_at_ms": now + 30_000,
        "allowance_sufficient": False,
        "risk_response": {"approved": True},
        "quote": {"amount_in": "10"},
    }
    store.put_setting("pending_live_quote:worker", pending, now)
    store.put_setting("live_armed", True, now)
    store.put_setting("live_arm_expires_at_ms", now + 60_000, now)
    store.put_setting("live_risk_monitor_heartbeat_ms", now, now)
    service = LiveTradeService(store, _FakeVault(), RuntimeSettings(
        trading_mode="live",
        automation_enabled=True,
        pool_address="0x0000000000000000000000000000000000000011",
        base_token_address="0x0000000000000000000000000000000000000022",
    ))
    monkeypatch.setenv("LIVE_TRADING_FEATURE_ENABLED", "true")

    async def unexpected_create_quote(**kwargs):
        raise AssertionError("a valid pending approval quote must be reused")

    monkeypatch.setattr(service, "create_quote", unexpected_create_quote)

    result = asyncio.run(service.execute_automatic(
        signal_id="candle-signal-1", side="buy"
    ))
    assert result == {
        "status": "allowance_required",
        "retryable": True,
        "quote_id": "worker-quote-stable",
    }
    assert store.get_setting("pending_live_quote:worker")["quote_id"] == "worker-quote-stable"
    store.close()



def test_reconciled_approval_refreshes_pending_allowance_flag(tmp_path, monkeypatch) -> None:
    from core.runtime_store import RuntimeStore

    now = time.time_ns() // 1_000_000
    store = RuntimeStore(f"sqlite:///{tmp_path / 'approval-refresh.sqlite3'}")
    store.put_secret("BASE_RPC_URL", "encrypted-rpc", now)
    quote_id = "approval-quote-123456"
    operation_id = f"approval:{quote_id}"
    tx_hash = "0x" + "d" * 64
    wallet = "0x0000000000000000000000000000000000000001"
    token = "0x0000000000000000000000000000000000000002"
    router = "0x0000000000000000000000000000000000000003"
    assert store.claim_live_execution(
        operation_id=operation_id,
        quote_id=quote_id,
        owner="operator",
        wallet_address=wallet,
        operation="approval",
        created_at_ms=now,
    )
    store.update_live_execution(
        operation_id=operation_id,
        state="broadcast_pending",
        transaction_hash=tx_hash,
        updated_at_ms=now + 1,
    )
    store.update_live_execution(
        operation_id=operation_id,
        state="submitted",
        transaction_hash=tx_hash,
        updated_at_ms=now + 2,
    )
    pending = {
        "quote_id": quote_id,
        "expires_at_ms": now + 45_000,
        "allowance_sufficient": False,
        "quote": {"token_in": token, "amount_in_raw": 100},
    }
    store.put_setting("pending_live_quote:operator", pending, now)
    service = LiveTradeService(
        store,
        _FakeVault(),
        RuntimeSettings(router_address=router),
    )
    monkeypatch.setattr(
        LiveTradeService,
        "_read_transaction_status",
        staticmethod(lambda rpc, tx: {
            "status": "confirmed",
            "block_number": 100,
            "confirmations": 120,
            "safe_confirmations": 60,
            "safe_block_number": 159,
            "finalized_confirmations": 12,
            "finalized_block_number": 111,
            "finality_policy": "base_finalized_block_tag",
            "gas_used": 21_000,
            "effective_gas_price_wei": 1,
        }),
    )
    monkeypatch.setattr(
        LiveTradeService,
        "_read_token_allowance",
        staticmethod(lambda rpc, token_address, wallet_address, spender: 100),
    )

    result = asyncio.run(service.reconcile_operation(
        operation_id=operation_id, owner="operator"
    ))
    assert result["status"] == "confirmed"
    refreshed = store.get_setting("pending_live_quote:operator")
    assert refreshed["allowance_sufficient"] is True
    assert refreshed["approval_transaction_hash"] == tx_hash
    store.close()



def test_stale_live_risk_monitor_blocks_new_manual_transactions(monkeypatch) -> None:
    monkeypatch.setenv("LIVE_TRADING_FEATURE_ENABLED", "true")
    now = time.time_ns() // 1_000_000
    service = build_service(expires_at_ms=now + 60_000)
    service.store.values["live_risk_monitor_heartbeat_ms"] = now - 120_001

    with pytest.raises(LiveTradeServiceError, match="risk monitor heartbeat is stale"):
        service._require_armed()


def test_worker_keeps_live_risk_monitor_running_with_automation_stopped(
    tmp_path, monkeypatch
) -> None:
    from apps.worker.runner import worker_cycle
    from core.execution.live_service import LiveTradeService
    from core.runtime_store import RuntimeStore

    now = time.time_ns() // 1_000_000
    store = RuntimeStore(f"sqlite:///{tmp_path / 'live-monitor-loop.sqlite3'}")
    settings = RuntimeSettings(
        trading_mode="live",
        automation_enabled=False,
        pool_address="0x0000000000000000000000000000000000000011",
        base_token_address="0x0000000000000000000000000000000000000022",
    )
    store.put_setting("runtime_settings", settings.model_dump(mode="json"), now)
    store.put_setting("live_armed", True, now)
    store.put_setting("live_arm_expires_at_ms", now + 60_000, now)
    monkeypatch.setenv("LIVE_TRADING_FEATURE_ENABLED", "true")
    calls: list[str] = []

    async def monitor(self):
        calls.append("tick")
        return {"risk_paused": False}

    monkeypatch.setattr(LiveTradeService, "monitor_live_risk", monitor)
    next_delay = asyncio.run(worker_cycle(store, _FakeVault()))

    assert next_delay == 15
    assert calls == ["tick"]
    store.close()



def test_live_drawdown_peak_survives_utc_day_rollover(tmp_path) -> None:
    from core.runtime_store import RuntimeStore

    store = RuntimeStore(f"sqlite:///{tmp_path / 'live-drawdown-days.sqlite3'}")
    service = LiveTradeService(store, _FakeVault(), RuntimeSettings())
    current_day_start = (
        (time.time_ns() // 1_000_000) // 86_400_000
    ) * 86_400_000
    first_day_ms = current_day_start + 1_000

    first_loss, first_drawdown = service._update_live_risk_state(
        wallet_address="0x0000000000000000000000000000000000000001",
        equity=Decimal("10000"),
        now_ms=first_day_ms,
    )
    assert first_loss == Decimal("0")
    assert first_drawdown == Decimal("0")

    next_day_ms = current_day_start + 86_400_000 + 1_000
    daily_loss, drawdown = service._update_live_risk_state(
        wallet_address="0x0000000000000000000000000000000000000001",
        equity=Decimal("9000"),
        now_ms=next_day_ms,
    )

    assert daily_loss == Decimal("0")
    assert drawdown == Decimal("0.1")
    store.close()



def test_reconciliation_keeps_wallet_locked_until_base_finalized_head(
    tmp_path, monkeypatch
) -> None:
    from core.runtime_store import RuntimeStore

    now = time.time_ns() // 1_000_000
    store = RuntimeStore(f"sqlite:///{tmp_path / 'finality-pending.sqlite3'}")
    store.put_secret("BASE_RPC_URL", "encrypted-rpc", now)
    operation_id = "swap:base-not-finalized"
    tx_hash = "0x" + "e" * 64
    _claim_live_operation(
        store, operation_id=operation_id, state="submitted", transaction_hash=tx_hash
    )
    service = LiveTradeService(store, _FakeVault(), RuntimeSettings())
    monkeypatch.setattr(
        LiveTradeService,
        "_read_transaction_status",
        staticmethod(lambda rpc, tx: {
            "status": "included_pending_finality",
            "block_number": 100,
            "confirmations": 500,
            "safe_confirmations": 300,
            "safe_block_number": 399,
            "finalized_confirmations": 0,
            "finalized_block_number": 99,
        }),
    )

    result = asyncio.run(service.reconcile_operation(
        operation_id=operation_id, owner="operator"
    ))

    assert result["status"] == "included_pending_finality"
    assert result["retryable"] is False
    assert store.live_execution(operation_id)["state"] == "submitted"
    assert store.claim_live_execution(
        operation_id="swap:must-wait-for-finality",
        quote_id="quote-after-finality",
        owner="operator",
        wallet_address="0x0000000000000000000000000000000000000001",
        operation="swap",
        created_at_ms=now + 10,
    ) is False
    store.close()


def test_rpc_without_finalized_tag_never_releases_live_wallet_lock(tmp_path, monkeypatch) -> None:
    from core.runtime_store import RuntimeStore

    now = time.time_ns() // 1_000_000
    store = RuntimeStore(f"sqlite:///{tmp_path / 'finality-rpc-missing.sqlite3'}")
    store.put_secret("BASE_RPC_URL", "encrypted-rpc", now)
    operation_id = "swap:finality-tag-missing"
    tx_hash = "0x" + "f" * 64
    _claim_live_operation(
        store, operation_id=operation_id, state="submitted", transaction_hash=tx_hash
    )
    service = LiveTradeService(store, _FakeVault(), RuntimeSettings())

    def unavailable_finality(rpc_url: str, transaction_hash: str):
        raise LiveTradeServiceError("Base RPC does not expose safe/finalized block state")

    monkeypatch.setattr(
        LiveTradeService, "_read_transaction_status", staticmethod(unavailable_finality)
    )
    with pytest.raises(LiveTradeServiceError, match="finalized block state"):
        asyncio.run(service.reconcile_operation(
            operation_id=operation_id, owner="operator"
        ))

    assert store.live_execution(operation_id)["state"] == "submitted"
    assert store.claim_live_execution(
        operation_id="swap:must-remain-locked",
        quote_id="quote-lock",
        owner="operator",
        wallet_address="0x0000000000000000000000000000000000000001",
        operation="swap",
        created_at_ms=now + 20,
    ) is False
    store.close()



def test_base_rpc_reconciliation_requires_finalized_head_and_canonical_hash(
    monkeypatch,
) -> None:
    import core.execution.live_service as live_module

    receipt_hash = bytes.fromhex("11" * 32)

    class FakeEth:
        finalized_number = 99
        canonical_hash = receipt_hash
        block_number = 500
        chain_id = 8453

        def get_transaction_receipt(self, tx_hash):
            return {
                "blockNumber": 100,
                "blockHash": receipt_hash,
                "status": 1,
                "gasUsed": 21_000,
                "effectiveGasPrice": 2,
                "l1Fee": 3,
            }

        def get_block(self, block_identifier):
            if block_identifier == "safe":
                return {"number": 400}
            if block_identifier == "finalized":
                return {"number": self.finalized_number}
            return {"hash": self.canonical_hash}

        def contract(self, address, abi):
            return SimpleNamespace(
                functions=SimpleNamespace(
                    getOperatorFee=lambda gas_used: SimpleNamespace(
                        call=lambda block_identifier: 4
                    )
                )
            )

    class FakeWeb3:
        def __init__(self, provider):
            self.eth = FakeEth()

        def is_connected(self):
            return True

        @staticmethod
        def to_checksum_address(address):
            return address

    monkeypatch.setattr(live_module, "Web3", FakeWeb3)
    monkeypatch.setattr(
        live_module, "HTTPProvider", lambda *args, **kwargs: object()
    )

    pending = LiveTradeService._read_transaction_status(
        "https://base-rpc.example.invalid", "0x" + "aa" * 32
    )
    assert pending["status"] == "included_pending_finality"
    assert pending["finalized_block_number"] == 99

    # Finality, not a large unsafe/safe L2 descendant count, releases the receipt.
    FakeEth.finalized_number = 100
    finalized = LiveTradeService._read_transaction_status(
        "https://base-rpc.example.invalid", "0x" + "aa" * 32
    )
    assert finalized["status"] == "confirmed"
    assert finalized["finality_policy"] == "base_finalized_block_tag"

    FakeEth.canonical_hash = bytes.fromhex("22" * 32)
    reorged = LiveTradeService._read_transaction_status(
        "https://base-rpc.example.invalid", "0x" + "aa" * 32
    )
    assert reorged["status"] == "reorg_detected_unresolved"



def test_runtime_settings_reject_experimental_strategy_in_all_runtime_modes() -> None:
    for mode in ("paper", "live"):
        with pytest.raises(ValueError, match="historical research endpoints"):
            RuntimeSettings(
                trading_mode=mode,
                strategy_id="range-mean-reversion",
            )


def test_live_service_independently_rejects_research_strategy(monkeypatch) -> None:
    monkeypatch.setenv("LIVE_TRADING_FEATURE_ENABLED", "true")
    now = time.time_ns() // 1_000_000
    store = SettingsStore({
        "live_armed": True,
        "live_arm_expires_at_ms": now + 60_000,
        "live_risk_monitor_heartbeat_ms": now,
    })
    unsafe_settings = RuntimeSettings.model_construct(
        trading_mode="live",
        strategy_id="range-mean-reversion",
        automation_enabled=False,
        market_poll_interval_seconds=60,
    )
    service = LiveTradeService(store, None, unsafe_settings)
    with pytest.raises(LiveTradeServiceError, match="Experimental strategies"):
        service._require_armed()
