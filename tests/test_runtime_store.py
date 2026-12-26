from __future__ import annotations

from core.runtime_store import RuntimeStore
from core.security import SecretVault, hash_password, token_hash, verify_password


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
    import pytest
    from core.security import SecurityConfigurationError

    with pytest.raises(SecurityConfigurationError):
        vault.decrypt(encrypted)
