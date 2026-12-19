"""AES-256-GCM envelope encryption helper for PII and TOTP secrets."""

from __future__ import annotations

import base64
import hashlib
import logging
import os
import threading

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

logger = logging.getLogger("mama.storage.crypto")

_VERSION_PREFIX = "v1:"
_NONCE_LEN = 12
_KEY_LEN = 32
_TEST_KEY_SEED = b"mama-educator-test-pii-envelope-key-v1"

_lock = threading.Lock()
_process_ephemeral_key: bytes | None = None


def _resolve_key() -> bytes:
    """Resolve the 32-byte AES-256-GCM key from env or ephemeral fallback."""
    global _process_ephemeral_key

    raw_b64 = os.getenv("MAMA_PII_KEY_B64", "").strip()
    if raw_b64:
        try:
            key = base64.b64decode(raw_b64, validate=True)
        except Exception as exc:  # pragma: no cover - defensive
            raise ValueError("MAMA_PII_KEY_B64 is not valid base64") from exc
        if len(key) != _KEY_LEN:
            raise ValueError(f"MAMA_PII_KEY_B64 must decode to {_KEY_LEN} bytes")
        return key

    env = os.getenv("MAMA_ENV", "prod").strip().lower()
    if env == "test":
        return hashlib.sha256(_TEST_KEY_SEED).digest()

    with _lock:
        if _process_ephemeral_key is None:
            _process_ephemeral_key = os.urandom(_KEY_LEN)
            logger.warning(
                "pii_key_ephemeral_fallback env=%s",
                env,
            )
        return _process_ephemeral_key


def reset_crypto_cache_for_tests() -> None:
    """Clear the cached ephemeral process key between test cases."""
    global _process_ephemeral_key
    with _lock:
        _process_ephemeral_key = None


def encrypt_pii(plaintext: str, aad: str) -> str:
    """Encrypt UTF-8 plaintext with AES-256-GCM and bind it to AAD."""
    if not isinstance(plaintext, str):
        raise TypeError("plaintext must be str")
    if not aad:
        raise ValueError("aad must be non-empty")

    key = _resolve_key()
    nonce = os.urandom(_NONCE_LEN)
    aesgcm = AESGCM(key)
    ciphertext = aesgcm.encrypt(nonce, plaintext.encode("utf-8"), aad.encode("utf-8"))
    encoded = base64.urlsafe_b64encode(nonce + ciphertext).decode("ascii")
    return f"{_VERSION_PREFIX}{encoded}"


def decrypt_pii(ciphertext: str, aad: str) -> str:
    """Decrypt AES-256-GCM ciphertext produced by encrypt_pii with matching AAD."""
    if not isinstance(ciphertext, str) or not ciphertext.startswith(_VERSION_PREFIX):
        raise ValueError("Unsupported or malformed ciphertext envelope")
    if not aad:
        raise ValueError("aad must be non-empty")

    raw_payload = ciphertext[len(_VERSION_PREFIX) :]
    try:
        blob = base64.urlsafe_b64decode(raw_payload.encode("ascii"))
    except Exception as exc:
        raise ValueError("Malformed base64 payload in ciphertext envelope") from exc

    if len(blob) <= _NONCE_LEN:
        raise ValueError("Ciphertext payload too short")

    nonce = blob[:_NONCE_LEN]
    encrypted = blob[_NONCE_LEN:]
    key = _resolve_key()
    aesgcm = AESGCM(key)
    plaintext_bytes = aesgcm.decrypt(nonce, encrypted, aad.encode("utf-8"))
    return plaintext_bytes.decode("utf-8")
