package com.mama.educator.timer

import android.content.Context
import android.os.SystemClock
import android.provider.Settings
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import com.mama.educator.contracts.LockState
import com.mama.educator.contracts.TimerLedger
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Reboot-safe, monotonic child daily timer controller.
 *
 * Play Families & child-wellbeing invariants:
 * - Uses SystemClock.elapsedRealtime() + Settings.Global.BOOT_COUNT (never wall clock).
 * - Automatically pauses when the app moves to the background.
 * - Triggers SOFT_WRAP at (capSeconds - 120).
 * - Stamps LOCKED at capSeconds with zero streaks, zero guilt, and zero child extension buttons.
 */
class ChildSessionTimerController(
    private val context: Context,
    private val monotonicClockMs: () -> Long = { SystemClock.elapsedRealtime() },
    private val bootIdProvider: () -> String = { readBootId(context) },
) : DefaultLifecycleObserver {

    data class TimerSnapshot(
        val consumedSeconds: Int,
        val remainingSeconds: Int,
        val capMinutes: Int,
        val lockState: LockState,
        val bootId: String,
        val paused: Boolean,
        val completedStampMessage: String? = null,
    )

    private val _state = MutableStateFlow(
        TimerSnapshot(
            consumedSeconds = 0,
            remainingSeconds = DEFAULT_CAP_MINUTES * 60,
            capMinutes = DEFAULT_CAP_MINUTES,
            lockState = LockState.ACTIVE,
            bootId = bootIdProvider(),
            paused = true,
        )
    )
    val state: StateFlow<TimerSnapshot> = _state.asStateFlow()

    private var activeLedger: TimerLedger? = null

    fun attachLedger(ledger: TimerLedger) {
        val currentBootId = bootIdProvider()
        val nowMs = monotonicClockMs()
        val baselineMs = if (ledger.bootId != currentBootId || nowMs < ledger.lastMonotonicMs) {
            // Device rebooted: preserve consumedSec, never refund time, reset monotonic baseline.
            nowMs
        } else {
            ledger.lastMonotonicMs
        }
        activeLedger = ledger.copy(
            capMinutes = ledger.capMinutes.coerceIn(1, 30),
            bootId = currentBootId,
            lastMonotonicMs = baselineMs,
        )
        publishSnapshot()
    }

    fun startOrResume() {
        val ledger = activeLedger ?: return
        if (ledger.lockState == LockState.LOCKED) {
            publishSnapshot()
            return
        }
        activeLedger = ledger.copy(
            paused = false,
            bootId = bootIdProvider(),
            lastMonotonicMs = monotonicClockMs(),
        )
        publishSnapshot()
    }

    fun pause() {
        tick()
        val ledger = activeLedger ?: return
        activeLedger = ledger.copy(paused = true)
        publishSnapshot()
    }

    /** Advance consumed seconds using monotonic elapsed delta (reboot-safe). */
    fun tick(): TimerLedger? {
        val ledger = activeLedger ?: return null
        val nowMs = monotonicClockMs()
        val currentBootId = bootIdProvider()

        if (ledger.paused || ledger.lockState == LockState.LOCKED) {
            activeLedger = ledger.copy(bootId = currentBootId, lastMonotonicMs = nowMs)
            publishSnapshot()
            return activeLedger
        }

        val elapsedDeltaSec = if (ledger.bootId != currentBootId || nowMs < ledger.lastMonotonicMs) {
            0
        } else {
            ((nowMs - ledger.lastMonotonicMs) / 1000L).toInt().coerceAtLeast(0)
        }

        val capSec = ledger.capMinutes * 60
        val updatedConsumed = (ledger.consumedSec + elapsedDeltaSec).coerceAtMost(capSec)
        val remaining = (capSec - updatedConsumed).coerceAtLeast(0)
        val newLockState = computeLockState(capSec = capSec, consumedSec = updatedConsumed)

        activeLedger = ledger.copy(
            consumedSec = updatedConsumed,
            lastMonotonicMs = if (elapsedDeltaSec > 0 || ledger.bootId != currentBootId) nowMs else ledger.lastMonotonicMs,
            bootId = currentBootId,
            lockState = newLockState,
            paused = newLockState == LockState.LOCKED,
        )
        publishSnapshot()
        return activeLedger
    }

    override fun onStart(owner: LifecycleOwner) {
        startOrResume()
    }

    override fun onStop(owner: LifecycleOwner) {
        pause()
    }

    fun currentLedger(): TimerLedger? = activeLedger

    private fun publishSnapshot() {
        val ledger = activeLedger ?: return
        val capSec = ledger.capMinutes * 60
        val remaining = (capSec - ledger.consumedSec).coerceAtLeast(0)
        val stamp = if (ledger.lockState == LockState.LOCKED) {
            "All done for today. Wonderful playing together!"
        } else {
            null
        }
        _state.value = TimerSnapshot(
            consumedSeconds = ledger.consumedSec,
            remainingSeconds = remaining,
            capMinutes = ledger.capMinutes,
            lockState = ledger.lockState,
            bootId = ledger.bootId,
            paused = ledger.paused,
            completedStampMessage = stamp,
        )
    }

    companion object {
        const val DEFAULT_CAP_MINUTES = 15
        const val SOFT_WRAP_LEAD_SECONDS = 120

        fun computeLockState(capSec: Int, consumedSec: Int): LockState {
            if (consumedSec >= capSec) return LockState.LOCKED
            val softWrapThreshold = (capSec - SOFT_WRAP_LEAD_SECONDS).coerceAtLeast(0)
            return if (consumedSec >= softWrapThreshold) LockState.SOFT_WRAP else LockState.ACTIVE
        }

        private fun readBootId(context: Context): String {
            val bootCount = runCatching {
                Settings.Global.getInt(context.contentResolver, Settings.Global.BOOT_COUNT, 0)
            }.getOrDefault(0)
            return "boot-$bootCount"
        }
    }
}
