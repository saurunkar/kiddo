import React from 'react';

export interface WaveHeaderProps {
  title: string;
  subtitle?: string;
  badgeText?: string;
  leftSlot?: React.ReactNode;
  rightSlot?: React.ReactNode;
  accentFrom?: string;
  accentTo?: string;
  className?: string;
}

/**
 * Edutainment-inspired cozy daylight curved wave header.
 * Uses calm pastel mint, lemon cream, and sky blue contours with zero harsh darks.
 */
export const WaveHeader: React.FC<WaveHeaderProps> = ({
  title,
  subtitle,
  badgeText,
  leftSlot,
  rightSlot,
  accentFrom = '#E8F5E9',
  accentTo = '#E3F2FD',
  className = '',
}) => {
  return (
    <header className={`relative w-full overflow-hidden select-none ${className}`}>
      <div
        className="relative z-10 px-4 pt-4 pb-8 sm:px-8 sm:pt-6 sm:pb-10"
        style={{
          background: `linear-gradient(135deg, ${accentFrom} 0%, #FFFDE7 52%, ${accentTo} 100%)`,
        }}
      >
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {leftSlot && <div className="shrink-0">{leftSlot}</div>}
            <div className="min-w-0">
              {badgeText && (
                <span className="mb-1 inline-flex items-center rounded-full bg-white/85 px-3 py-0.5 text-xs font-bold tracking-wide text-emerald-700 shadow-xs">
                  {badgeText}
                </span>
              )}
              <h1 className="truncate text-xl font-extrabold tracking-tight text-slate-800 sm:text-2xl">
                {title}
              </h1>
              {subtitle && (
                <p className="mt-0.5 truncate text-xs font-medium text-slate-600 sm:text-sm">
                  {subtitle}
                </p>
              )}
            </div>
          </div>

          {rightSlot && <div className="shrink-0">{rightSlot}</div>}
        </div>
      </div>

      <svg
        aria-hidden="true"
        viewBox="0 0 1440 56"
        preserveAspectRatio="none"
        className="-mt-5 relative z-20 block h-6 w-full sm:h-8"
      >
        <path
          d="M0,24 C280,58 560,0 880,26 C1140,48 1320,16 1440,8 L1440,56 L0,56 Z"
          fill="#FCFDF9"
        />
      </svg>
    </header>
  );
};

export default WaveHeader;
