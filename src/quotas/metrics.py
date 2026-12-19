"""Thread-safe non-PII operational counters for Builder metrics."""

from __future__ import annotations

import threading
from collections import Counter
from typing import Any


class _OperationalMetrics:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._rate_limit_429: Counter[str] = Counter()
        self._auth_anomalies: Counter[str] = Counter()

    def record_429(self, route_key: str) -> None:
        with self._lock:
            self._rate_limit_429[route_key] += 1

    def record_auth_anomaly(self, kind: str) -> None:
        with self._lock:
            self._auth_anomalies[kind] += 1

    def snapshot(self) -> dict[str, Any]:
        with self._lock:
            by_route = dict(self._rate_limit_429)
            anomalies = dict(self._auth_anomalies)
        return {
            "rate_limit_429_total": sum(by_route.values()),
            "rate_limit_429_by_route": by_route,
            "auth_anomalies_total": sum(anomalies.values()),
            "auth_anomalies_by_kind": anomalies,
        }

    def reset(self) -> None:
        with self._lock:
            self._rate_limit_429.clear()
            self._auth_anomalies.clear()


_metrics = _OperationalMetrics()


def record_429(route_key: str) -> None:
    _metrics.record_429(route_key)


def record_auth_anomaly(kind: str) -> None:
    _metrics.record_auth_anomaly(kind)


def get_metrics_snapshot() -> dict[str, Any]:
    return _metrics.snapshot()


def reset_metrics_for_tests() -> None:
    _metrics.reset()
