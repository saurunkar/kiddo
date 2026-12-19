import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import type { LanguageTag } from '../types/contracts';
import { soundSynth } from '../lib/soundSynth';
import { LANGUAGE_META } from './curriculumMeta';

export type MamaMascotState =
  | 'idle'
  | 'listening'
  | 'speaking'
  | 'encouraging'
  | 'soft_wrap_wave';

export interface MamaMascotProps {
  state: MamaMascotState;
  promptText: string;
  secondaryPromptText?: string;
  gentleCueText?: string | null;
  visemeLevel?: number;
  languageTag?: LanguageTag;
  onMuteToggle?: (muted: boolean) => void;
  onTapSpeak?: () => void;
}

type VisemeShape = 'rest' | 'ah' | 'oh' | 'ee' | 'mm';

const VISEME_SEQUENCE: readonly VisemeShape[] = ['ah', 'ee', 'oh', 'mm', 'ah', 'oh'];

export const MamaMascot: React.FC<MamaMascotProps> = ({
  state,
  promptText,
  secondaryPromptText,
  gentleCueText,
  visemeLevel = 0,
  languageTag = 'en-IN',
  onMuteToggle,
  onTapSpeak,
}) => {
  const [isMuted, setIsMuted] = useState<boolean>(() => soundSynth.isMuted);
  const [visemeTick, setVisemeTick] = useState<number>(0);

  useEffect(() => {
    setIsMuted(soundSynth.isMuted);
  }, [state]);

  useEffect(() => {
    if (state !== 'speaking') {
      setVisemeTick(0);
      return;
    }
    const id = window.setInterval(() => {
      setVisemeTick((prev) => (prev + 1) % VISEME_SEQUENCE.length);
    }, 135);
    return () => window.clearInterval(id);
  }, [state]);

  const activeViseme: VisemeShape = (() => {
    if (state !== 'speaking') return 'rest';
    if (visemeLevel > 0.55) return 'ah';
    if (visemeLevel > 0.28) return 'oh';
    if (visemeLevel > 0.1) return 'ee';
    return VISEME_SEQUENCE[visemeTick];
  })();

  const handleToggleMute = () => {
    const nextMuted = soundSynth.toggleMute();
    setIsMuted(nextMuted);
    if (!nextMuted) {
      soundSynth.playTap();
    }
    onMuteToggle?.(nextMuted);
  };

  const langMeta = LANGUAGE_META[languageTag] ?? LANGUAGE_META['en-IN'];

  const stateBadge = (() => {
    switch (state) {
      case 'listening':
        return { label: 'Mama is Listening...', bg: '#E0F7FA', text: '#006064', border: '#4DD0E1' };
      case 'speaking':
        return { label: 'Mama Speaking', bg: '#FFF3E0', text: '#E65100', border: '#FFB74D' };
      case 'encouraging':
        return { label: 'Shabash! Great Try!', bg: '#E8F5E9', text: '#1B5E20', border: '#81C784' };
      case 'soft_wrap_wave':
        return { label: 'Calm Wind-Down Time', bg: '#EDE7F6', text: '#311B92', border: '#B39DDB' };
      default:
        return { label: `Mama • ${langMeta.pillLabel}`, bg: '#FFFDE7', text: '#795548', border: '#FFE082' };
    }
  })();

  return (
    <div
      data-testid="mama-mascot"
      data-mama-state={state}
      className="w-full bg-white/95 rounded-3xl border-2 border-emerald-100 shadow-sm p-3.5 sm:p-5 flex flex-col sm:flex-row items-center gap-3.5 sm:gap-5"
    >
      {/* Expressive Animated Mama Character Rig */}
      <div className="relative shrink-0 flex items-center justify-center">
        {/* Listening / Soft-Wrap Aura Ripples */}
        {state === 'listening' && (
          <motion.div
            aria-hidden="true"
            animate={{ scale: [1, 1.24, 1], opacity: [0.55, 0.12, 0.55] }}
            transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-teal-300/50 pointer-events-none"
          />
        )}
        {state === 'soft_wrap_wave' && (
          <motion.div
            aria-hidden="true"
            animate={{ scale: [1, 1.12, 1], opacity: [0.5, 0.25, 0.5] }}
            transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-indigo-200/60 pointer-events-none"
          />
        )}

        <motion.button
          type="button"
          onClick={() => {
            soundSynth.playTap();
            onTapSpeak?.();
          }}
          aria-label="Hear Mama repeat prompt"
          animate={
            state === 'encouraging'
              ? { y: [0, -6, 0], rotate: [0, -3, 3, 0] }
              : state === 'soft_wrap_wave'
                ? { y: [0, -2, 0], rotate: [-2, 2, -2] }
                : state === 'listening'
                  ? { rotate: [-3, 1, -3] }
                  : { y: [0, -3, 0] }
          }
          transition={{
            duration: state === 'encouraging' ? 0.9 : 2.4,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
          className="relative w-22 h-22 sm:w-26 sm:h-26 rounded-full bg-gradient-to-b from-[#FFF8E1] to-[#FCE4EC] border-4 border-amber-200 shadow-md flex items-center justify-center cursor-pointer focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300"
        >
          <svg
            viewBox="0 0 160 160"
            className="w-20 h-20 sm:w-24 sm:h-24"
            role="img"
            aria-label={`Mama mascot (${state})`}
          >
            {/* Soft Halo */}
            <circle
              cx="80"
              cy="80"
              r="72"
              fill={state === 'soft_wrap_wave' ? '#EDE7F6' : '#FFFDF5'}
            />

            {/* Warm Hair Bun & Hair Frame */}
            <circle cx="80" cy="34" r="20" fill="#3E2723" />
            <circle cx="96" cy="30" r="6" fill="#FFB300" />
            <circle cx="64" cy="30" r="6" fill="#EC407A" />
            <ellipse cx="80" cy="76" rx="48" ry="46" fill="#3E2723" />

            {/* Sari / Dupatta Shoulder Drape */}
            <path
              d="M30 144 C38 116, 122 116, 130 144 Z"
              fill={state === 'soft_wrap_wave' ? '#7E57C2' : '#26A69A'}
            />
            <path
              d="M44 144 C56 122, 104 122, 118 144"
              fill="none"
              stroke="#FFD54F"
              strokeWidth="5"
              strokeLinecap="round"
            />

            {/* Face */}
            <ellipse cx="80" cy="82" rx="38" ry="36" fill="#F5C6A5" />

            {/* Hair Parting Swoop */}
            <path
              d="M42 74 C48 44, 78 44, 80 54 C82 44, 112 44, 118 74 C108 58, 92 56, 80 60 C68 56, 52 58, 42 74 Z"
              fill="#3E2723"
            />

            {/* Warm Earrings (Jhumkas) */}
            <circle cx="41" cy="88" r="5" fill="#FFB300" />
            <circle cx="119" cy="88" r="5" fill="#FFB300" />

            {/* Bindi */}
            <circle cx="80" cy="67" r="3.4" fill="#D81B60" />

            {/* Eyebrows */}
            <path
              d={
                state === 'listening'
                  ? 'M56 70 Q64 65 72 70'
                  : 'M56 72 Q64 68 72 72'
              }
              fill="none"
              stroke="#3E2723"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
            <path
              d={
                state === 'listening'
                  ? 'M88 70 Q96 65 104 70'
                  : 'M88 72 Q96 68 104 72'
              }
              fill="none"
              stroke="#3E2723"
              strokeWidth="2.6"
              strokeLinecap="round"
            />

            {/* Eyes */}
            {state === 'soft_wrap_wave' ? (
              <>
                <path
                  d="M57 81 Q64 86 71 81"
                  fill="none"
                  stroke="#3E2723"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
                <path
                  d="M89 81 Q96 86 103 81"
                  fill="none"
                  stroke="#3E2723"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
              </>
            ) : state === 'encouraging' ? (
              <>
                <path
                  d="M57 82 Q64 75 71 82"
                  fill="none"
                  stroke="#3E2723"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                />
                <path
                  d="M89 82 Q96 75 103 82"
                  fill="none"
                  stroke="#3E2723"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                />
              </>
            ) : (
              <>
                <circle cx="64" cy="81" r="4.3" fill="#2D1B14" />
                <circle cx="65.5" cy="79.5" r="1.4" fill="#FFFFFF" />
                <circle cx="96" cy="81" r="4.3" fill="#2D1B14" />
                <circle cx="97.5" cy="79.5" r="1.4" fill="#FFFFFF" />
              </>
            )}

            {/* Rosy Cheeks */}
            <ellipse cx="54" cy="91" rx="6" ry="3.5" fill="#F48FB1" opacity="0.55" />
            <ellipse cx="106" cy="91" rx="6" ry="3.5" fill="#F48FB1" opacity="0.55" />

            {/* Animated Lip-Sync Mouth Visemes */}
            {state === 'speaking' ? (
              activeViseme === 'ah' ? (
                <g data-testid="mama-viseme-ah">
                  <ellipse cx="80" cy="100" rx="10.5" ry="8.5" fill="#880E4F" />
                  <ellipse cx="80" cy="104" rx="6.5" ry="3.5" fill="#F06292" />
                </g>
              ) : activeViseme === 'oh' ? (
                <g data-testid="mama-viseme-oh">
                  <ellipse cx="80" cy="100" rx="6.8" ry="7.8" fill="#880E4F" />
                </g>
              ) : activeViseme === 'ee' ? (
                <g data-testid="mama-viseme-ee">
                  <rect x="69" y="96" width="22" height="7" rx="3.5" fill="#880E4F" />
                  <line x1="72" y1="98" x2="88" y2="98" stroke="#FFFFFF" strokeWidth="1.8" />
                </g>
              ) : (
                <path
                  data-testid="mama-viseme-mm"
                  d="M70 99 Q80 102 90 99"
                  fill="none"
                  stroke="#880E4F"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                />
              )
            ) : state === 'encouraging' ? (
              <path
                d="M68 96 Q80 109 92 96 Z"
                fill="#AD1457"
              />
            ) : (
              <path
                d="M70 97 Q80 105 90 97"
                fill="none"
                stroke="#880E4F"
                strokeWidth="3"
                strokeLinecap="round"
              />
            )}

            {/* Waving Hand on soft_wrap_wave or encouraging */}
            {(state === 'soft_wrap_wave' || state === 'encouraging') && (
              <g transform="translate(116, 98)">
                <circle cx="10" cy="10" r="10" fill="#F5C6A5" stroke="#D7A17E" strokeWidth="2" />
                <text x="3" y="15" fontSize="13">
                  👋
                </text>
              </g>
            )}
          </svg>
        </motion.button>
      </div>

      {/* Prompt Bubble & Mute Control */}
      <div className="flex-1 min-w-0 w-full text-center sm:text-left">
        <div className="flex items-center justify-center sm:justify-between gap-2 flex-wrap mb-1.5">
          <span
            className="inline-flex items-center rounded-full px-3 py-0.5 text-xs font-extrabold border"
            style={{
              backgroundColor: stateBadge.bg,
              color: stateBadge.text,
              borderColor: stateBadge.border,
            }}
          >
            {stateBadge.label}
          </span>

          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={isMuted ? 'Unmute Mama audio' : 'Mute Mama audio'}
            data-testid="mama-mute-button"
            className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 hover:bg-emerald-50 border border-slate-200 px-3 py-1 text-xs font-bold text-slate-700 transition cursor-pointer"
          >
            <span aria-hidden="true">{isMuted ? '🔇' : '🔊'}</span>
            <span>{isMuted ? 'Muted' : 'Sound On'}</span>
          </button>
        </div>

        <p
          data-testid="mama-prompt-text"
          className="text-base sm:text-xl font-extrabold text-slate-900 leading-snug"
        >
          {promptText}
        </p>

        {secondaryPromptText && secondaryPromptText !== promptText && (
          <p className="mt-1 text-xs sm:text-sm font-semibold text-slate-600">
            {secondaryPromptText}
          </p>
        )}

        {gentleCueText && (
          <motion.div
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-2 inline-flex items-center gap-1.5 rounded-2xl bg-amber-50 border border-amber-200 px-3 py-1.5 text-xs sm:text-sm font-bold text-amber-900"
          >
            <span>💡</span>
            <span>{gentleCueText}</span>
          </motion.div>
        )}
      </div>
    </div>
  );
};
