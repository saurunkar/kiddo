import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ArrowLeft, Check, Play, Sparkles, Volume2, VolumeX } from 'lucide-react';
import type { ChildProfile, LanguageTag, ModuleId } from '../types/contracts';
import { soundSynth } from '../lib/soundSynth';
import {
  ALL_MODULE_META,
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
  const raw = Array.from({ length: 6 }, (_, i) => ORDERED_MODULE_IDS[(start + i) % ORDERED_MODULE_IDS.length]);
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
  const childSprite = resolveAvatarSprite(child.avatar_id);
  const enabledSet = useMemo(() => new Set(child.enabled_modules ?? ORDERED_MODULE_IDS), [child.enabled_modules]);

  const visibleThemes = useMemo(() => {
    if (activeWeekFilter === 'ALL') return INDIAN_WEEKLY_THEMES;
    return INDIAN_WEEKLY_THEMES.filter((w) => w.weekNumber === activeWeekFilter);
  }, [activeWeekFilter]);

  const handleJumpToWeek = (weekNum: number) => {
    soundSynth.playTap();
    if (activeWeekFilter !== 'ALL') {
      setActiveWeekFilter('ALL');
      window.setTimeout(() => {
        weekRefs.current[weekNum]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    } else {
      weekRefs.current[weekNum]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div
      data-testid="theme-journey-road"
      className="min-h-screen w-full flex flex-col select-none pb-28"
      style={{
        background: 'linear-gradient(180deg, #E8F5E9 0%, #FCFDF9 48%, #E3F2FD 100%)',
      }}
    >
      {/* Edutainment-Inspired Curved Wave Header */}
      <header className="relative w-full overflow-hidden bg-gradient-to-r from-[#C8E6C9] via-[#E8F5E9] to-[#BBDEFB] pt-4 pb-12 sm:pb-16 shadow-xs">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 relative z-10">
          {/* Top Utility Controls */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              {canSwitchChild && (
                <button
                  type="button"
                  onClick={() => {
                    soundSynth.playTap();
                    onSwitchChild();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/95 border-2 border-slate-200 px-3.5 py-1.5 text-xs sm:text-sm font-bold text-slate-700 shadow-xs hover:border-emerald-300 active:scale-95 transition cursor-pointer"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Switch Card</span>
                </button>
              )}
              {isOfflinePreview && (
                <span className="rounded-full bg-amber-100/95 border border-amber-300 px-3 py-1 text-xs font-bold text-amber-900">
                  180-Day Offline Catalog
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
                onClick={() => {
                  const muted = soundSynth.toggleMute();
                  setIsMuted(muted);
                  if (!muted) soundSynth.playTap();
                }}
                className="w-9 h-9 rounded-full bg-white/95 border-2 border-slate-200 flex items-center justify-center text-slate-700 shadow-xs cursor-pointer"
              >
                {isMuted ? <VolumeX className="w-4 h-4 text-rose-500" /> : <Volume2 className="w-4 h-4 text-emerald-700" />}
              </button>
              <ParentHoldLockPill onUnlockRequest={onRequestParentGate} compact />
            </div>
          </div>

          {/* Child Banner + Current Theme */}
          <div className="mt-4 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-white border-4 border-emerald-300 shadow-md flex items-center justify-center shrink-0">
                <img
                  src={childSprite}
                  alt={`${child.display_name} avatar`}
                  className="w-12 h-12 sm:w-14 sm:h-14 object-contain"
                />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="rounded-full bg-white/90 border border-emerald-200 px-2.5 py-0.5 text-xs font-extrabold text-emerald-900">
                    Age {child.age_years}
                  </span>
                  <span
                    className="rounded-full px-2.5 py-0.5 text-xs font-bold border"
                    style={{
                      backgroundColor: langMeta.pillBg,
                      color: langMeta.pillText,
                      borderColor: langMeta.pillBorder,
                    }}
                  >
                    {langMeta.pillLabel}
                  </span>
                  <span className="rounded-full bg-white/90 border border-sky-200 px-2.5 py-0.5 text-xs font-bold text-sky-900">
                    Day {todayDayIndex} of 180
                  </span>
                </div>
                <h1 className="mt-1 text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
                  {langMeta.greetingPrefix}, {child.display_name}!
                </h1>
                <p className="text-xs sm:text-sm text-slate-700 font-semibold">
                  Week {todayTheme.weekNumber} of 26 • {todayTheme.title} ({todayTheme.localSubtitle})
                </p>
              </div>
            </div>

            <motion.button
              type="button"
              data-testid="header-play-todays-pack"
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.96 }}
              onClick={() => {
                navigator.vibrate?.(20);
                soundSynth.playSuccess();
                onPlayDay(todayDayIndex);
              }}
              className="inline-flex items-center gap-2.5 rounded-full px-6 py-3.5 text-sm sm:text-base font-extrabold text-white shadow-lg cursor-pointer"
              style={{
                background: 'linear-gradient(135deg, #43A047 0%, #2E7D32 100%)',
                boxShadow: '0 8px 22px rgba(46, 125, 50, 0.32)',
              }}
            >
              <Play className="w-5 h-5 fill-white" />
              <span>Play Today&apos;s Pack</span>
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

      {/* Nihao-Style Stitched Circular Module Badges for All 8 Modules */}
      <section
        aria-label="8 Learning Modules"
        className="w-full max-w-5xl mx-auto px-4 sm:px-6 -mt-3 relative z-20"
      >
        <div className="bg-white/95 rounded-3xl border-2 border-emerald-100 shadow-sm p-4">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-900">
              8 Playful Learning Badges • आज के खेल
            </span>
            <span className="text-xs font-semibold text-slate-500">
              Calm Daily Cap: {child.cap_minutes} min
            </span>
          </div>
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-2.5 sm:gap-3">
            {ALL_MODULE_META.map((mod) => {
              const isEnabled = enabledSet.has(mod.id);
              return (
                <div
                  key={mod.id}
                  data-testid={`module-badge-${mod.id}`}
                  className={`flex flex-col items-center text-center transition-opacity ${
                    isEnabled ? 'opacity-100' : 'opacity-45'
                  }`}
                >
                  {/* Nihao-inspired stitched circular badge */}
                  <div
                    className="w-13 h-13 sm:w-14 sm:h-14 rounded-full p-1 shadow-xs flex items-center justify-center"
                    style={{ backgroundColor: mod.bgColor }}
                  >
                    <div
                      className="w-full h-full rounded-full border-2 border-dashed flex items-center justify-center"
                      style={{ borderColor: mod.ringColor }}
                    >
                      <span className="text-xl" aria-hidden="true">
                        {mod.emoji}
                      </span>
                    </div>
                  </div>
                  <span
                    className="mt-1 text-[11px] font-extrabold leading-tight"
                    style={{ color: mod.textColor }}
                  >
                    {mod.shortTitle}
                  </span>
                  <span className="text-[10px] text-slate-500 leading-tight hidden sm:block">
                    {mod.hindiHint}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 26 Indian Weekly Themes Quick-Jump Strip */}
      <section
        aria-label="26 Weekly Indian Themes"
        className="w-full max-w-5xl mx-auto px-4 sm:px-6 mt-4"
      >
        <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-thin">
          <button
            type="button"
            onClick={() => {
              soundSynth.playTap();
              setActiveWeekFilter('ALL');
            }}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-extrabold border transition cursor-pointer ${
              activeWeekFilter === 'ALL'
                ? 'bg-emerald-700 text-white border-emerald-800 shadow-xs'
                : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300'
            }`}
          >
            All 26 Themes (180 Days)
          </button>
          {INDIAN_WEEKLY_THEMES.map((theme) => {
            const isCurrentWeek = theme.weekNumber === todayTheme.weekNumber;
            const isSelected = activeWeekFilter === theme.weekNumber;
            return (
              <button
                key={theme.themeId}
                type="button"
                onClick={() => handleJumpToWeek(theme.weekNumber)}
                className={`shrink-0 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold border transition cursor-pointer ${
                  isSelected || isCurrentWeek
                    ? 'bg-amber-50 border-amber-400 text-amber-950 shadow-xs'
                    : 'bg-white/90 border-slate-200 text-slate-700 hover:border-emerald-300'
                }`}
              >
                <img src={theme.spritePath} alt="" className="w-4 h-4 object-contain" />
                <span>
                  W{theme.weekNumber}: {theme.title}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Winding Stepping-Stone Path Across All 26 Themes / 180 Days */}
      <main className="w-full max-w-4xl mx-auto px-4 sm:px-6 mt-4 space-y-8">
        {visibleThemes.map((theme) => {
          const daysInTheme = Array.from(
            { length: theme.endDay - theme.startDay + 1 },
            (_, idx) => theme.startDay + idx,
          );
          const includesToday =
            todayDayIndex >= theme.startDay && todayDayIndex <= theme.endDay;

          return (
            <section
              key={theme.themeId}
              ref={(el) => {
                weekRefs.current[theme.weekNumber] = el;
              }}
              data-testid={`theme-week-${theme.weekNumber}`}
              className="bg-white/90 rounded-3xl border-2 shadow-sm p-5 sm:p-7 relative overflow-hidden"
              style={{
                borderColor: includesToday ? theme.accentBorder : '#E2E8F0',
              }}
            >
              {/* Weekly Theme Milestone Banner */}
              <div
                className="rounded-2xl p-4 border flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6"
                style={{
                  backgroundColor: theme.accentBg,
                  borderColor: theme.accentBorder,
                }}
              >
                <div className="flex items-center gap-3.5">
                  <div className="w-14 h-14 rounded-2xl bg-white border border-white/80 shadow-xs flex items-center justify-center shrink-0">
                    <img
                      src={theme.spritePath}
                      alt={theme.title}
                      className="w-10 h-10 object-contain"
                    />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className="text-xs font-extrabold uppercase tracking-wide"
                        style={{ color: theme.accentColor }}
                      >
                        Week {theme.weekNumber} of 26 • Days {theme.startDay}–{theme.endDay}
                      </span>
                      {includesToday && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-600 text-white text-[11px] font-extrabold px-2.5 py-0.5">
                          <Sparkles className="w-3 h-3" /> Today&apos;s Theme
                        </span>
                      )}
                    </div>
                    <h2 className="text-lg sm:text-xl font-extrabold text-slate-900">
                      {theme.title}
                    </h2>
                    <p className="text-xs text-slate-700 font-medium">
                      {theme.localSubtitle} — {theme.description}
                    </p>
                  </div>
                </div>
              </div>

              {/* Winding Stepping Stones (Alternating Left / Right like edutainment PageRoad) */}
              <div className="relative max-w-xl mx-auto py-2">
                {/* Winding Center Dashed Spine */}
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
                          isOnRight ? 'justify-end sm:pr-6' : 'justify-start sm:pl-6'
                        }`}
                      >
                        <div
                          className={`flex items-center gap-3.5 max-w-full ${
                            isOnRight ? 'flex-row-reverse text-right' : 'flex-row text-left'
                          }`}
                        >
                          {/* Circular Day Stepping-Stone Node */}
                          <motion.button
                            type="button"
                            disabled={!canTapDay}
                            data-testid={`day-node-${dayNumber}`}
                            whileHover={canTapDay ? { scale: 1.07 } : undefined}
                            whileTap={canTapDay ? { scale: 0.94 } : undefined}
                            onClick={() => {
                              if (!canTapDay) return;
                              navigator.vibrate?.(18);
                              soundSynth.playTap();
                              onPlayDay(dayNumber);
                            }}
                            aria-label={`Day ${dayNumber} ${
                              isToday ? "Today's Pack" : isPassed ? 'Completed' : 'Upcoming'
                            }`}
                            className={`relative w-16 h-16 sm:w-18 sm:h-18 rounded-full flex flex-col items-center justify-center shrink-0 transition shadow-md ${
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
                                <Check className="w-6 h-6 stroke-[3]" />
                                <span className="text-[10px] font-extrabold">Day {dayNumber}</span>
                              </>
                            ) : isToday ? (
                              <>
                                <Play className="w-6 h-6 fill-white" />
                                <span className="text-[10px] font-extrabold">Day {dayNumber}</span>
                              </>
                            ) : (
                              <>
                                <span className="text-sm font-extrabold">{dayNumber}</span>
                                <span className="text-[10px] font-semibold">Day</span>
                              </>
                            )}
                          </motion.button>

                          {/* Stepping Stone Label + Stitched Mini Module Badges + CTA */}
                          <div className="bg-white/95 rounded-2xl border border-slate-200/90 px-3.5 py-2.5 shadow-xs">
                            <div
                              className={`flex items-center gap-1.5 flex-wrap ${
                                isOnRight ? 'justify-end' : 'justify-start'
                              }`}
                            >
                              <span className="text-xs font-extrabold text-slate-800">
                                Day {dayNumber}
                              </span>
                              {isPassed && (
                                <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full">
                                  Completed ✓
                                </span>
                              )}
                              {isToday && (
                                <span className="text-[11px] font-extrabold text-amber-900 bg-amber-100 px-2 py-0.5 rounded-full">
                                  Today!
                                </span>
                              )}
                            </div>

                            {/* Mini stitched circular module badges for this day */}
                            <div
                              className={`mt-1.5 flex items-center gap-1.5 ${
                                isOnRight ? 'justify-end' : 'justify-start'
                              }`}
                            >
                              {dayModules.map((modId) => {
                                const meta = MODULE_META_BY_ID[modId];
                                if (!meta) return null;
                                return (
                                  <span
                                    key={modId}
                                    title={meta.shortTitle}
                                    className="w-7 h-7 rounded-full p-0.5 inline-flex items-center justify-center"
                                    style={{ backgroundColor: meta.bgColor }}
                                  >
                                    <span
                                      className="w-full h-full rounded-full border border-dashed inline-flex items-center justify-center text-xs"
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
                                onClick={() => {
                                  navigator.vibrate?.(20);
                                  soundSynth.playSuccess();
                                  onPlayDay(dayNumber);
                                }}
                                className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#66BB6A] to-[#43A047] text-white text-xs font-extrabold px-3.5 py-1.5 shadow-sm hover:brightness-105 active:scale-95 transition cursor-pointer"
                              >
                                <Play className="w-3.5 h-3.5 fill-white" />
                                <span>Play Today&apos;s Pack</span>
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

      {/* Bottom Floating Play Today's Pack Bar (edutainment WidgetJouerMaintenantButton style) */}
      <div className="fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur-md border-t border-emerald-100 px-4 py-3 shadow-lg">
        <div className="max-w-4xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={todayTheme.spritePath}
              alt=""
              className="w-9 h-9 object-contain shrink-0"
            />
            <div className="min-w-0">
              <p className="text-xs font-extrabold text-slate-900 truncate">
                Day {todayDayIndex} • {todayTheme.title}
              </p>
              <p className="text-[11px] text-slate-600 truncate">
                Calm pace • Zero streaks • Stop anytime
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="bottom-play-todays-pack"
            onClick={() => {
              navigator.vibrate?.(20);
              soundSynth.playSuccess();
              onPlayDay(todayDayIndex);
            }}
            className="shrink-0 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#FFA726] to-[#FB8C00] text-white font-extrabold text-sm px-5 py-2.5 shadow-md hover:brightness-105 active:scale-95 transition cursor-pointer"
          >
            <Play className="w-4 h-4 fill-white" />
            <span>Play Today&apos;s Pack</span>
          </button>
        </div>
      </div>
    </div>
  );
};
