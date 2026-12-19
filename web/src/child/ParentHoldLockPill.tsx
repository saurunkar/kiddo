import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import { soundSynth } from '../lib/soundSynth';

export interface ParentHoldLockPillProps {
  onUnlockRequest: () => void;
  compact?: boolean;
}

const HOLD_DURATION_MS = 2000;

export const ParentHoldLockPill: React.FC<ParentHoldLockPillProps> = ({
  onUnlockRequest,
  compact = false,
}) => {
  const [progress, setProgress] = useState(0);
  const [showHint, setShowHint] = useState(false);
  const rafRef = useRef<number | null>(null);
  const startMsRef = useRef<number | null>(null);
  const triggeredRef = useRef(false);
  const hintTimerRef = useRef<number | null>(null);

  const clearHold = useCallback((wasShortTap: boolean) => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    startMsRef.current = null;
    setProgress(0);
    if (wasShortTap && !triggeredRef.current) {
      setShowHint(true);
      if (hintTimerRef.current !== null) {
        window.clearTimeout(hintTimerRef.current);
      }
      hintTimerRef.current = window.setTimeout(() => {
        setShowHint(false);
      }, 2200);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
      if (hintTimerRef.current !== null) {
        window.clearTimeout(hintTimerRef.current);
      }
    };
  }, []);

  const startHold = useCallback(() => {
    if (startMsRef.current !== null) return;
    triggeredRef.current = false;
    setShowHint(false);
    startMsRef.current = performance.now();
    soundSynth.playTap();

    const tick = (now: number) => {
      if (startMsRef.current === null) return;
      const elapsed = now - startMsRef.current;
      const ratio = Math.min(1, elapsed / HOLD_DURATION_MS);
      setProgress(ratio);
      if (ratio >= 1 && !triggeredRef.current) {
        triggeredRef.current = true;
        startMsRef.current = null;
        setProgress(0);
        navigator.vibrate?.(25);
        soundSynth.playSuccess();
        onUnlockRequest();
        return;
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [onUnlockRequest]);

  const endHold = useCallback(() => {
    if (startMsRef.current === null) return;
    const heldMs = performance.now() - startMsRef.current;
    clearHold(heldMs < HOLD_DURATION_MS);
  }, [clearHold]);

  const radius = 12;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - progress);

  return (
    <div className="relative inline-flex flex-col items-end select-none">
      <button
        type="button"
        aria-label="Hold for 2 seconds to open Parent Gate"
        data-testid="parent-lock-pill"
        style={{ touchAction: 'none' }}
        onPointerDown={(e) => {
          e.preventDefault();
          startHold();
        }}
        onPointerUp={endHold}
        onPointerLeave={endHold}
        onPointerCancel={endHold}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
            e.preventDefault();
            startHold();
          }
        }}
        onKeyUp={(e) => {
          if (e.key === ' ' || e.key === 'Enter') {
            e.preventDefault();
            endHold();
          }
        }}
        className={`group inline-flex items-center gap-2 rounded-full bg-white/95 border-2 border-slate-200/90 shadow-sm hover:border-emerald-300 active:scale-[0.98] transition-all cursor-pointer ${
          compact ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-xs sm:text-sm'
        }`}
      >
        <span className="relative inline-flex items-center justify-center w-7 h-7">
          <svg className="w-7 h-7 -rotate-90" viewBox="0 0 32 32" aria-hidden="true">
            <circle
              cx="16"
              cy="16"
              r={radius}
              fill="none"
              stroke="#E2E8F0"
              strokeWidth="3"
            />
            <circle
              cx="16"
              cy="16"
              r={radius}
              fill="none"
              stroke="#2E7D32"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
            />
          </svg>
          <Lock className="w-3.5 h-3.5 text-slate-600 absolute" />
        </span>
        <span className="font-semibold text-slate-700 whitespace-nowrap">
          {progress > 0.02
            ? `Hold ${(2 - progress * 2).toFixed(1)}s`
            : compact
              ? 'Parents (Hold 2s)'
              : 'Parent Lock • Hold 2s'}
        </span>
      </button>

      {showHint && (
        <div
          role="status"
          className="absolute top-full mt-1.5 right-0 z-30 rounded-2xl bg-slate-800 text-white text-xs font-medium px-3 py-1.5 shadow-md whitespace-nowrap pointer-events-none"
        >
          Press &amp; hold for 2 seconds for Parent Gate
        </div>
      )}
    </div>
  );
};
