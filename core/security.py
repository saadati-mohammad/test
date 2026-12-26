"""Password, session-token and at-rest secret encryption primitives."""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
import secrets

from cryptography.fernet import Fernet, InvalidToken


class SecurityConfigurationError(RuntimeError):
    """The application cannot start with an unsafe secret configuration."""


class SecretVault:
    """Encrypts RPC credentials and signer keys with an external master secret."""

    def __init__(self, master_secret: str | None = None) -> None:
        secret = master_secret or os.getenv("APP_ENCRYPTION_KEY", "")
        if len(secret.encode("utf-8")) < 32:
            raise SecurityConfigurationError(
                "APP_ENCRYPTION_KEY must contain at least 32 bytes"
            )
        derived = hashlib.sha256(secret.encode("utf-8")).digest()
        key = base64.urlsafe_b64encode(derived)
        self._fernet = Fernet(key)

    def encrypt(self, plaintext: str) -> str:
        if not plaintext:
            raise ValueError("secret value cannot be empty")
        return self._fernet.encrypt(plaintext.encode("utf-8")).decode("ascii")

    def decrypt(self, ciphertext: str) -> str:
        try:
            return self._fernet.decrypt(ciphertext.encode("ascii")).decode("utf-8")
        except (InvalidToken, UnicodeError, ValueError) as exc:
            raise SecurityConfigurationError(
                "stored secret cannot be decrypted; check APP_ENCRYPTION_KEY"
            ) from exc


def hash_password(password: str, *, salt: bytes | None = None) -> str:
    if len(password) < 14:
        raise ValueError("password must be at least 14 characters")
    if len(password) > 1024:
        raise ValueError("password exceeds maximum length")
    used_salt = salt or secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"),
        salt=used_salt,
        n=2**15,
        r=8,
        p=1,
        maxmem=128 * 1024 * 1024,
        dklen=32,
    )
    return "scrypt$32768$8$1$" + base64.urlsafe_b64encode(used_salt + digest).decode("ascii")


def verify_password(password: str, encoded: str) -> bool:
    try:
        algorithm, n, r, p, payload = encoded.split("$", 4)
        if algorithm != "scrypt" or (n, r, p) != ("32768", "8", "1"):
            return False
        raw = base64.urlsafe_b64decode(payload.encode("ascii"))
        salt, expected = raw[:16], raw[16:]
        if len(salt) != 16 or len(expected) != 32:
            return False
        actual = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=2**15,
            r=8,
            p=1,
            maxmem=128 * 1024 * 1024,
            dklen=32
        )
        return hmac.compare_digest(actual, expected)
    except (ValueError, TypeError):
        return False


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def new_session_tokens() -> tuple[str, str]:
    return secrets.token_urlsafe(48), secrets.token_urlsafe(32)


def constant_time_equal(left: str, right: str) -> bool:
    return hmac.compare_digest(left.encode("utf-8"), right.encode("utf-8"))
