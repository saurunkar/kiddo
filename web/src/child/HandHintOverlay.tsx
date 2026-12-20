import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';

export type HandHintMode = 'tap' | 'drag' | 'trace' | 'voice';

export interface HandHintOverlayProps {
  mode: HandHintMode;
  sceneKey: string;
  retrySignal?: number;
  idleTimeoutMs?: number;
  initialShowMs?: number;
}

/**
 * Picture-first animated glowing hand/finger coach (👆) that replaces written
 * "how to play" sentences for 4–6 year old children.
 * Shows for 1.8s on scene entry, hides on pointer interaction, and re-appears
 * after 4.5s of inactivity or on any gentle retry signal.
 */
export const HandHintOverlay: React.FC<HandHintOverlayProps> = ({
  mode,
  sceneKey,
  retrySignal = 0,
  idleTimeoutMs = 4500,
  initialShowMs = 1800,
}) => {
  const [visible, setVisible] = useState(true);
  const hideTimerRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);

  const scheduleCoachCycle = (showDurationMs: number) => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
    }
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
    }
    setVisible(true);
    hideTimerRef.current = window.setTimeout(() => {
      setVisible(false);
      idleTimerRef.current = window.setTimeout(() => {
        setVisible(true);
      }, idleTimeoutMs);
    }, showDurationMs);
  };

  useEffect(() => {
    scheduleCoachCycle(initialShowMs);
    return () => {
      if (hideTimerRef.current !== null) window.clearTimeout(hideTimerRef.current);
      if (idleTimerRef.current !== null) window.clearTimeout(idleTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneKey]);

  useEffect(() => {
    if (retrySignal > 0) {
      scheduleCoachCycle(2200);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retrySignal]);

  useEffect(() => {
    const handleAnyPointer = () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
      }
      setVisible(false);
      idleTimerRef.current = window.setTimeout(() => {
        setVisible(true);
      }, idleTimeoutMs);
    };

    window.addEventListener('pointerdown', handleAnyPointer, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleAnyPointer);
    };
  }, [idleTimeoutMs]);

  if (!visible) return null;

  const animationProps = (() => {
    switch (mode) {
      case 'drag':
        return {
          animate: {
            x: [0, 0, -28, 28, 28],
            y: [38, 28, -8, -42, -42],
            scale: [1, 0.9, 0.92, 0.92, 1.05],
            opacity: [0.2, 1, 1, 1, 0.15],
          },
          transition: { duration: 1.75, repeat: Infinity, ease: 'easeInOut' as const },
        };
      case 'trace':
        return {
          animate: {
            x: [-34, -8, 18, 36],
            y: [28, -26, 16, -24],
            scale: [0.95, 0.95, 0.95, 1.04],
            opacity: [0.3, 1, 1, 0.25],
          },
          transition: { duration: 1.85, repeat: Infinity, ease: 'easeInOut' as const },
        };
      case 'voice':
        return {
          animate: {
            scale: [1, 0.86, 1.08, 1],
            y: [6, -6, 6],
            opacity: [0.85, 1, 0.85],
          },
          transition: { duration: 1.25, repeat: Infinity, ease: 'easeInOut' as const },
        };
      case 'tap':
      default:
        return {
          animate: {
            scale: [1.08, 0.84, 1.08],
            y: [8, -6, 8],
          },
          transition: { duration: 1.1, repeat: Infinity, ease: 'easeInOut' as const },
        };
    }
  })();

  return (
    <div
      data-testid="hand-hint-overlay"
      data-hint-mode={mode}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center overflow-hidden"
    >
      <motion.div
        animate={animationProps.animate}
        transition={animationProps.transition}
        className="relative flex items-center justify-center"
      >
        <span className="absolute w-16 h-16 rounded-full bg-amber-300/45 blur-[2px] animate-ping" />
        <span className="relative w-14 h-14 rounded-full bg-white/95 border-3 border-amber-400 shadow-lg flex items-center justify-center text-3xl">
          👆
        </span>
      </motion.div>
    </div>
  );
};
