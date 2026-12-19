import React from 'react';
import { motion } from 'motion/react';

export type CircularControlVariant =
  | 'mint'
  | 'teal'
  | 'coral'
  | 'sky'
  | 'amber'
  | 'paper';

export interface CircularControlProps {
  children: React.ReactNode;
  ariaLabel: string;
  onClick?: () => void;
  onPointerDown?: React.PointerEventHandler<HTMLButtonElement>;
  onPointerUp?: React.PointerEventHandler<HTMLButtonElement>;
  onPointerLeave?: React.PointerEventHandler<HTMLButtonElement>;
  onPointerCancel?: React.PointerEventHandler<HTMLButtonElement>;
  disabled?: boolean;
  size?: 'sm' | 'md' | 'lg' | 'xl' | number;
  variant?: CircularControlVariant;
  /** Optional 0..1 progress ring (e.g., 2s Parent Gate hold or scene timer). */
  progress?: number;
  className?: string;
  testId?: string;
}

const VARIANT_GRADIENTS: Record<CircularControlVariant, { bg: string; text: string }> = {
  mint: {
    bg: 'radial-gradient(circle at 32% 28%, #81C784 0%, #66BB6A 55%, #43A047 100%)',
    text: 'text-white',
  },
  teal: {
    bg: 'radial-gradient(circle at 32% 28%, #4ECDC4 0%, #44A08D 100%)',
    text: 'text-white',
  },
  coral: {
    bg: 'radial-gradient(circle at 32% 28%, #FF8A65 0%, #FF6B6B 60%, #EC407A 100%)',
    text: 'text-white',
  },
  sky: {
    bg: 'radial-gradient(circle at 32% 28%, #64B5F6 0%, #45B7D1 55%, #2980B9 100%)',
    text: 'text-white',
  },
  amber: {
    bg: 'radial-gradient(circle at 32% 28%, #FFD54F 0%, #FFA726 100%)',
    text: 'text-slate-900',
  },
  paper: {
    bg: 'radial-gradient(circle at 32% 28%, #FFFFFF 0%, #F1F8E9 100%)',
    text: 'text-slate-800',
  },
};

const SIZE_PX: Record<'sm' | 'md' | 'lg' | 'xl', number> = {
  sm: 44,
  md: 56,
  lg: 68,
  xl: 80,
};

/**
 * AlphabetApp-inspired bouncy radial-gradient circular control button
 * with optional SVG progress ring and tactile spring feedback.
 */
export const CircularControl: React.FC<CircularControlProps> = ({
  children,
  ariaLabel,
  onClick,
  onPointerDown,
  onPointerUp,
  onPointerLeave,
  onPointerCancel,
  disabled = false,
  size = 'md',
  variant = 'mint',
  progress,
  className = '',
  testId,
}) => {
  const px = typeof size === 'number' ? size : SIZE_PX[size];
  const palette = VARIANT_GRADIENTS[variant];
  const clampedProgress =
    typeof progress === 'number' ? Math.max(0, Math.min(1, progress)) : undefined;
  const strokeWidth = 4;
  const radius = (px - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  return (
    <motion.button
      type="button"
      aria-label={ariaLabel}
      data-testid={testId}
      disabled={disabled}
      whileHover={disabled ? undefined : { scale: 1.05 }}
      whileTap={disabled ? undefined : { scale: 0.93 }}
      transition={{ type: 'spring', stiffness: 420, damping: 22 }}
      onClick={onClick}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerLeave}
      onPointerCancel={onPointerCancel}
      style={{
        width: `${px}px`,
        height: `${px}px`,
        background: disabled
          ? 'radial-gradient(circle, rgba(226,232,240,0.9), rgba(203,213,225,0.85))'
          : palette.bg,
      }}
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full border-2 border-white/85 shadow-md select-none transition-opacity ${
        disabled ? 'cursor-not-allowed text-slate-400 opacity-60' : `cursor-pointer ${palette.text}`
      } ${className}`}
    >
      {clampedProgress !== undefined && clampedProgress > 0 && (
        <svg
          aria-hidden="true"
          width={px}
          height={px}
          className="pointer-events-none absolute inset-0 -rotate-90"
        >
          <circle
            cx={px / 2}
            cy={px / 2}
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.35)"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={px / 2}
            cy={px / 2}
            r={radius}
            fill="none"
            stroke="#FFA726"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference * (1 - clampedProgress)}
          />
        </svg>
      )}
      <span className="relative z-10 flex items-center justify-center">{children}</span>
    </motion.button>
  );
};

export default CircularControl;
