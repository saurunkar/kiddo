import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Play, Volume2, VolumeX } from 'lucide-react';
import type { ChildProfile, LanguageTag } from '../types/contracts';
import { soundSynth } from '../lib/soundSynth';
import { voicePlayer } from '../lib/voicePlayer';
import {
  formatNumeralsForLang,
  LANGUAGE_META,
  MAMA_REGIONAL_STYLE,
  resolveAvatarSprite,
} from './curriculumMeta';
import { ParentHoldLockPill } from './ParentHoldLockPill';

export interface ChildAvatarLauncherProps {
  childrenProfiles: ChildProfile[];
  isOfflinePreview: boolean;
  onSelectChild: (child: ChildProfile) => void;
  onRequestParentGate: () => void;
}

const AGE_RING_COLORS: Record<4 | 5 | 6, { bg: string; text: string; border: string }> = {
  4: { bg: '#FFF8E1', text: '#E65100', border: '#FFE082' },
  5: { bg: '#E8F5E9', text: '#1B5E20', border: '#A5D6A7' },
  6: { bg: '#E3F2FD', text: '#0D47A1', border: '#90CAF9' },
};

export const ChildAvatarLauncher: React.FC<ChildAvatarLauncherProps> = ({
  childrenProfiles,
  onSelectChild,
  onRequestParentGate,
}) => {
  const [isMuted, setIsMuted] = useState<boolean>(() => soundSynth.isMuted);
  const siblings = childrenProfiles.slice(0, 5);

  const headerLang: LanguageTag = siblings[0]?.preferred_languages?.[0] ?? 'en-IN';
  const headerMamaName = MAMA_REGIONAL_STYLE[headerLang]?.mamaName ?? 'Mama';

  const handleToggleMute = () => {
    const nextMuted = soundSynth.toggleMute();
    setIsMuted(nextMuted);
    if (nextMuted) {
      voicePlayer.stop();
    } else {
      soundSynth.playTap();
    }
  };

  const handleCardSelect = (child: ChildProfile) => {
    const primaryLang: LanguageTag = child.preferred_languages?.[0] ?? 'en-IN';
    const langMeta = LANGUAGE_META[primaryLang] ?? LANGUAGE_META['en-IN'];
    navigator.vibrate?.(20);
    soundSynth.playTap();
    void voicePlayer.speak({
      text: `${langMeta.greetingPrefix} ${child.display_name}!`,
      languageTag: primaryLang,
    });
    onSelectChild(child);
  };

  return (
    <div
      data-testid="child-avatar-launcher"
      className="min-h-screen w-full flex flex-col justify-between overflow-x-hidden select-none"
      style={{
        background: 'linear-gradient(180deg, #E8F5E9 0%, #FCFDF9 52%, #E3F2FD 100%)',
      }}
    >
      {/* Clean Picture-First Top Bar: Lotus Emblem + Mama Name + Sound Toggle + 2s Hold Parent Lock */}
      <header className="w-full max-w-6xl mx-auto px-4 sm:px-6 pt-4 pb-2 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-white shadow-sm border-2 border-emerald-200 flex items-center justify-center">
            <img
              src="/catalog/evergreen_v1/sprites/lotus.svg"
              alt=""
              className="w-9 h-9 object-contain"
            />
          </div>
          <span className="text-xl sm:text-2xl font-extrabold tracking-tight text-emerald-950">
            {headerMamaName}
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={isMuted ? 'Unmute' : 'Mute'}
            data-testid="child-mute-toggle"
            className="w-11 h-11 rounded-full bg-white/95 border-2 border-slate-200 shadow-sm flex items-center justify-center text-slate-700 hover:border-emerald-300 active:scale-95 transition cursor-pointer"
          >
            {isMuted ? (
              <VolumeX className="w-5 h-5 text-rose-500" />
            ) : (
              <Volume2 className="w-5 h-5 text-emerald-700" />
            )}
          </button>

          <ParentHoldLockPill onUnlockRequest={onRequestParentGate} iconOnly />
        </div>
      </header>

      {/* Big Joyful Sibling Picture Cards */}
      <main className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-10 flex-1 flex flex-col items-center justify-center">
        {siblings.length === 0 ? (
          <div className="w-full max-w-sm bg-white rounded-3xl border-3 border-emerald-100 shadow-md p-8 flex flex-col items-center text-center">
            <img
              src="/catalog/evergreen_v1/sprites/mango.svg"
              alt=""
              className="w-24 h-24 mb-4 object-contain"
            />
            <span className="text-4xl" aria-hidden="true">
              🔒 👆
            </span>
          </div>
        ) : (
          <div
            className={`w-full grid gap-6 ${
              siblings.length === 1
                ? 'max-w-xs grid-cols-1'
                : siblings.length === 2
                  ? 'max-w-2xl grid-cols-1 sm:grid-cols-2'
                  : siblings.length === 3
                    ? 'max-w-4xl grid-cols-1 sm:grid-cols-3'
                    : 'max-w-6xl grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5'
            }`}
          >
            {siblings.map((child, idx) => {
              const spriteUrl = resolveAvatarSprite(child.avatar_id, idx);
              const primaryLang: LanguageTag = child.preferred_languages?.[0] ?? 'en-IN';
              const langMeta = LANGUAGE_META[primaryLang] ?? LANGUAGE_META['en-IN'];
              const ageBadge = AGE_RING_COLORS[child.age_years] ?? AGE_RING_COLORS[5];

              return (
                <motion.button
                  key={child.child_id}
                  type="button"
                  data-testid={`child-avatar-card-${child.child_id}`}
                  initial={{ opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.06, type: 'spring', stiffness: 280, damping: 22 }}
                  whileHover={{ y: -6, scale: 1.025 }}
                  whileTap={{ scale: 0.96 }}
                  onClick={() => handleCardSelect(child)}
                  className="group relative bg-white rounded-3xl p-6 shadow-md hover:shadow-xl border-3 border-slate-100 hover:border-emerald-300 transition-shadow flex flex-col items-center text-center cursor-pointer focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300"
                >
                  {/* Compact Picture Age Pill + Clean Language Pill */}
                  <div className="w-full flex items-center justify-between gap-2 mb-3">
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-extrabold border"
                      style={{
                        backgroundColor: ageBadge.bg,
                        color: ageBadge.text,
                        borderColor: ageBadge.border,
                      }}
                    >
                      <span aria-hidden="true">🎂</span>
                      <span>{formatNumeralsForLang(child.age_years, primaryLang)}</span>
                    </span>

                    <span
                      className="inline-flex items-center rounded-full px-3 py-0.5 text-xs font-extrabold border"
                      style={{
                        backgroundColor: langMeta.pillBg,
                        color: langMeta.pillText,
                        borderColor: langMeta.pillBorder,
                      }}
                    >
                      {langMeta.pillLabel}
                    </span>
                  </div>

                  {/* Huge Avatar Art Circle */}
                  <div className="w-32 h-32 rounded-full bg-gradient-to-b from-[#FFFDE7] to-[#E8F5E9] border-4 border-emerald-200 group-hover:border-emerald-400 flex items-center justify-center shadow-inner mb-4 transition-transform group-hover:scale-105">
                    <img
                      src={spriteUrl}
                      alt={child.display_name}
                      className="w-24 h-24 object-contain drop-shadow-xs"
                    />
                  </div>

                  {/* Child Display Name (strictly volatile React memory) */}
                  <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight line-clamp-1 mb-4">
                    {child.display_name}
                  </h2>

                  {/* Big Green Play Circle */}
                  <span
                    className="w-15 h-15 rounded-full flex items-center justify-center text-white shadow-lg group-hover:scale-110 transition-transform"
                    style={{
                      background: 'linear-gradient(135deg, #43A047 0%, #2E7D32 100%)',
                    }}
                  >
                    <Play className="w-7 h-7 fill-white ml-0.5" />
                  </span>
                </motion.button>
              );
            })}
          </div>
        )}
      </main>

      <div className="h-4" aria-hidden="true" />
    </div>
  );
};
