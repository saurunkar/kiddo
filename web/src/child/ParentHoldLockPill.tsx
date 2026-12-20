import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import type { LanguageTag } from '../types/contracts';
import { soundSynth } from '../lib/soundSynth';
import { LANGUAGE_META } from './curriculumMeta';

export interface ParentHoldLockPillProps {
  onUnlockRequest: () => void;
  compact?: boolean;
  languageTag?: LanguageTag;
  iconOnly?: boolean;
}

const HOLD_DURATION_MS = 2000;

export const ParentHoldLockPill: React.FC<ParentHoldLockPillProps> = ({
  onUnlockRequest,
  compact = false,
  languageTag,
  iconOnly = false,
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
      }, 2000);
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

  const radius = 13;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - progress);

  const labelWord = languageTag ? LANGUAGE_META[languageTag]?.parentsWord : undefined;
  const showWord = Boolean(!iconOnly && !compact && labelWord);

  return (
    <div className="relative inline-flex flex-col items-end select-none">
      <button
        type="button"
        aria-label="Parent Gate"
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
        className={`group inline-flex items-center gap-2 rounded-full bg-white/95 border-2 border-slate-200/90 shadow-sm hover:border-emerald-300 active:scale-[0.97] transition-all cursor-pointer ${
          showWord ? 'px-3 py-1.5' : 'p-1.5'
        }`}
      >
        <span className="relative inline-flex items-center justify-center w-8 h-8">
          <svg className="w-8 h-8 -rotate-90" viewBox="0 0 34 34" aria-hidden="true">
            <circle
              cx="17"
              cy="17"
              r={radius}
              fill="none"
              stroke="#E2E8F0"
              strokeWidth="3.2"
            />
            <circle
              cx="17"
              cy="17"
              r={radius}
              fill="none"
              stroke="#2E7D32"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
            />
          </svg>
          <Lock className="w-3.5 h-3.5 text-slate-600 absolute" />
        </span>

        {showWord && (
          <span className="text-xs font-bold text-slate-700 pr-1">{labelWord}</span>
        )}
      </button>

      {showHint && (
        <div
          role="status"
          aria-hidden="true"
          className="absolute top-full mt-1.5 right-0 z-30 rounded-full bg-slate-800 text-white text-sm px-3 py-1 shadow-md whitespace-nowrap pointer-events-none flex items-center gap-1.5"
        >
          <span>👆</span>
          <span>🔒</span>
          <span>⏳</span>
        </div>
      )}
    </div>
  );
};
