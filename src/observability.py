"""PII-redacting structured JSON logging and OpenTelemetry tracing helpers."""

from __future__ import annotations

import json
import logging
import os
import re
import sys
from typing import Any

from opentelemetry import trace
from opentelemetry.propagate import extract
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider

SENSITIVE_KEYS: frozenset[str] = frozenset(
    {
        "display_name",
        "child_name",
        "real_name",
        "kms_wrapped_secret",
        "totp_secret",
        "secret",
        "otpauth_uri",
        "backup_codes",
        "hashed_backup_codes",
        "authorization",
        "x-goog-api-key",
        "gemini_api_key",
        "api_key",
        "access_token",
        "auth_token",
        "id_token",
        "password",
        "email",
    }
)

_REDACT_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"AIza[0-9A-Za-z\-_]{35}"),
    re.compile(r"\bAQ\.[0-9A-Za-z\-_]{30,}\b"),
    re.compile(r"ya29\.[0-9A-Za-z\-_]+"),
    re.compile(r"gh[pousr]_[0-9A-Za-z]{20,}"),
    re.compile(r"github_pat_[0-9A-Za-z_]{20,}"),
    re.compile(r"auth_tokens/[A-Za-z0-9\-_\.]+"),
    re.compile(r"Bearer\s+[A-Za-z0-9\-_\.]+", re.IGNORECASE),
    re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}"),
)

_REDACTED = "[REDACTED]"


def scrub_text(text: str) -> str:
    """Redact credentials, tokens, auth_tokens, and email addresses from strings."""
    cleaned = text
    for pattern in _REDACT_PATTERNS:
        cleaned = pattern.sub(_REDACTED, cleaned)
    return cleaned


def scrub_pii(value: Any, *, key_name: str | None = None) -> Any:
    """Recursively scrub PII and secrets from mappings, sequences, and strings."""
    if key_name is not None and key_name.lower() in SENSITIVE_KEYS:
        return _REDACTED
    if isinstance(value, dict):
        return {k: scrub_pii(v, key_name=str(k)) for k, v in value.items()}
    if isinstance(value, list):
        return [scrub_pii(item) for item in value]
    if isinstance(value, tuple):
        return tuple(scrub_pii(item) for item in value)
    if isinstance(value, str):
        return scrub_text(value)
    return value


class PiiRedactingJsonFormatter(logging.Formatter):
    """Structured JSON stdout formatter compatible with GCP Cloud Logging."""

    def format(self, record: logging.LogRecord) -> str:
        span_ctx = trace.get_current_span().get_span_context()
        payload: dict[str, Any] = {
            "severity": record.levelname,
            "message": scrub_text(record.getMessage()),
            "logger": record.name,
        }
        extra_fields = getattr(record, "structured", None)
        if isinstance(extra_fields, dict):
            payload.update(scrub_pii(extra_fields))
        if span_ctx.is_valid:
            payload["logging.googleapis.com/trace"] = (
                f"projects/{os.getenv('GCP_PROJECT', '')}/traces/{span_ctx.trace_id:032x}"
            )
            payload["logging.googleapis.com/spanId"] = f"{span_ctx.span_id:016x}"
        return json.dumps(payload, default=str)


def configure_logging(logger_name: str = "mama.service") -> logging.Logger:
    """Install the PII-redacting JSON formatter on the root stdout handler."""
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(PiiRedactingJsonFormatter())
    root = logging.getLogger()
    root.handlers.clear()
    root.addHandler(handler)
    root.setLevel(logging.INFO)
    return logging.getLogger(logger_name)


def configure_tracing(service_name: str | None = None) -> trace.Tracer:
    """Configure OpenTelemetry TracerProvider safely (idempotent across reloads)."""
    resolved = service_name or os.getenv("OTEL_SERVICE_NAME", "mama-api")
    current = trace.get_tracer_provider()
    if not isinstance(current, TracerProvider):
        provider = TracerProvider(resource=Resource.create({"service.name": resolved}))
        trace.set_tracer_provider(provider)
    return trace.get_tracer(resolved)


def extract_trace_context(headers: Any) -> Any:
    """Extract W3C traceparent context from incoming HTTP headers."""
    return extract(headers)
