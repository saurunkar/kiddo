import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { RotateCw, Volume2, VolumeX } from 'lucide-react';
import type { AgeYears, LanguageTag } from '../types/contracts';
import { soundSynth } from '../lib/soundSynth';
import { MAMA_REGIONAL_STYLE } from './curriculumMeta';

export type MamaMascotState =
  | 'idle'
  | 'listening'
  | 'speaking'
  | 'encouraging'
  | 'soft_wrap_wave';

export interface MamaMascotProps {
  state: MamaMascotState;
  promptText: string;
  activeLineText?: string | null;
  visemeLevel?: number;
  languageTag?: LanguageTag;
  ageYears?: AgeYears;
  onMuteToggle?: (muted: boolean) => void;
  onTapSpeak?: () => void;
  onPokeMama?: () => void;
}

type VisemeShape = 'rest' | 'ah' | 'oh' | 'ee' | 'mm';

const VISEME_SEQUENCE: readonly VisemeShape[] = ['ah', 'ee', 'oh', 'mm', 'ah', 'oh'];

export const MamaMascot: React.FC<MamaMascotProps> = ({
  state,
  promptText,
  activeLineText,
  visemeLevel = 0,
  languageTag = 'en-IN',
  ageYears = 5,
  onMuteToggle,
  onTapSpeak,
  onPokeMama,
}) => {
  const [isMuted, setIsMuted] = useState<boolean>(() => soundSynth.isMuted);
  const [visemeTick, setVisemeTick] = useState<number>(0);
  const [showAge4Caption, setShowAge4Caption] = useState<boolean>(false);
  const [giggling, setGiggling] = useState<boolean>(false);

  useEffect(() => {
    setIsMuted(soundSynth.isMuted);
  }, [state]);

  useEffect(() => {
    setShowAge4Caption(false);
  }, [promptText, languageTag]);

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

  const handleAvatarPoke = () => {
    navigator.vibrate?.(15);
    soundSynth.playGiggle();
    setGiggling(true);
    window.setTimeout(() => {
      setGiggling(false);
    }, 900);
    if (onPokeMama) {
      onPokeMama();
    } else {
      onTapSpeak?.();
    }
  };

  const style = MAMA_REGIONAL_STYLE[languageTag] ?? MAMA_REGIONAL_STYLE['en-IN'];
  const isAge4 = ageYears === 4;
  const displayedText = activeLineText || promptText;

  return (
    <div
      data-testid="mama-mascot"
      data-mama-state={state}
      data-mama-style={style.regionKey}
      data-last-spoken={displayedText}
      className="w-full bg-white/95 rounded-3xl border-2 border-emerald-100 shadow-sm p-3.5 sm:p-4 flex items-center justify-between gap-3.5 sm:gap-5"
    >
      {/* Expressive Animated Regional Female Mama Rig */}
      <div className="relative shrink-0 flex items-center gap-3.5 min-w-0 flex-1">
        <div className="relative flex items-center justify-center shrink-0">
          {state === 'listening' && (
            <motion.div
              aria-hidden="true"
              animate={{ scale: [1, 1.24, 1], opacity: [0.55, 0.12, 0.55] }}
              transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute w-26 h-26 sm:w-30 sm:h-30 rounded-full bg-teal-300/50 pointer-events-none"
            />
          )}
          {state === 'soft_wrap_wave' && (
            <motion.div
              aria-hidden="true"
              animate={{ scale: [1, 1.12, 1], opacity: [0.5, 0.22, 0.5] }}
              transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
              className="absolute w-26 h-26 sm:w-30 sm:h-30 rounded-full bg-indigo-200/60 pointer-events-none"
            />
          )}

          <motion.button
            type="button"
            data-testid="mama-avatar-poke-btn"
            onClick={handleAvatarPoke}
            aria-label={style.mamaName}
            animate={
              giggling
                ? { scale: [1, 1.12, 0.96, 1.06, 1], rotate: [0, -8, 8, -5, 0] }
                : state === 'encouraging'
                  ? { y: [0, -6, 0], rotate: [0, -3, 3, 0] }
                  : state === 'soft_wrap_wave'
                    ? { y: [0, -2, 0], rotate: [-2, 2, -2] }
                    : state === 'listening'
                      ? { rotate: [-3, 1, -3] }
                      : { y: [0, -3, 0] }
            }
            transition={{
              duration: giggling ? 0.65 : state === 'encouraging' ? 0.9 : 2.4,
              repeat: giggling ? 0 : Infinity,
              ease: 'easeInOut',
            }}
            className={`relative rounded-full border-4 shadow-md flex items-center justify-center cursor-pointer focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300 ${
              isAge4 ? 'w-26 h-26 sm:w-28 sm:h-28' : 'w-22 h-22 sm:w-24 sm:h-24'
            }`}
            style={{
              backgroundColor: style.haloBg,
              borderColor: style.borderAccent,
            }}
          >
            <svg
              viewBox="0 0 160 160"
              className={isAge4 ? 'w-24 h-24 sm:w-26 sm:h-26' : 'w-20 h-20 sm:w-22 sm:h-22'}
              role="img"
              aria-label={style.mamaName}
            >
              <circle
                cx="80"
                cy="80"
                r="72"
                fill={state === 'soft_wrap_wave' ? '#EDE7F6' : style.haloBg}
              />

              {/* Warm Female Hair Bun + Regional Hair Flowers */}
              <circle cx="80" cy="34" r="22" fill="#2D1B14" />

              {style.hairFlower === 'mogra' && (
                <g data-flower="mogra">
                  {[56, 66, 76, 86, 96, 104].map((cx, i) => (
                    <circle
                      key={i}
                      cx={cx}
                      cy={32 + (i % 2) * 2}
                      r="4.6"
                      fill="#FFFFFF"
                      stroke="#C8E6C9"
                      strokeWidth="1"
                    />
                  ))}
                </g>
              )}
              {style.hairFlower === 'marigold' && (
                <g data-flower="marigold">
                  <circle cx="60" cy="32" r="7.5" fill="#FF9800" />
                  <circle cx="60" cy="32" r="3.5" fill="#FFD54F" />
                  <circle cx="100" cy="32" r="7.5" fill="#FF9800" />
                  <circle cx="100" cy="32" r="3.5" fill="#FFD54F" />
                </g>
              )}
              {style.hairFlower === 'jasmine' && (
                <g data-flower="jasmine">
                  {[54, 63, 97, 106].map((cx, i) => (
                    <ellipse
                      key={i}
                      cx={cx}
                      cy={34 + (i % 2) * 3}
                      rx="5"
                      ry="3.4"
                      fill="#FFFDE7"
                      stroke="#A5D6A7"
                      strokeWidth="1"
                    />
                  ))}
                </g>
              )}
              {style.hairFlower === 'kanakambaram' && (
                <g data-flower="kanakambaram">
                  {[56, 65, 95, 104].map((cx, i) => (
                    <circle key={i} cx={cx} cy={33} r="5.5" fill="#FF7043" />
                  ))}
                </g>
              )}
              {style.hairFlower === 'lotus' && (
                <g data-flower="lotus">
                  <ellipse cx="99" cy="31" rx="7" ry="4.5" fill="#F48FB1" />
                  <circle cx="99" cy="31" r="2.5" fill="#FFE082" />
                </g>
              )}
              {style.hairFlower === 'rose' && (
                <g data-flower="rose">
                  <circle cx="99" cy="31" r="7" fill="#E91E63" />
                  <circle cx="99" cy="31" r="3" fill="#F8BBD0" />
                </g>
              )}

              <ellipse cx="80" cy="76" rx="48" ry="46" fill="#2D1B14" />

              {/* Regional Sari / Kurti & Pallu / Dupatta Drape */}
              <path
                d="M28 146 C36 114, 124 114, 132 146 Z"
                fill={state === 'soft_wrap_wave' ? '#7E57C2' : style.sariColor}
              />
              <path
                d="M52 146 C64 118, 108 118, 126 146 Z"
                fill={style.palluColor}
                opacity="0.92"
              />
              <path
                d="M42 144 C56 121, 104 121, 118 144"
                fill="none"
                stroke={style.borderAccent}
                strokeWidth="4.8"
                strokeLinecap="round"
              />

              <ellipse cx="80" cy="82" rx="38" ry="36" fill="#F2BE9B" />

              <path
                d="M42 74 C48 44, 78 44, 80 54 C82 44, 112 44, 118 74 C108 58, 92 56, 80 60 C68 56, 52 58, 42 74 Z"
                fill="#2D1B14"
              />

              {/* Regional Jewelry */}
              {style.jewelry === 'jhumka' ? (
                <g data-jewelry="jhumka">
                  <circle cx="41" cy="86" r="3.5" fill="#FFD54F" />
                  <path d="M36 90 Q41 85 46 90 L47 97 L35 97 Z" fill="#FFB300" />
                  <circle cx="119" cy="86" r="3.5" fill="#FFD54F" />
                  <path d="M114 90 Q119 85 124 90 L125 97 L113 97 Z" fill="#FFB300" />
                </g>
              ) : (
                <g data-jewelry={style.jewelry}>
                  <circle cx="41" cy="88" r="4.2" fill="#FFD54F" stroke="#FFFFFF" strokeWidth="1.2" />
                  <circle cx="119" cy="88" r="4.2" fill="#FFD54F" stroke="#FFFFFF" strokeWidth="1.2" />
                </g>
              )}

              {style.jewelry === 'nath' && (
                <g data-jewelry-nose="nath">
                  <circle
                    cx="73"
                    cy="91"
                    r="3.8"
                    fill="none"
                    stroke="#FFD54F"
                    strokeWidth="1.8"
                  />
                  <circle cx="70" cy="91" r="1.6" fill="#FFFFFF" />
                  <circle cx="72" cy="94" r="1.4" fill="#E91E63" />
                </g>
              )}

              {/* Regional Bindi */}
              {style.bindiStyle === 'chandrakor' && (
                <path
                  data-bindi="chandrakor"
                  d="M75 66 A5.5 5.5 0 0 0 85 66 A4.5 3.6 0 0 1 75 66 Z"
                  fill={style.bindiColor}
                />
              )}
              {style.bindiStyle === 'kungumam' && (
                <g data-bindi="kungumam">
                  <line
                    x1="74"
                    y1="64"
                    x2="86"
                    y2="64"
                    stroke="#FFF8E1"
                    strokeWidth="2.2"
                    strokeLinecap="round"
                  />
                  <circle cx="80" cy="67.5" r="3.6" fill={style.bindiColor} />
                </g>
              )}
              {style.bindiStyle === 'bottu' && (
                <ellipse
                  data-bindi="bottu"
                  cx="80"
                  cy="66.5"
                  rx="2.6"
                  ry="4.8"
                  fill={style.bindiColor}
                />
              )}
              {style.bindiStyle === 'round' && (
                <circle data-bindi="round" cx="80" cy="67" r="4" fill={style.bindiColor} />
              )}
              {style.bindiStyle === 'tiny' && (
                <circle data-bindi="tiny" cx="80" cy="67.5" r="2.5" fill={style.bindiColor} />
              )}

              {/* Gentle Eyebrows */}
              <path
                d={state === 'listening' ? 'M56 70 Q64 65 72 70' : 'M56 72 Q64 68 72 72'}
                fill="none"
                stroke="#2D1B14"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              <path
                d={state === 'listening' ? 'M88 70 Q96 65 104 70' : 'M88 72 Q96 68 104 72'}
                fill="none"
                stroke="#2D1B14"
                strokeWidth="2.5"
                strokeLinecap="round"
              />

              {/* Expressive Female Eyes (Playful Wink on Poke!) */}
              {giggling ? (
                <>
                  <path d="M57 81 Q64 76 71 81" fill="none" stroke="#2D1B14" strokeWidth="3.2" strokeLinecap="round" />
                  <circle cx="96" cy="81" r="4.4" fill="#2D1B14" />
                  <circle cx="97.5" cy="79.5" r="1.5" fill="#FFFFFF" />
                </>
              ) : state === 'soft_wrap_wave' ? (
                <>
                  <path d="M57 81 Q64 86 71 81" fill="none" stroke="#2D1B14" strokeWidth="3" strokeLinecap="round" />
                  <path d="M89 81 Q96 86 103 81" fill="none" stroke="#2D1B14" strokeWidth="3" strokeLinecap="round" />
                </>
              ) : state === 'encouraging' ? (
                <>
                  <path d="M57 82 Q64 75 71 82" fill="none" stroke="#2D1B14" strokeWidth="3.2" strokeLinecap="round" />
                  <path d="M89 82 Q96 75 103 82" fill="none" stroke="#2D1B14" strokeWidth="3.2" strokeLinecap="round" />
                </>
              ) : (
                <>
                  <circle cx="64" cy="81" r="4.4" fill="#2D1B14" />
                  <circle cx="65.5" cy="79.5" r="1.5" fill="#FFFFFF" />
                  <circle cx="96" cy="81" r="4.4" fill="#2D1B14" />
                  <circle cx="97.5" cy="79.5" r="1.5" fill="#FFFFFF" />
                </>
              )}

              {/* Warm Cheeks */}
              <ellipse cx="54" cy="91" rx="6.5" ry="3.6" fill="#F48FB1" opacity={giggling ? '0.8' : '0.52'} />
              <ellipse cx="106" cy="91" rx="6.5" ry="3.6" fill="#F48FB1" opacity={giggling ? '0.8' : '0.52'} />

              {/* Animated Lip-Sync Mouth Visemes */}
              {state === 'speaking' ? (
                activeViseme === 'ah' ? (
                  <g data-testid="mama-viseme-ah">
                    <ellipse cx="80" cy="100" rx="10" ry="8" fill="#880E4F" />
                    <ellipse cx="80" cy="103.5" rx="6" ry="3.2" fill="#F06292" />
                  </g>
                ) : activeViseme === 'oh' ? (
                  <g data-testid="mama-viseme-oh">
                    <ellipse cx="80" cy="100" rx="6.5" ry="7.4" fill="#880E4F" />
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
              ) : state === 'encouraging' || giggling ? (
                <path d="M68 96 Q80 109 92 96 Z" fill="#AD1457" />
              ) : (
                <path
                  d="M70 97 Q80 105 90 97"
                  fill="none"
                  stroke="#880E4F"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
              )}

              {(state === 'soft_wrap_wave' || state === 'encouraging' || giggling) && (
                <g transform="translate(116, 98)">
                  <circle cx="10" cy="10" r="10" fill="#F2BE9B" stroke="#D7A17E" strokeWidth="2" />
                  <text x="3" y="15" fontSize="13">
                    {giggling ? '🤭' : '👋'}
                  </text>
                </g>
              )}
            </svg>
          </motion.button>
        </div>

        {/* Mama Name Pill + Voice Wave / Short 1-Line Prompt */}
        <div className="min-w-0 flex-1">
          <button
            type="button"
            onClick={() => {
              soundSynth.playTap();
              onTapSpeak?.();
            }}
            className="inline-flex items-center gap-2 rounded-full px-3 py-1 border bg-amber-50/90 hover:bg-amber-100 border-amber-200 cursor-pointer"
          >
            <span className="text-sm font-extrabold text-slate-900">{style.mamaName}</span>
            <span className="inline-flex items-end gap-0.5 h-4" aria-hidden="true">
              {[0, 1, 2, 3].map((barIdx) => (
                <motion.span
                  key={barIdx}
                  animate={
                    state === 'speaking' || state === 'listening'
                      ? { height: ['5px', '15px', '7px', '14px', '5px'] }
                      : { height: '6px' }
                  }
                  transition={{
                    duration: 0.65,
                    delay: barIdx * 0.1,
                    repeat: state === 'speaking' || state === 'listening' ? Infinity : 0,
                  }}
                  className="w-1 rounded-full bg-emerald-600"
                />
              ))}
            </span>
          </button>

          {isAge4 ? (
            showAge4Caption && (
              <p
                data-testid="mama-prompt-text"
                className="mt-1.5 text-sm font-bold text-slate-800 line-clamp-2"
              >
                {displayedText}
              </p>
            )
          ) : (
            <p
              data-testid="mama-prompt-text"
              className="mt-1.5 text-base sm:text-xl font-extrabold text-slate-900 leading-snug line-clamp-2"
            >
              {displayedText}
            </p>
          )}
        </div>
      </div>

      {/* Right Action Buttons: Speaker Replay + Optional Age 4 Caption Toggle + Mute Toggle */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          data-testid="mama-repeat-prompt-btn"
          aria-label="Replay Prompt"
          onClick={() => {
            navigator.vibrate?.(15);
            soundSynth.playTap();
            onTapSpeak?.();
          }}
          className="w-10 h-10 rounded-full bg-amber-50 hover:bg-amber-100 border-2 border-amber-200 flex items-center justify-center text-amber-800 transition cursor-pointer"
        >
          <RotateCw className="w-4 h-4 stroke-[2.5]" />
        </button>

        {isAge4 && (
          <button
            type="button"
            aria-label="Toggle caption"
            onClick={() => setShowAge4Caption((prev) => !prev)}
            className="w-9 h-9 rounded-full bg-slate-100 hover:bg-amber-50 border border-slate-200 flex items-center justify-center text-sm font-bold text-slate-600 cursor-pointer"
          >
            💬
          </button>
        )}

        <button
          type="button"
          onClick={handleToggleMute}
          aria-label={isMuted ? 'Unmute' : 'Mute'}
          data-testid="mama-mute-button"
          className="w-11 h-11 rounded-full bg-slate-100 hover:bg-emerald-50 border-2 border-slate-200 flex items-center justify-center text-slate-700 transition cursor-pointer"
        >
          {isMuted ? (
            <VolumeX className="w-5 h-5 text-rose-500" />
          ) : (
            <Volume2 className="w-5 h-5 text-emerald-700" />
          )}
        </button>
      </div>
    </div>
  );
};
