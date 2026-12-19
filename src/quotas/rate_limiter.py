"""Thread-safe sliding-window rate limiter and concurrency guard."""

from __future__ import annotations

import math
import threading
import time
from collections import deque

from fastapi import HTTPException

from src.contracts.models import RateLimitPolicyV1
from src.quotas.metrics import record_429

DEFAULT_POLICIES: dict[str, RateLimitPolicyV1] = {
    "ip_general": RateLimitPolicyV1(route_key="ip_general", limit=60, window_sec=60),
    "ip_auth": RateLimitPolicyV1(route_key="ip_auth", limit=10, window_sec=60),
    "totp_verify": RateLimitPolicyV1(
        route_key="totp_verify", limit=5, window_sec=900, lockout_sec=900
    ),
    "voice_live_token": RateLimitPolicyV1(
        route_key="voice_live_token", limit=6, window_sec=900, max_concurrent=1
    ),
    "books_upload_hourly": RateLimitPolicyV1(
        route_key="books_upload_hourly", limit=3, window_sec=3600
    ),
    "books_upload_daily": RateLimitPolicyV1(
        route_key="books_upload_daily", limit=5, window_sec=86400
    ),
    "timer_heartbeat": RateLimitPolicyV1(
        route_key="timer_heartbeat", limit=4, window_sec=60
    ),
    "parent_api": RateLimitPolicyV1(route_key="parent_api", limit=30, window_sec=60),
    "packs_api": RateLimitPolicyV1(route_key="packs_api", limit=30, window_sec=60),
    "builder_api": RateLimitPolicyV1(route_key="builder_api", limit=30, window_sec=60),
}


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window rate limiter with concurrency caps."""

    def __init__(self, policies: dict[str, RateLimitPolicyV1] | None = None) -> None:
        self._lock = threading.Lock()
        self._policies: dict[str, RateLimitPolicyV1] = dict(policies or DEFAULT_POLICIES)
        self._buckets: dict[tuple[str, str], deque[float]] = {}
        self._active_concurrency: dict[tuple[str, str], int] = {}

    def get_policy(self, route_key: str) -> RateLimitPolicyV1:
        policy = self._policies.get(route_key)
        if policy is None:
            raise ValueError(f"Unknown rate-limit route_key: {route_key!r}")
        return policy

    def check(
        self,
        route_key: str,
        subject_key: str,
        *,
        limit: int | None = None,
        window_sec: int | None = None,
        now: float | None = None,
    ) -> dict[str, str]:
        """Consume one slot or raise HTTP 429 with Retry-After headers."""
        if limit is None or window_sec is None:
            policy = self.get_policy(route_key)
            eff_limit = policy.limit if limit is None else limit
            eff_window = policy.window_sec if window_sec is None else window_sec
        else:
            eff_limit = limit
            eff_window = window_sec

        current_ts = time.monotonic() if now is None else now
        cutoff = current_ts - eff_window
        bucket_key = (route_key, subject_key)

        with self._lock:
            dq = self._buckets.setdefault(bucket_key, deque())
            while dq and dq[0] <= cutoff:
                dq.popleft()

            if len(dq) >= eff_limit:
                retry_after = max(1, math.ceil(dq[0] + eff_window - current_ts))
                record_429(route_key)
                raise HTTPException(
                    status_code=429,
                    detail={
                        "code": "RATE_LIMIT_EXCEEDED",
                        "route_key": route_key,
                        "retry_after_sec": retry_after,
                    },
                    headers={
                        "Retry-After": str(retry_after),
                        "X-RateLimit-Limit": str(eff_limit),
                        "X-RateLimit-Remaining": "0",
                    },
                )

            dq.append(current_ts)
            remaining = max(0, eff_limit - len(dq))
            return {
                "X-RateLimit-Limit": str(eff_limit),
                "X-RateLimit-Remaining": str(remaining),
            }

    def acquire_concurrency(self, route_key: str, subject_key: str) -> None:
        """Acquire a concurrency slot for routes with max_concurrent caps."""
        policy = self.get_policy(route_key)
        max_conc = policy.max_concurrent
        if max_conc is None:
            return
        bucket_key = (route_key, subject_key)
        with self._lock:
            current = self._active_concurrency.get(bucket_key, 0)
            if current >= max_conc:
                record_429(f"{route_key}:concurrent")
                raise HTTPException(
                    status_code=429,
                    detail={
                        "code": "CONCURRENCY_LIMIT_EXCEEDED",
                        "route_key": route_key,
                        "max_concurrent": max_conc,
                    },
                    headers={
                        "Retry-After": "15",
                        "X-RateLimit-Limit": str(max_conc),
                        "X-RateLimit-Remaining": "0",
                    },
                )
            self._active_concurrency[bucket_key] = current + 1

    def release_concurrency(self, route_key: str, subject_key: str) -> None:
        """Release a previously acquired concurrency slot."""
        bucket_key = (route_key, subject_key)
        with self._lock:
            current = self._active_concurrency.get(bucket_key, 0)
            if current <= 1:
                self._active_concurrency.pop(bucket_key, None)
            else:
                self._active_concurrency[bucket_key] = current - 1

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()
            self._active_concurrency.clear()


_limiter_lock = threading.Lock()
_limiter_instance: SlidingWindowRateLimiter | None = None


def get_rate_limiter() -> SlidingWindowRateLimiter:
    global _limiter_instance
    with _limiter_lock:
        if _limiter_instance is None:
            _limiter_instance = SlidingWindowRateLimiter()
        return _limiter_instance


def reset_rate_limiter_for_tests() -> None:
    global _limiter_instance
    with _limiter_lock:
        if _limiter_instance is not None:
            _limiter_instance.reset()
        else:
            _limiter_instance = SlidingWindowRateLimiter()


def check_rate_limit(
    route_key: str,
    subject_key: str,
    *,
    limit: int | None = None,
    window_sec: int | None = None,
    now: float | None = None,
) -> dict[str, str]:
    """Check and consume a rate-limit token on the shared limiter."""
    return get_rate_limiter().check(
        route_key,
        subject_key,
        limit=limit,
        window_sec=window_sec,
        now=now,
    )
