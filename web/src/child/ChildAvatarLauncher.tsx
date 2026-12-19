import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Sparkles, Volume2, VolumeX } from 'lucide-react';
import type { ChildProfile, LanguageTag } from '../types/contracts';
import { soundSynth } from '../lib/soundSynth';
import {
  getThemeForDay,
  LANGUAGE_META,
  resolveAvatarSprite,
} from './curriculumMeta';
import { ParentHoldLockPill } from './ParentHoldLockPill';

export interface ChildAvatarLauncherProps {
  childrenProfiles: ChildProfile[];
  isOfflinePreview: boolean;
  onSelectChild: (child: ChildProfile) => void;
  onRequestParentGate: () => void;
}

const AGE_BADGE_STYLES: Record<4 | 5 | 6, { bg: string; text: string; border: string; label: string }> = {
  4: {
    bg: '#FFF8E1',
    text: '#E65100',
    border: '#FFE082',
    label: 'Age 4 • Explorer',
  },
  5: {
    bg: '#E8F5E9',
    text: '#1B5E20',
    border: '#A5D6A7',
    label: 'Age 5 • Maker',
  },
  6: {
    bg: '#E3F2FD',
    text: '#0D47A1',
    border: '#90CAF9',
    label: 'Age 6 • Builder',
  },
};

export const ChildAvatarLauncher: React.FC<ChildAvatarLauncherProps> = ({
  childrenProfiles,
  isOfflinePreview,
  onSelectChild,
  onRequestParentGate,
}) => {
  const [isMuted, setIsMuted] = useState<boolean>(() => soundSynth.isMuted);
  const siblings = childrenProfiles.slice(0, 5);

  const handleToggleMute = () => {
    const nextMuted = soundSynth.toggleMute();
    setIsMuted(nextMuted);
    if (!nextMuted) {
      soundSynth.playTap();
    }
  };

  return (
    <div
      data-testid="child-avatar-launcher"
      className="min-h-screen w-full flex flex-col justify-between overflow-x-hidden select-none"
      style={{
        background: 'linear-gradient(180deg, #E8F5E9 0%, #FCFDF9 52%, #E3F2FD 100%)',
      }}
    >
      {/* Top Bar: Cozy Brand + Sound Mute + 2s Hold Parent Lock Pill */}
      <header className="w-full max-w-6xl mx-auto px-4 sm:px-6 pt-4 pb-2 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-white shadow-sm border border-emerald-200 flex items-center justify-center">
            <img
              src="/catalog/evergreen_v1/sprites/lotus.svg"
              alt="Mama Lotus Emblem"
              className="w-8 h-8 object-contain"
            />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-lg sm:text-xl font-extrabold tracking-tight text-emerald-950">
                Mama
              </span>
              {isOfflinePreview && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100/90 border border-amber-300 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
                  Offline Family Preview
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 font-medium">
              Cozy Indian Early Learning • Ages 4–6
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={isMuted ? 'Unmute gentle sounds' : 'Mute gentle sounds'}
            data-testid="child-mute-toggle"
            className="w-10 h-10 rounded-full bg-white/95 border-2 border-slate-200 shadow-sm flex items-center justify-center text-slate-700 hover:border-emerald-300 active:scale-95 transition cursor-pointer"
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-rose-500" /> : <Volume2 className="w-4 h-4 text-emerald-700" />}
          </button>

          <ParentHoldLockPill onUnlockRequest={onRequestParentGate} />
        </div>
      </header>

      {/* Main Content: Greeting + Crisp Plain White rounded-3xl Sibling Cards */}
      <main className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-10 flex-1 flex flex-col items-center justify-center">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
          className="text-center max-w-xl mb-8"
        >
          <div className="inline-flex items-center gap-2 rounded-full bg-white/90 border border-emerald-200 px-4 py-1.5 text-xs font-bold text-emerald-900 shadow-xs mb-3">
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            <span>Namaste! Tap your card to play today&apos;s pack</span>
          </div>
          <h1 className="text-2xl sm:text-4xl font-extrabold text-slate-900 tracking-tight">
            Who is playing with Mama today?
          </h1>
          <p className="mt-2 text-sm sm:text-base text-slate-600 font-medium">
            कौन खेलेगा आज? • Choose your picture card below
          </p>
        </motion.div>

        {siblings.length === 0 ? (
          <div className="w-full max-w-md bg-white rounded-3xl border-2 border-emerald-100 shadow-md p-8 text-center">
            <img
              src="/catalog/evergreen_v1/sprites/mango.svg"
              alt="Mango illustration"
              className="w-20 h-20 mx-auto mb-4 object-contain"
            />
            <h2 className="text-xl font-extrabold text-slate-800">
              Ask a Grown-Up to Add Your Card
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Press and hold the top-right <strong>Parent Lock</strong> button for 2 seconds to set up sibling profiles.
            </p>
          </div>
        ) : (
          <div
            className={`w-full grid gap-5 sm:gap-6 ${
              siblings.length === 1
                ? 'max-w-sm grid-cols-1'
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
              const extraLangs = (child.preferred_languages ?? []).slice(1, 3);
              const ageBadge = AGE_BADGE_STYLES[child.age_years] ?? AGE_BADGE_STYLES[5];
              const dayNormalized = (((child.curriculum_day_index || 1) - 1) % 180) + 1;
              const currentTheme = getThemeForDay(dayNormalized);

              return (
                <motion.button
                  key={child.child_id}
                  type="button"
                  data-testid={`child-avatar-card-${child.child_id}`}
                  initial={{ opacity: 0, y: 18 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.06, type: 'spring', stiffness: 280, damping: 22 }}
                  whileHover={{ y: -6, scale: 1.02 }}
                  whileTap={{ scale: 0.97 }}
                  onClick={() => {
                    navigator.vibrate?.(20);
                    soundSynth.playTap();
                    onSelectChild(child);
                  }}
                  className="group relative bg-white rounded-3xl p-6 shadow-md hover:shadow-xl border-2 border-slate-100 hover:border-emerald-300 transition-shadow flex flex-col items-center text-center cursor-pointer focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-300"
                >
                  {/* Age Badge */}
                  <span
                    className="inline-flex items-center rounded-full px-3 py-1 text-xs font-extrabold border mb-4"
                    style={{
                      backgroundColor: ageBadge.bg,
                      color: ageBadge.text,
                      borderColor: ageBadge.border,
                    }}
                  >
                    Age {child.age_years}
                  </span>

                  {/* Avatar Art Circle */}
                  <div className="w-28 h-28 rounded-full bg-gradient-to-b from-[#FFFDE7] to-[#E8F5E9] border-4 border-emerald-100 group-hover:border-emerald-300 flex items-center justify-center shadow-inner mb-4 transition-transform group-hover:scale-105">
                    <img
                      src={spriteUrl}
                      alt={`${child.display_name} avatar`}
                      className="w-20 h-20 object-contain drop-shadow-xs"
                    />
                  </div>

                  {/* Child Display Name (strictly volatile React memory) */}
                  <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight line-clamp-1">
                    {child.display_name}
                  </h2>

                  <p className="mt-1 text-xs font-semibold text-emerald-800">
                    {langMeta.greetingPrefix}, {child.display_name}!
                  </p>

                  {/* Preferred Indian Language Pill(s) */}
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
                    <span
                      className="inline-flex items-center rounded-full px-3 py-1 text-xs font-bold border"
                      style={{
                        backgroundColor: langMeta.pillBg,
                        color: langMeta.pillText,
                        borderColor: langMeta.pillBorder,
                      }}
                    >
                      {langMeta.pillLabel}
                    </span>
                    {extraLangs.map((tag) => {
                      const subMeta = LANGUAGE_META[tag];
                      if (!subMeta) return null;
                      return (
                        <span
                          key={tag}
                          className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold border"
                          style={{
                            backgroundColor: subMeta.pillBg,
                            color: subMeta.pillText,
                            borderColor: subMeta.pillBorder,
                          }}
                        >
                          {subMeta.pillLabel}
                        </span>
                      );
                    })}
                  </div>

                  {/* Current Theme Preview Strip */}
                  <div className="mt-4 w-full pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
                    <span className="font-semibold truncate">{currentTheme.title}</span>
                    <span className="inline-flex items-center gap-1 font-extrabold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full">
                      Day {dayNormalized} →
                    </span>
                  </div>
                </motion.button>
              );
            })}
          </div>
        )}
      </main>

      {/* Calm Footer Note — strictly zero external links */}
      <footer className="w-full max-w-6xl mx-auto px-4 py-4 text-center text-xs text-slate-500 font-medium">
        Safe Child Space • Calm Daily Cap • Zero Ads &amp; Zero External Links
      </footer>
    </div>
  );
};
