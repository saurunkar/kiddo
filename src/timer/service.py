"""Transactional, reboot-safe per-child daily TimerLedger service."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from src.contracts.models import LockState, TimerLedger
from src.quotas.quota_service import current_date_ist
from src.storage.repository import StorageBackend

SOFT_WRAP_WINDOW_SEC = 120
TIMER_LEASE_DURATION_SEC = 20


def ledger_doc_key(family_id: str, child_id: str, date_ist: str) -> str:
    return f"{family_id}:{child_id}:{date_ist}"


def lease_state_key(family_id: str, child_id: str, date_ist: str) -> str:
    return f"timer_lease:{family_id}:{child_id}:{date_ist}"


def _normalize_utc(dt: datetime | None = None) -> datetime:
    resolved = dt or datetime.now(timezone.utc)
    return resolved if resolved.tzinfo is not None else resolved.replace(tzinfo=timezone.utc)


def _parse_iso_utc(raw: str | datetime) -> datetime:
    if isinstance(raw, datetime):
        return raw if raw.tzinfo is not None else raw.replace(tzinfo=timezone.utc)
    parsed = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
    return parsed if parsed.tzinfo is not None else parsed.replace(tzinfo=timezone.utc)


def _persist_timer_lease(
    storage: StorageBackend,
    *,
    family_id: str,
    child_id: str,
    date_ist: str,
    boot_id: str,
    active: bool,
    now_utc: datetime,
) -> dict[str, Any]:
    started_iso = now_utc.isoformat().replace("+00:00", "Z")
    until_dt = (
        now_utc + timedelta(seconds=TIMER_LEASE_DURATION_SEC)
        if active
        else now_utc
    )
    until_iso = until_dt.isoformat().replace("+00:00", "Z")
    lease_doc = {
        "family_id": family_id,
        "child_id": child_id,
        "date_ist": date_ist,
        "boot_id": boot_id,
        "active": active,
        "lease_started_utc": started_iso,
        "lease_until_utc": until_iso,
    }
    storage.put_global_state(lease_state_key(family_id, child_id, date_ist), lease_doc)
    return lease_doc


def get_timer_lease(
    storage: StorageBackend,
    family_id: str,
    child_id: str,
    *,
    date_ist: str | None = None,
) -> dict[str, Any] | None:
    """Return the active/inactive 20s timer lease state for a child on date_ist."""
    day = date_ist or current_date_ist()
    return storage.get_global_state(lease_state_key(family_id, child_id, day))


def compute_lock_state(consumed_sec: int, cap_minutes: int) -> LockState:
    """Compute ACTIVE / SOFT_WRAP / LOCKED state from consumed seconds and daily cap."""
    cap_sec = cap_minutes * 60
    if consumed_sec >= cap_sec:
        return LockState.LOCKED
    if consumed_sec >= max(0, cap_sec - SOFT_WRAP_WINDOW_SEC):
        return LockState.SOFT_WRAP
    return LockState.ACTIVE


def _default_cap_minutes(storage: StorageBackend, family_id: str, child_id: str) -> int:
    child_doc = storage.get_child(child_id)
    if child_doc and child_doc.get("family_id") == family_id:
        cap = int(child_doc.get("cap_minutes", 15))
        return max(1, min(30, cap))
    family_doc = storage.get_family(family_id)
    if family_doc:
        cap = int(family_doc.get("default_cap_minutes", 15))
        return max(1, min(30, cap))
    return 15


def get_or_init_ledger(
    storage: StorageBackend,
    family_id: str,
    child_id: str,
    *,
    date_ist: str | None = None,
) -> TimerLedger:
    """Return today's TimerLedger, initializing it from child/family cap if absent."""
    day = date_ist or current_date_ist()
    key = ledger_doc_key(family_id, child_id, day)
    default_cap = _default_cap_minutes(storage, family_id, child_id)

    def _updater(current: dict[str, Any] | None) -> tuple[dict[str, Any], TimerLedger]:
        if current is None:
            ledger = TimerLedger(
                family_id=family_id,
                child_id=child_id,
                date_ist=day,
                cap_minutes=default_cap,
                consumed_sec=0,
                last_monotonic_ms=0,
                boot_id="boot-0",
                paused=False,
                lock_state=LockState.ACTIVE,
                override_count=0,
            )
            return ledger.model_dump(mode="json"), ledger
        ledger = TimerLedger.model_validate(current)
        return ledger.model_dump(mode="json"), ledger

    return storage.update_in_transaction("timer_ledgers", key, _updater)


def apply_heartbeat(
    storage: StorageBackend,
    family_id: str,
    child_id: str,
    *,
    boot_id: str,
    monotonic_ms: int,
    paused: bool | None = None,
    date_ist: str | None = None,
    now_utc: datetime | None = None,
) -> TimerLedger:
    """Apply a monotonic device heartbeat with rollback clamping and 20s lease reconciliation."""
    if monotonic_ms < 0:
        raise ValueError("monotonic_ms must be non-negative")
    now = _normalize_utc(now_utc)
    day = date_ist or current_date_ist(now)
    key = ledger_doc_key(family_id, child_id, day)
    lease_key = lease_state_key(family_id, child_id, day)
    default_cap = _default_cap_minutes(storage, family_id, child_id)
    prior_lease = storage.get_global_state(lease_key)

    def _updater(current: dict[str, Any] | None) -> tuple[dict[str, Any], TimerLedger]:
        if current is None:
            initial_paused = bool(paused) if paused is not None else False
            ledger = TimerLedger(
                family_id=family_id,
                child_id=child_id,
                date_ist=day,
                cap_minutes=default_cap,
                consumed_sec=0,
                last_monotonic_ms=monotonic_ms,
                boot_id=boot_id,
                paused=initial_paused,
                lock_state=compute_lock_state(0, default_cap),
                override_count=0,
            )
            return ledger.model_dump(mode="json"), ledger

        ledger = TimerLedger.model_validate(current)
        was_paused = ledger.paused
        eff_paused = was_paused if paused is None else paused
        consumed = ledger.consumed_sec
        last_mono = ledger.last_monotonic_ms
        cur_boot = ledger.boot_id

        if cur_boot != boot_id:
            # Browser refresh (F5) or device reboot: reconcile any active 20s server lease
            # so elapsed wall-clock play time (capped at 20s) is never lost on reload.
            if (
                not was_paused
                and ledger.lock_state != LockState.LOCKED
                and prior_lease is not None
                and prior_lease.get("active") is True
                and prior_lease.get("lease_started_utc")
                and prior_lease.get("lease_until_utc")
            ):
                lease_started = _parse_iso_utc(prior_lease["lease_started_utc"])
                lease_until = _parse_iso_utc(prior_lease["lease_until_utc"])
                capped_until = min(
                    lease_until,
                    lease_started + timedelta(seconds=TIMER_LEASE_DURATION_SEC),
                )
                effective_end = min(now, capped_until)
                reconciled_sec = max(
                    0,
                    min(
                        TIMER_LEASE_DURATION_SEC,
                        int((effective_end - lease_started).total_seconds()),
                    ),
                )
                if reconciled_sec > 0:
                    cap_sec = ledger.cap_minutes * 60
                    consumed = min(consumed + reconciled_sec, cap_sec)
            cur_boot = boot_id
            last_mono = monotonic_ms
        elif monotonic_ms < last_mono:
            # Rollback attempt on the same boot_id: ignore completely (keep watermark).
            pass
        else:
            delta_ms = monotonic_ms - last_mono
            if eff_paused or was_paused:
                # Paused intervals never accumulate active time.
                last_mono = monotonic_ms
            else:
                delta_sec = delta_ms // 1000
                if delta_sec > 0:
                    cap_sec = ledger.cap_minutes * 60
                    consumed = min(consumed + delta_sec, cap_sec)
                    last_mono += delta_sec * 1000

        updated = ledger.model_copy(
            update={
                "boot_id": cur_boot,
                "last_monotonic_ms": last_mono,
                "consumed_sec": consumed,
                "paused": eff_paused,
                "lock_state": compute_lock_state(consumed, ledger.cap_minutes),
            }
        )
        return updated.model_dump(mode="json"), updated

    result = storage.update_in_transaction("timer_ledgers", key, _updater)
    lease_active = (not result.paused) and (result.lock_state != LockState.LOCKED)
    _persist_timer_lease(
        storage,
        family_id=family_id,
        child_id=child_id,
        date_ist=day,
        boot_id=result.boot_id,
        active=lease_active,
        now_utc=now,
    )
    return result


def set_paused(
    storage: StorageBackend,
    family_id: str,
    child_id: str,
    *,
    paused: bool,
    date_ist: str | None = None,
    now_utc: datetime | None = None,
) -> TimerLedger:
    """Pause or resume a child's daily timer ledger and update 20s lease state."""
    now = _normalize_utc(now_utc)
    day = date_ist or current_date_ist(now)
    key = ledger_doc_key(family_id, child_id, day)
    default_cap = _default_cap_minutes(storage, family_id, child_id)

    def _updater(current: dict[str, Any] | None) -> tuple[dict[str, Any], TimerLedger]:
        if current is None:
            ledger = TimerLedger(
                family_id=family_id,
                child_id=child_id,
                date_ist=day,
                cap_minutes=default_cap,
                paused=paused,
                lock_state=compute_lock_state(0, default_cap),
            )
        else:
            ledger = TimerLedger.model_validate(current).model_copy(
                update={"paused": paused}
            )
        return ledger.model_dump(mode="json"), ledger

    result = storage.update_in_transaction("timer_ledgers", key, _updater)
    lease_active = (not result.paused) and (result.lock_state != LockState.LOCKED)
    _persist_timer_lease(
        storage,
        family_id=family_id,
        child_id=child_id,
        date_ist=day,
        boot_id=result.boot_id,
        active=lease_active,
        now_utc=now,
    )
    return result


def apply_override(
    storage: StorageBackend,
    family_id: str,
    child_id: str,
    *,
    cap_minutes: int,
    date_ist: str | None = None,
) -> TimerLedger:
    """Parent-only same-day cap adjustment (1..30m), incrementing override_count."""
    if not (1 <= cap_minutes <= 30):
        raise ValueError("cap_minutes must be between 1 and 30")
    day = date_ist or current_date_ist()
    key = ledger_doc_key(family_id, child_id, day)

    def _updater(current: dict[str, Any] | None) -> tuple[dict[str, Any], TimerLedger]:
        if current is None:
            consumed = 0
            ledger = TimerLedger(
                family_id=family_id,
                child_id=child_id,
                date_ist=day,
                cap_minutes=cap_minutes,
                consumed_sec=consumed,
                lock_state=compute_lock_state(consumed, cap_minutes),
                override_count=1,
            )
        else:
            existing = TimerLedger.model_validate(current)
            ledger = existing.model_copy(
                update={
                    "cap_minutes": cap_minutes,
                    "override_count": existing.override_count + 1,
                    "lock_state": compute_lock_state(existing.consumed_sec, cap_minutes),
                }
            )
        return ledger.model_dump(mode="json"), ledger

    return storage.update_in_transaction("timer_ledgers", key, _updater)
