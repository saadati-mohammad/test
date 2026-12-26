from __future__ import annotations

import pytest

from core.runtime_store import RuntimeStore
from core.security import (
    SecretVault,
    SecurityConfigurationError,
    hash_password,
    token_hash,
    verify_password,
)


def test_runtime_store_settings_secrets_events_and_sessions(tmp_path) -> None:
    store = RuntimeStore(f"sqlite:///{tmp_path / 'runtime.sqlite3'}")
    assert store.ping() is True
    assert store.admin_exists() is False

    store.create_admin("operator", hash_password("very-long-test-password-2026"), 1000)
    assert store.admin_exists() is True
    assert verify_password(
        "very-long-test-password-2026",
        store.get_admin("operator")["password_hash"],
    )
    assert not verify_password("wrong-password", store.get_admin("operator")["password_hash"])

    store.put_setting("runtime", {"trading_mode": "paper"}, 1000)
    assert store.get_setting("runtime") == {"trading_mode": "paper"}

    store.put_secret("WALLET_PRIVATE_KEY", "encrypted-content", 1000)
    assert store.secret_names() == {"WALLET_PRIVATE_KEY"}
    assert store.get_secret("WALLET_PRIVATE_KEY") == "encrypted-content"

    store.create_session(
        session_hash=token_hash("session-token"),
        username="operator",
        csrf_hash=token_hash("csrf-token"),
        created_at_ms=1000,
        expires_at_ms=5000,
    )
    assert store.get_session(token_hash("session-token"), 2000)["username"] == "operator"
    assert store.get_session(token_hash("session-token"), 6000) is None
    store.close()


def test_live_execution_claim_is_durable_and_retryable_only_after_abort(tmp_path) -> None:
    store = RuntimeStore(f"sqlite:///{tmp_path / 'live-claims.sqlite3'}")
    claim = {
        "operation_id": "swap:quote-123456789",
        "quote_id": "quote-123456789",
        "owner": "operator",
        "wallet_address": "0x0000000000000000000000000000000000000001",
        "operation": "swap",
        "created_at_ms": 1000,
    }
    assert store.claim_live_execution(**claim) is True
    assert store.claim_live_execution(**claim) is False
    second_claim = {
        **claim,
        "operation_id": "swap:another-quote",
        "quote_id": "another-quote",
    }
    assert store.claim_live_execution(**second_claim) is False

    tx_hash = "0x" + "a" * 64
    store.update_live_execution(
        operation_id=claim["operation_id"],
        state="broadcast_pending",
        transaction_hash=tx_hash,
        updated_at_ms=1100,
    )
    pending = store.live_execution(claim["operation_id"])
    assert pending is not None
    assert pending["state"] == "broadcast_pending"
    assert pending["transaction_hash"] == tx_hash
    assert store.claim_live_execution(**claim) is False

    store.update_live_execution(
        operation_id=claim["operation_id"],
        state="submitted",
        transaction_hash=tx_hash,
        updated_at_ms=1150,
    )
    store.update_live_execution(
        operation_id=claim["operation_id"],
        state="confirmed",
        transaction_hash=tx_hash,
        updated_at_ms=1200,
    )
    assert store.claim_live_execution(**claim) is False
    assert store.claim_live_execution(**second_claim) is True

    store.close()


def test_live_execution_hash_cannot_be_changed_or_cleared(tmp_path) -> None:
    from core.runtime_store import RuntimeStoreError

    store = RuntimeStore(f"sqlite:///{tmp_path / 'immutable-live-hash.sqlite3'}")
    claim = {
        "operation_id": "swap:immutable-quote-123",
        "quote_id": "immutable-quote-123",
        "owner": "operator",
        "wallet_address": "0x0000000000000000000000000000000000000001",
        "operation": "swap",
        "created_at_ms": 1000,
    }
    assert store.claim_live_execution(**claim)
    first_hash = "0x" + "a" * 64
    second_hash = "0x" + "b" * 64
    store.update_live_execution(
        operation_id=claim["operation_id"],
        state="broadcast_pending",
        transaction_hash=first_hash,
        updated_at_ms=1100,
    )
    with pytest.raises(RuntimeStoreError, match="state transition"):
        store.update_live_execution(
            operation_id=claim["operation_id"],
            state="submitted",
            transaction_hash=second_hash,
            updated_at_ms=1200,
        )
    with pytest.raises(RuntimeStoreError, match="state transition"):
        store.update_live_execution(
            operation_id=claim["operation_id"],
            state="submitted",
            transaction_hash=None,
            updated_at_ms=1300,
        )
    assert store.live_execution(claim["operation_id"])["transaction_hash"] == first_hash
    assert store.claim_live_execution(
        operation_id="swap:other-while-locked",
        quote_id="other-while-locked",
        owner="operator",
        wallet_address=claim["wallet_address"],
        operation="swap",
        created_at_ms=1400,
    ) is False
    store.close()


def test_live_execution_claim_can_retry_after_pre_sign_abort(tmp_path) -> None:
    store = RuntimeStore(f"sqlite:///{tmp_path / 'live-abort.sqlite3'}")
    claim = {
        "operation_id": "swap:quote-abcdef123456",
        "quote_id": "quote-abcdef123456",
        "owner": "operator",
        "wallet_address": "0x0000000000000000000000000000000000000001",
        "operation": "swap",
        "created_at_ms": 1000,
    }
    assert store.claim_live_execution(**claim) is True
    store.update_live_execution(
        operation_id=claim["operation_id"],
        state="aborted",
        transaction_hash=None,
        updated_at_ms=1100,
    )
    assert store.claim_live_execution(**claim) is True
    store.close()


def test_vault_encrypts_and_decrypts_without_returning_plaintext() -> None:
    vault = SecretVault("local-test-master-key-with-more-than-32-bytes")
    encrypted = vault.encrypt("https://rpc.example.invalid/?api-key=top-secret")
    assert "top-secret" not in encrypted
    assert vault.decrypt(encrypted) == "https://rpc.example.invalid/?api-key=top-secret"


def test_vault_rejects_wrong_master_secret() -> None:
    encrypted = SecretVault("first-test-master-secret-with-more-than-32-bytes").encrypt(
        "0x" + "1" * 64
    )
    vault = SecretVault("second-test-master-secret-with-more-than-32-bytes")
    with pytest.raises(SecurityConfigurationError):
        vault.decrypt(encrypted)
