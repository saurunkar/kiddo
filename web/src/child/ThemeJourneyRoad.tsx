import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Play, Users, Volume2, VolumeX } from 'lucide-react';
import type { ChildProfile, LanguageTag, ModuleId } from '../types/contracts';
import { soundSynth } from '../lib/soundSynth';
import { voicePlayer } from '../lib/voicePlayer';
import {
  ALL_MODULE_META,
  formatNumeralsForLang,
  getThemeForDay,
  INDIAN_WEEKLY_THEMES,
  LANGUAGE_META,
  MODULE_META_BY_ID,
  resolveAvatarSprite,
} from './curriculumMeta';
import { ParentHoldLockPill } from './ParentHoldLockPill';

export interface ThemeJourneyRoadProps {
  child: ChildProfile;
  isOfflinePreview: boolean;
  canSwitchChild: boolean;
  onSwitchChild: () => void;
  onPlayDay: (dayIndex: number) => void;
  onRequestParentGate: () => void;
}

const ORDERED_MODULE_IDS: readonly ModuleId[] = [
  'phonics_echo',
  'number_grab',
  'sort_classify',
  'cause_effect',
  'story_sequence',
  'pattern_mat',
  'habits_emotion',
  'book_scavenger',
];

function getModulesForDay(dayIndex: number, enabledModules: ModuleId[]): ModuleId[] {
  const start = (dayIndex - 1) % ORDERED_MODULE_IDS.length;
  const raw = Array.from(
    { length: 6 },
    (_, i) => ORDERED_MODULE_IDS[(start + i) % ORDERED_MODULE_IDS.length],
  );
  if (!enabledModules || enabledModules.length === 0) return raw;
  const enabledSet = new Set(enabledModules);
  const filtered = raw.filter((m) => enabledSet.has(m));
  return filtered.length > 0 ? filtered : enabledModules;
}

export const ThemeJourneyRoad: React.FC<ThemeJourneyRoadProps> = ({
  child,
  isOfflinePreview,
  canSwitchChild,
  onSwitchChild,
  onPlayDay,
  onRequestParentGate,
}) => {
  const [isMuted, setIsMuted] = useState<boolean>(() => soundSynth.isMuted);
  const todayDayIndex = useMemo(
    () => (((child.curriculum_day_index || 1) - 1) % 180) + 1,
    [child.curriculum_day_index],
  );
  const todayTheme = useMemo(() => getThemeForDay(todayDayIndex), [todayDayIndex]);
  const [activeWeekFilter, setActiveWeekFilter] = useState<number | 'ALL'>('ALL');
  const currentNodeRef = useRef<HTMLDivElement | null>(null);
  const weekRefs = useRef<Record<number, HTMLElement | null>>({});

  useEffect(() => {
    const timer = window.setTimeout(() => {
      currentNodeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 140);
    return () => window.clearTimeout(timer);
  }, [child.child_id, todayDayIndex]);

  const primaryLang: LanguageTag = child.preferred_languages?.[0] ?? 'en-IN';
  const langMeta = LANGUAGE_META[primaryLang] ?? LANGUAGE_META['en-IN'];
  const isAge4 = child.age_years === 4;
  const childSprite = resolveAvatarSprite(child.avatar_id);
  const enabledSet = useMemo(
    () => new Set(child.enabled_modules ?? ORDERED_MODULE_IDS),
    [child.enabled_modules],
  );

  const visibleThemes = useMemo(() => {
    if (activeWeekFilter === 'ALL') return INDIAN_WEEKLY_THEMES;
    return INDIAN_WEEKLY_THEMES.filter((w) => w.weekNumber === activeWeekFilter);
  }, [activeWeekFilter]);

  const handleJumpToWeek = (weekNum: number, spokenTitle: string) => {
    soundSynth.playTap();
    void voicePlayer.speak({ text: spokenTitle, languageTag: primaryLang });
    if (activeWeekFilter !== 'ALL') {
      setActiveWeekFilter('ALL');
      window.setTimeout(() => {
        weekRefs.current[weekNum]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    } else {
      weekRefs.current[weekNum]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const todayTitle = todayTheme.titles[primaryLang] ?? todayTheme.titles['en-IN'];

  return (
    <div
      data-testid="theme-journey-road"
      className="min-h-screen w-full flex flex-col select-none pb-28"
      style={{
        background: 'linear-gradient(180deg, #E8F5E9 0%, #FCFDF9 48%, #E3F2FD 100%)',
      }}
    >
      {/* Edutainment-Inspired Curved Wave Header */}
      <header className="relative w-full overflow-hidden bg-gradient-to-r from-[#C8E6C9] via-[#E8F5E9] to-[#BBDEFB] pt-4 pb-12 sm:pb-14 shadow-xs">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 relative z-10">
          {/* Top Utility Controls — Pure Icons */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {canSwitchChild && (
                <button
                  type="button"
                  aria-label="Switch Child"
                  onClick={() => {
                    voicePlayer.stop();
                    soundSynth.playTap();
                    onSwitchChild();
                  }}
                  className="w-11 h-11 rounded-full bg-white/95 border-2 border-slate-200 flex items-center justify-center text-slate-700 shadow-xs hover:border-emerald-300 active:scale-95 transition cursor-pointer"
                >
                  <Users className="w-5 h-5 text-emerald-700" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label={isMuted ? 'Unmute' : 'Mute'}
                onClick={() => {
                  const muted = soundSynth.toggleMute();
                  setIsMuted(muted);
                  if (muted) {
                    voicePlayer.stop();
                  } else {
                    soundSynth.playTap();
                  }
                }}
                className="w-11 h-11 rounded-full bg-white/95 border-2 border-slate-200 flex items-center justify-center text-slate-700 shadow-xs cursor-pointer"
              >
                {isMuted ? (
                  <VolumeX className="w-5 h-5 text-rose-500" />
                ) : (
                  <Volume2 className="w-5 h-5 text-emerald-700" />
                )}
              </button>

              <ParentHoldLockPill
                onUnlockRequest={onRequestParentGate}
                languageTag={primaryLang}
                iconOnly
              />
            </div>
          </div>

          {/* Child Picture Banner + Giant Pulsing Play Button */}
          <div className="mt-3 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-18 h-18 sm:w-20 sm:h-20 rounded-full bg-white border-4 border-emerald-300 shadow-md flex items-center justify-center shrink-0">
                <img
                  src={childSprite}
                  alt={child.display_name}
                  className="w-13 h-13 sm:w-15 sm:h-15 object-contain"
                />
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span
                    className="rounded-full px-2.5 py-0.5 text-xs font-extrabold border"
                    style={{
                      backgroundColor: langMeta.pillBg,
                      color: langMeta.pillText,
                      borderColor: langMeta.pillBorder,
                    }}
                  >
                    {langMeta.pillLabel}
                  </span>
                </div>

                <h1 className="mt-1 text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight truncate">
                  {child.display_name}
                </h1>

                {!isAge4 && (
                  <p className="text-sm font-extrabold text-emerald-900 truncate">
                    {todayTheme.medallionEmoji} {todayTitle}
                  </p>
                )}
              </div>
            </div>

            <motion.button
              type="button"
              data-testid="header-play-todays-pack"
              aria-label={langMeta.playWord}
              animate={{ scale: [1, 1.06, 1] }}
              transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
              whileTap={{ scale: 0.94 }}
              onClick={() => {
                navigator.vibrate?.(20);
                soundSynth.playSuccess();
                onPlayDay(todayDayIndex);
              }}
              className="shrink-0 inline-flex items-center justify-center gap-2 rounded-full px-6 py-4 text-base font-extrabold text-white shadow-lg cursor-pointer"
              style={{
                background: 'linear-gradient(135deg, #43A047 0%, #2E7D32 100%)',
                boxShadow: '0 8px 22px rgba(46, 125, 50, 0.32)',
              }}
            >
              <Play className="w-7 h-7 fill-white" />
              {!isAge4 && <span>{langMeta.playWord}</span>}
            </motion.button>
          </div>
        </div>

        {/* Edutainment Curved SVG Wave Divider */}
        <svg
          viewBox="0 0 1440 96"
          preserveAspectRatio="none"
          aria-hidden="true"
          className="absolute bottom-0 left-0 w-full h-9 sm:h-12 text-[#ECF7EE]"
        >
          <path
            fill="currentColor"
            d="M0,40 C280,105 560,-10 880,48 C1120,88 1310,32 1440,18 L1440,96 L0,96 Z"
          />
        </svg>
      </header>

      {/* 8 Nihao-Style Stitched Circular Module Badges */}
      <section
        aria-label="Modules"
        className="w-full max-w-5xl mx-auto px-4 sm:px-6 -mt-3 relative z-20"
      >
        <div className="bg-white/95 rounded-3xl border-2 border-emerald-100 shadow-sm p-3.5 sm:p-4">
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-2.5 sm:gap-3">
            {ALL_MODULE_META.map((mod) => {
              const isEnabled = enabledSet.has(mod.id);
              const modWord = mod.labels[primaryLang] ?? mod.labels['en-IN'];
              return (
                <button
                  key={mod.id}
                  type="button"
                  data-testid={`module-badge-${mod.id}`}
                  onClick={() => {
                    soundSynth.playTap();
                    void voicePlayer.speak({ text: modWord, languageTag: primaryLang });
                  }}
                  className={`flex flex-col items-center text-center transition cursor-pointer ${
                    isEnabled ? 'opacity-100 hover:scale-105' : 'opacity-40'
                  }`}
                >
                  <div
                    className="w-13 h-13 sm:w-14 sm:h-14 rounded-full p-1 shadow-xs flex items-center justify-center"
                    style={{ backgroundColor: mod.bgColor }}
                  >
                    <div
                      className="w-full h-full rounded-full border-2 border-dashed flex items-center justify-center"
                      style={{ borderColor: mod.ringColor }}
                    >
                      <span className="text-2xl" aria-hidden="true">
                        {mod.emoji}
                      </span>
                    </div>
                  </div>
                  {!isAge4 && (
                    <span
                      className="mt-1 text-[11px] font-extrabold leading-tight line-clamp-1"
                      style={{ color: mod.textColor }}
                    >
                      {modWord}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 26 Indian Theme Picture Medallions Ribbon */}
      <section className="w-full max-w-5xl mx-auto px-4 sm:px-6 mt-4">
        <div className="flex items-center gap-2.5 overflow-x-auto pb-2 scrollbar-thin">
          <button
            type="button"
            aria-label="All Themes"
            onClick={() => {
              soundSynth.playTap();
              setActiveWeekFilter('ALL');
            }}
            className={`shrink-0 w-12 h-12 rounded-full border-2 flex items-center justify-center text-xl transition cursor-pointer ${
              activeWeekFilter === 'ALL'
                ? 'bg-emerald-600 text-white border-emerald-700 shadow-sm'
                : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300'
            }`}
          >
            🗺️
          </button>

          {INDIAN_WEEKLY_THEMES.map((theme) => {
            const isCurrentWeek = theme.weekNumber === todayTheme.weekNumber;
            const isSelected = activeWeekFilter === theme.weekNumber;
            const locTitle = theme.titles[primaryLang] ?? theme.titles['en-IN'];

            return (
              <button
                key={theme.themeId}
                type="button"
                onClick={() => handleJumpToWeek(theme.weekNumber, locTitle)}
                className={`shrink-0 inline-flex items-center gap-2 rounded-full px-3.5 py-2 border-2 transition cursor-pointer ${
                  isSelected || isCurrentWeek
                    ? 'bg-amber-50 border-amber-400 text-amber-950 shadow-xs'
                    : 'bg-white/95 border-slate-200 text-slate-800 hover:border-emerald-300'
                }`}
              >
                <span className="text-xl" aria-hidden="true">
                  {theme.medallionEmoji}
                </span>
                {!isAge4 && <span className="text-xs font-extrabold">{locTitle}</span>}
              </button>
            );
          })}
        </div>
      </section>

      {/* Visual Stepping-Stone Path Across All 26 Indian Themes / 180 Days */}
      <main className="w-full max-w-3xl mx-auto px-4 sm:px-6 mt-4 space-y-7">
        {visibleThemes.map((theme) => {
          const daysInTheme = Array.from(
            { length: theme.endDay - theme.startDay + 1 },
            (_, idx) => theme.startDay + idx,
          );
          const includesToday =
            todayDayIndex >= theme.startDay && todayDayIndex <= theme.endDay;
          const localizedThemeTitle = theme.titles[primaryLang] ?? theme.titles['en-IN'];

          return (
            <section
              key={theme.themeId}
              ref={(el) => {
                weekRefs.current[theme.weekNumber] = el;
              }}
              data-testid={`theme-week-${theme.weekNumber}`}
              className="bg-white/90 rounded-3xl border-3 shadow-sm p-5 sm:p-6 relative overflow-hidden"
              style={{
                borderColor: includesToday ? theme.accentBorder : '#E2E8F0',
              }}
            >
              {/* Big Picture Medallion Header */}
              <button
                type="button"
                onClick={() => {
                  soundSynth.playTap();
                  void voicePlayer.speak({ text: localizedThemeTitle, languageTag: primaryLang });
                }}
                className="w-full rounded-2xl p-3.5 border-2 flex items-center justify-center sm:justify-start gap-3.5 mb-6 cursor-pointer"
                style={{
                  backgroundColor: theme.accentBg,
                  borderColor: theme.accentBorder,
                }}
              >
                <div className="w-15 h-15 rounded-full bg-white border-2 border-white shadow-xs flex items-center justify-center shrink-0">
                  <img
                    src={theme.spritePath}
                    alt=""
                    className="w-11 h-11 object-contain"
                  />
                </div>
                <span className="text-3xl" aria-hidden="true">
                  {theme.medallionEmoji}
                </span>
                <h2
                  className="text-lg sm:text-xl font-extrabold"
                  style={{ color: theme.accentColor }}
                >
                  {localizedThemeTitle}
                </h2>
              </button>

              {/* Winding Stepping Stones (Icon-Only on Stones for Age 4!) */}
              <div className="relative max-w-md mx-auto py-2">
                <div
                  aria-hidden="true"
                  className="absolute inset-y-4 left-1/2 -translate-x-1/2 w-1 border-l-4 border-dashed border-emerald-200/90 pointer-events-none"
                />

                <div className="space-y-5 relative z-10">
                  {daysInTheme.map((dayNumber) => {
                    const isPassed = dayNumber < todayDayIndex;
                    const isToday = dayNumber === todayDayIndex;
                    const isOnRight = dayNumber % 2 === 0;
                    const dayModules = getModulesForDay(dayNumber, child.enabled_modules).slice(0, 3);
                    const canTapDay = isPassed || isToday || isOfflinePreview;

                    return (
                      <div
                        key={dayNumber}
                        ref={isToday ? currentNodeRef : undefined}
                        className={`flex items-center w-full ${
                          isOnRight ? 'justify-end sm:pr-4' : 'justify-start sm:pl-4'
                        }`}
                      >
                        <div
                          className={`flex items-center gap-3 ${
                            isOnRight ? 'flex-row-reverse' : 'flex-row'
                          }`}
                        >
                          {/* Circular Picture Stepping-Stone Node */}
                          <motion.button
                            type="button"
                            disabled={!canTapDay}
                            data-testid={`day-node-${dayNumber}`}
                            aria-label={formatNumeralsForLang(dayNumber, primaryLang)}
                            animate={isToday ? { scale: [1, 1.08, 1] } : undefined}
                            transition={
                              isToday ? { duration: 1.6, repeat: Infinity, ease: 'easeInOut' } : undefined
                            }
                            whileHover={canTapDay ? { scale: 1.09 } : undefined}
                            whileTap={canTapDay ? { scale: 0.93 } : undefined}
                            onClick={() => {
                              if (!canTapDay) return;
                              navigator.vibrate?.(18);
                              soundSynth.playTap();
                              onPlayDay(dayNumber);
                            }}
                            className={`relative w-18 h-18 sm:w-20 sm:h-20 rounded-full flex flex-col items-center justify-center shrink-0 transition shadow-md ${
                              isToday
                                ? 'bg-gradient-to-b from-[#FFA726] to-[#FB8C00] text-white ring-4 ring-amber-200 cursor-pointer'
                                : isPassed
                                  ? 'bg-[#66BB6A] text-white border-4 border-emerald-100 cursor-pointer'
                                  : canTapDay
                                    ? 'bg-white text-slate-700 border-4 border-slate-200 hover:border-sky-300 cursor-pointer'
                                    : 'bg-slate-100 text-slate-400 border-4 border-slate-200/80 cursor-default'
                            }`}
                          >
                            {isPassed ? (
                              <>
                                <Check className="w-7 h-7 stroke-[3]" />
                                {!isAge4 && (
                                  <span className="text-xs font-extrabold">
                                    {formatNumeralsForLang(dayNumber, primaryLang)}
                                  </span>
                                )}
                              </>
                            ) : isToday ? (
                              <>
                                <Play className="w-8 h-8 fill-white ml-0.5" />
                                {!isAge4 && (
                                  <span className="text-xs font-extrabold">
                                    {formatNumeralsForLang(dayNumber, primaryLang)}
                                  </span>
                                )}
                              </>
                            ) : isAge4 ? (
                              <span className="text-2xl opacity-75" aria-hidden="true">
                                {theme.medallionEmoji}
                              </span>
                            ) : (
                              <span className="text-base font-extrabold">
                                {formatNumeralsForLang(dayNumber, primaryLang)}
                              </span>
                            )}
                          </motion.button>

                          {/* Stitched Mini Module Picture Badges + Pulsing Today Play Button */}
                          <div className="bg-white/95 rounded-2xl border border-slate-200/90 px-3 py-2 shadow-xs flex items-center gap-2">
                            <div className="flex items-center gap-1.5">
                              {dayModules.map((modId) => {
                                const meta = MODULE_META_BY_ID[modId];
                                if (!meta) return null;
                                return (
                                  <span
                                    key={modId}
                                    aria-hidden="true"
                                    className="w-8 h-8 rounded-full p-0.5 inline-flex items-center justify-center"
                                    style={{ backgroundColor: meta.bgColor }}
                                  >
                                    <span
                                      className="w-full h-full rounded-full border border-dashed inline-flex items-center justify-center text-sm"
                                      style={{ borderColor: meta.ringColor }}
                                    >
                                      {meta.emoji}
                                    </span>
                                  </span>
                                );
                              })}
                            </div>

                            {isToday && (
                              <button
                                type="button"
                                data-testid="road-play-todays-pack"
                                aria-label={langMeta.playWord}
                                onClick={() => {
                                  navigator.vibrate?.(20);
                                  soundSynth.playSuccess();
                                  onPlayDay(dayNumber);
                                }}
                                className="inline-flex items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#66BB6A] to-[#43A047] text-white text-xs font-extrabold px-3.5 py-2 shadow-sm hover:brightness-105 active:scale-95 transition cursor-pointer"
                              >
                                <Play className="w-4 h-4 fill-white" />
                                {!isAge4 && <span>{langMeta.playWord}</span>}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          );
        })}
      </main>

      {/* Bottom Floating Giant Play Medallion Bar */}
      <div className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-emerald-100 px-4 py-3 shadow-lg">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={todayTheme.spritePath}
              alt=""
              className="w-11 h-11 object-contain shrink-0"
            />
            <span className="text-2xl" aria-hidden="true">
              {todayTheme.medallionEmoji}
            </span>
            {!isAge4 && (
              <span className="text-base font-extrabold text-slate-900 truncate">
                {todayTitle}
              </span>
            )}
          </div>

          <motion.button
            type="button"
            data-testid="bottom-play-todays-pack"
            aria-label={langMeta.playWord}
            animate={{ scale: [1, 1.05, 1] }}
            transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
            onClick={() => {
              navigator.vibrate?.(20);
              soundSynth.playSuccess();
              onPlayDay(todayDayIndex);
            }}
            className="shrink-0 inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#FFA726] to-[#FB8C00] text-white font-extrabold text-base px-6 py-3 shadow-md hover:brightness-105 active:scale-95 transition cursor-pointer"
          >
            <Play className="w-5 h-5 fill-white" />
            {!isAge4 && <span>{langMeta.playWord}</span>}
          </motion.button>
        </div>
      </div>
    </div>
  );
};
