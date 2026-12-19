import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Film,
  Moon,
  RotateCw,
  Sparkles,
  Users,
} from 'lucide-react';
import type {
  ChildProfile,
  DailyPack,
  LanguageTag,
  LockState,
  PackScene,
  TimerLedger,
} from '../types/contracts';
import { apiClient } from '../lib/apiClient';
import { offlineCatalog } from '../lib/offlineCatalog';
import { soundSynth } from '../lib/soundSynth';
import {
  getThemeForDay,
  LANGUAGE_META,
  MODULE_META_BY_ID,
  resolveAvatarSprite,
} from './curriculumMeta';
import { MamaMascot, type MamaMascotState } from './MamaMascot';
import { MicroVideoModal } from './MicroVideoModal';
import { ParentHoldLockPill } from './ParentHoldLockPill';
import { DragDropEngine } from './engines/DragDropEngine';
import { SortEngine } from './engines/SortEngine';
import { TapEngine } from './engines/TapEngine';
import { TraceCanvasEngine } from './engines/TraceCanvasEngine';
import { VoiceTurnEngine } from './engines/VoiceTurnEngine';

export interface ChildPlayViewProps {
  child: ChildProfile;
  dayIndex: number;
  isOfflinePreview: boolean;
  hasSiblings: boolean;
  onExitToRoad: () => void;
  onSwitchSibling: () => void;
  onRequestParentGate: () => void;
}

function createVolatileBootId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `boot-${crypto.randomUUID()}`;
  }
  return `boot-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
}

function deriveLockState(
  consumedSec: number,
  capMinutes: number,
  serverLockState?: LockState,
): LockState {
  const capSec = Math.max(1, capMinutes) * 60;
  if (serverLockState === 'LOCKED' || consumedSec >= capSec) {
    return 'LOCKED';
  }
  const softWrapWindowSec = capSec > 120 ? 120 : Math.max(15, Math.floor(capSec * 0.25));
  if (serverLockState === 'SOFT_WRAP' || capSec - consumedSec <= softWrapWindowSec) {
    return 'SOFT_WRAP';
  }
  return 'ACTIVE';
}

function playBundledAudioTrack(url: string, loop = false): HTMLAudioElement | null {
  if (soundSynth.isMuted || typeof Audio === 'undefined') {
    return null;
  }
  try {
    const audio = new Audio(url);
    audio.loop = loop;
    audio.volume = loop ? 0.35 : 0.65;
    void audio.play().catch(() => undefined);
    return audio;
  } catch {
    return null;
  }
}

export const ChildPlayView: React.FC<ChildPlayViewProps> = ({
  child,
  dayIndex,
  isOfflinePreview,
  hasSiblings,
  onExitToRoad,
  onSwitchSibling,
  onRequestParentGate,
}) => {
  const normalizedDay = useMemo(() => (((dayIndex || 1) - 1) % 180) + 1, [dayIndex]);
  const currentChildToday = useMemo(
    () => (((child.curriculum_day_index || 1) - 1) % 180) + 1,
    [child.curriculum_day_index],
  );

  // Pack & Scene State
  const [pack, setPack] = useState<DailyPack | null>(null);
  const [loadingPack, setLoadingPack] = useState(true);
  const [currentSceneIdx, setCurrentSceneIdx] = useState(0);
  const [completedSceneIds, setCompletedSceneIds] = useState<string[]>([]);
  const [packFinishedCalmly, setPackFinishedCalmly] = useState(false);

  // Mascot & Modal State
  const [mamaState, setMamaState] = useState<MamaMascotState>('idle');
  const [visemeLevel, setVisemeLevel] = useState(0);
  const [gentleCue, setGentleCue] = useState<string | null>(null);
  const [videoModalOpen, setVideoModalOpen] = useState(false);

  // Anti-Refresh Timer Controller State (1s local tick + 15s server heartbeat + keepalive flush)
  const bootIdRef = useRef<string>(createVolatileBootId());
  const bootPerfOriginRef = useRef<number>(
    typeof performance !== 'undefined' ? performance.now() : 0,
  );
  const lastKeepaliveFlushMsRef = useRef<number>(0);

  const [capMinutes, setCapMinutes] = useState<number>(child.cap_minutes || 15);
  const [consumedSec, setConsumedSec] = useState<number>(0);
  const [paused, setPaused] = useState<boolean>(false);
  const [serverLockState, setServerLockState] = useState<LockState>('ACTIVE');

  // Latest timer refs for event listeners (visibilitychange & pagehide)
  const pausedRef = useRef<boolean>(false);
  pausedRef.current = paused;
  const lockStateRef = useRef<LockState>('ACTIVE');

  // Audio refs for SOFT_WRAP & LOCKED wav cues
  const softWrapTriggeredRef = useRef<boolean>(false);
  const lockedChimeTriggeredRef = useRef<boolean>(false);
  const lullabyAudioElRef = useRef<HTMLAudioElement | null>(null);

  const effectiveLockState: LockState = useMemo(
    () => deriveLockState(consumedSec, capMinutes, serverLockState),
    [consumedSec, capMinutes, serverLockState],
  );
  lockStateRef.current = effectiveLockState;

  const applyServerLedger = useCallback((ledger: TimerLedger) => {
    setCapMinutes(ledger.cap_minutes);
    setConsumedSec((prev) => Math.max(prev, ledger.consumed_sec));
    setPaused(ledger.paused);
    setServerLockState(ledger.lock_state);
  }, []);

  const currentMonotonicMs = useCallback((): number => {
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    return Math.max(0, Math.round(now - bootPerfOriginRef.current));
  }, []);

  // Load Hydrated DailyPack (online API with instant offlineCatalog fallback)
  useEffect(() => {
    let cancelled = false;
    setLoadingPack(true);
    setCurrentSceneIdx(0);
    setCompletedSceneIds([]);
    setPackFinishedCalmly(false);
    setGentleCue(null);

    const loadPack = async () => {
      const online = typeof navigator !== 'undefined' ? navigator.onLine : false;
      if (!isOfflinePreview && online && normalizedDay === currentChildToday) {
        try {
          const remotePack = await apiClient.getHydratedTodayPack(child.child_id);
          if (!cancelled) {
            setPack(remotePack);
            setLoadingPack(false);
          }
          return;
        } catch {
          // Fall back gracefully to local 540-pack catalog
        }
      }

      const rawPack = await offlineCatalog.getPack(child.age_years, normalizedDay);
      const hydrated = offlineCatalog.hydratePackInMemory(rawPack, child);
      if (!cancelled) {
        setPack(hydrated);
        setLoadingPack(false);
      }
    };

    void loadPack();
    return () => {
      cancelled = true;
    };
  }, [child, normalizedDay, currentChildToday, isOfflinePreview]);

  // Initial authoritative TimerLedger fetch when online
  useEffect(() => {
    setCapMinutes(child.cap_minutes || 15);
    if (isOfflinePreview) return;

    let cancelled = false;
    void apiClient
      .getTimer(child.child_id)
      .then((ledger) => {
        if (!cancelled) {
          applyServerLedger(ledger);
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [child.child_id, child.cap_minutes, isOfflinePreview, applyServerLedger]);

  // 1-second local monotonic timer tick
  useEffect(() => {
    const tickId = window.setInterval(() => {
      if (pausedRef.current || lockStateRef.current === 'LOCKED') {
        return;
      }
      setConsumedSec((prev) => prev + 1);
    }, 1000);

    return () => window.clearInterval(tickId);
  }, []);

  // 15-second server heartbeat + keepalive flush on visibilitychange(hidden) & pagehide
  useEffect(() => {
    if (isOfflinePreview) return;

    const sendHeartbeat = (keepalive: boolean) => {
      if (keepalive) {
        const now = Date.now();
        if (now - lastKeepaliveFlushMsRef.current < 150) {
          return;
        }
        lastKeepaliveFlushMsRef.current = now;
      }

      void apiClient
        .sendTimerHeartbeat(
          {
            child_id: child.child_id,
            boot_id: bootIdRef.current,
            monotonic_ms: currentMonotonicMs(),
            paused: pausedRef.current,
          },
          keepalive,
        )
        .then((ledger) => {
          if (!keepalive) {
            applyServerLedger(ledger);
          }
        })
        .catch(() => undefined);
    };

    // Aligns with the 20s server lease while respecting 4/60s rate limit
    const heartbeatInterval = window.setInterval(() => {
      if (lockStateRef.current !== 'LOCKED') {
        sendHeartbeat(false);
      }
    }, 15000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        sendHeartbeat(true);
      }
    };

    const handlePageHide = () => {
      sendHeartbeat(true);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);

    return () => {
      window.clearInterval(heartbeatInterval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
    };
  }, [child.child_id, isOfflinePreview, currentMonotonicMs, applyServerLedger]);

  // Handle SOFT_WRAP & LOCKED transitions and audio cues
  useEffect(() => {
    if (effectiveLockState === 'SOFT_WRAP' && !softWrapTriggeredRef.current) {
      softWrapTriggeredRef.current = true;
      setMamaState('soft_wrap_wave');
      soundSynth.startSoftWrapLullaby();
      lullabyAudioElRef.current = playBundledAudioTrack(
        '/catalog/evergreen_v1/audio/soft_wrap_lullaby.wav',
        true,
      );
    }

    if ((effectiveLockState === 'LOCKED' || packFinishedCalmly) && !lockedChimeTriggeredRef.current) {
      lockedChimeTriggeredRef.current = true;
      soundSynth.stopLullaby();
      if (lullabyAudioElRef.current) {
        lullabyAudioElRef.current.pause();
        lullabyAudioElRef.current = null;
      }
      setVideoModalOpen(false);
      playBundledAudioTrack('/catalog/evergreen_v1/audio/completion_stamp_chime.wav', false);
      soundSynth.playCompletionStamp();
    }
  }, [effectiveLockState, packFinishedCalmly]);

  // Cleanup audio on unmount
  useEffect(() => {
    return () => {
      soundSynth.stopLullaby();
      if (lullabyAudioElRef.current) {
        lullabyAudioElRef.current.pause();
        lullabyAudioElRef.current = null;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const scenes: PackScene[] = useMemo(() => {
    if (!pack || !pack.scenes.length) return [];
    const enabled = new Set(child.enabled_modules ?? []);
    if (enabled.size === 0) return pack.scenes;
    const filtered = pack.scenes.filter((s) => enabled.has(s.module));
    return filtered.length > 0 ? filtered : pack.scenes;
  }, [pack, child.enabled_modules]);

  const currentScene: PackScene | null = scenes[currentSceneIdx] ?? scenes[0] ?? null;
  const primaryLang: LanguageTag = child.preferred_languages?.[0] ?? 'en-IN';
  const langMeta = LANGUAGE_META[primaryLang] ?? LANGUAGE_META['en-IN'];
  const theme = getThemeForDay(normalizedDay);

  const speakCurrentScenePrompt = useCallback(
    (sceneToSpeak: PackScene | null) => {
      if (!sceneToSpeak) return;
      if (effectiveLockState === 'SOFT_WRAP') {
        setMamaState('soft_wrap_wave');
      } else {
        setMamaState('speaking');
      }

      if (soundSynth.isMuted || typeof window === 'undefined' || !('speechSynthesis' in window)) {
        window.setTimeout(() => {
          setMamaState((prev) => (prev === 'speaking' ? 'idle' : prev));
        }, 1200);
        return;
      }

      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(sceneToSpeak.mama_prompt);
        utter.rate = 0.85;
        utter.pitch = 1.04;
        utter.lang = langMeta.bcp47;
        utter.onend = () => {
          setVisemeLevel(0);
          setMamaState(effectiveLockState === 'SOFT_WRAP' ? 'soft_wrap_wave' : 'idle');
        };
        utter.onerror = () => {
          setVisemeLevel(0);
          setMamaState(effectiveLockState === 'SOFT_WRAP' ? 'soft_wrap_wave' : 'idle');
        };
        window.speechSynthesis.speak(utter);
      } catch {
        setMamaState(effectiveLockState === 'SOFT_WRAP' ? 'soft_wrap_wave' : 'idle');
      }
    },
    [effectiveLockState, langMeta.bcp47],
  );

  // Reset scene cue when navigating scenes
  useEffect(() => {
    setGentleCue(null);
    setVideoModalOpen(false);
    if (effectiveLockState === 'SOFT_WRAP') {
      setMamaState('soft_wrap_wave');
    } else {
      setMamaState('idle');
    }
  }, [currentScene?.scene_id, effectiveLockState]);

  const handleSceneCompleted = useCallback(() => {
    if (!currentScene) return;
    setGentleCue(null);
    setCompletedSceneIds((prev) =>
      prev.includes(currentScene.scene_id) ? prev : [...prev, currentScene.scene_id],
    );

    // During SOFT_WRAP, wrap warmly right after the current wrap_safe scene!
    if (effectiveLockState === 'SOFT_WRAP' && currentScene.wrap_safe !== false) {
      setMamaState('soft_wrap_wave');
      setPackFinishedCalmly(true);
      return;
    }

    if (currentSceneIdx < scenes.length - 1) {
      setMamaState('encouraging');
      window.setTimeout(() => {
        setCurrentSceneIdx((idx) => Math.min(scenes.length - 1, idx + 1));
      }, 450);
    } else {
      setPackFinishedCalmly(true);
    }
  }, [currentScene, currentSceneIdx, effectiveLockState, scenes.length]);

  const remainingSec = Math.max(0, capMinutes * 60 - consumedSec);
  const remainingMinDisplay = Math.max(1, Math.ceil(remainingSec / 60));

  // LOCKED or Calm Completion Stamp Screen (no replay loop prompts)
  if (effectiveLockState === 'LOCKED' || packFinishedCalmly) {
    return (
      <div
        data-testid="completion-stamp-screen"
        data-lock-state={effectiveLockState}
        className="min-h-screen w-full flex flex-col justify-between p-4 sm:p-6 select-none"
        style={{
          background: 'linear-gradient(180deg, #EDE7F6 0%, #FCFDF9 52%, #E8F5E9 100%)',
        }}
      >
        <header className="w-full max-w-4xl mx-auto flex items-center justify-between">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/90 border border-indigo-200 px-3.5 py-1.5 text-xs font-extrabold text-indigo-950">
            <Moon className="w-4 h-4 text-indigo-600" />
            <span>
              {effectiveLockState === 'LOCKED'
                ? 'Daily Playtime Complete'
                : 'Warm Pack Wrap-Up'}
            </span>
          </div>

          <ParentHoldLockPill onUnlockRequest={onRequestParentGate} compact />
        </header>

        <main className="w-full max-w-lg mx-auto my-auto bg-white rounded-3xl border-4 border-amber-200 shadow-xl p-7 sm:p-9 text-center">
          {/* Calm Golden Lotus / Star Stamp */}
          <motion.div
            initial={{ scale: 0.5, rotate: -10, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 18 }}
            className="w-28 h-28 mx-auto rounded-full bg-gradient-to-b from-[#FFF8E1] to-[#FFE082] border-4 border-amber-400 shadow-md flex items-center justify-center mb-5"
          >
            <img
              src="/catalog/evergreen_v1/sprites/star.svg"
              alt="Golden Completion Stamp"
              className="w-20 h-20 object-contain"
            />
          </motion.div>

          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3.5 py-1 text-xs font-extrabold text-emerald-800 mb-3">
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            Completion Stamp Earned
          </span>

          <h1
            data-testid="completion-stamp-heading"
            className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight"
          >
            Shabash, {child.display_name}! See you tomorrow!
          </h1>

          <p className="mt-2 text-sm sm:text-base font-bold text-emerald-800">
            {langMeta.shabashLine}
          </p>

          <p className="mt-3 text-xs sm:text-sm text-slate-600 font-medium">
            Now is a lovely time to stretch, drink clean water, or look at a picture book offline.
          </p>

          {/* Calm rest-first footer: only sibling switcher if applicable */}
          {hasSiblings && (
            <div className="mt-6 pt-5 border-t border-slate-100 flex justify-center">
              <button
                type="button"
                data-testid="completion-switch-sibling"
                onClick={() => {
                  soundSynth.playTap();
                  onSwitchSibling();
                }}
                className="inline-flex items-center gap-2 rounded-full bg-slate-100 hover:bg-emerald-50 border-2 border-slate-200 px-5 py-2.5 text-xs sm:text-sm font-extrabold text-slate-700 transition cursor-pointer"
              >
                <Users className="w-4 h-4 text-emerald-700" />
                <span>Switch Sibling Card</span>
              </button>
            </div>
          )}
        </main>

        <footer className="w-full max-w-4xl mx-auto text-center text-xs text-slate-500 font-medium">
          Healthy Screen Cap • Zero Autoplay • Restful Wind-Down
        </footer>
      </div>
    );
  }

  if (loadingPack || !pack || !currentScene) {
    return (
      <div
        className="min-h-screen w-full flex flex-col items-center justify-center p-6 text-center"
        style={{
          background: 'linear-gradient(180deg, #E8F5E9 0%, #FCFDF9 52%, #E3F2FD 100%)',
        }}
      >
        <img
          src={resolveAvatarSprite(child.avatar_id)}
          alt=""
          className="w-20 h-20 object-contain animate-bounce mb-3"
        />
        <p className="text-lg font-extrabold text-slate-800">
          Opening {child.display_name}&apos;s Day {normalizedDay} Pack...
        </p>
      </div>
    );
  }

  const moduleMeta = MODULE_META_BY_ID[currentScene.module];
  const secondaryPrompt =
    primaryLang !== 'en-IN' ? currentScene.localized_prompts?.['en-IN'] : undefined;

  return (
    <div
      data-testid="child-play-view"
      data-lock-state={effectiveLockState}
      className="min-h-screen w-full flex flex-col justify-between select-none"
      style={{
        background:
          effectiveLockState === 'SOFT_WRAP'
            ? 'linear-gradient(180deg, #EDE7F6 0%, #FFFDF9 52%, #FFF3E0 100%)'
            : 'linear-gradient(180deg, #E8F5E9 0%, #FCFDF9 52%, #E3F2FD 100%)',
      }}
    >
      {/* Top Bar: Road Back Button + Calm Progress Dots + Timer Badge + 2s Parent Lock */}
      <header className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-3.5 pb-2 flex items-center justify-between gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => {
            soundSynth.stopLullaby();
            soundSynth.playTap();
            onExitToRoad();
          }}
          className="inline-flex items-center gap-1.5 rounded-full bg-white/95 border-2 border-slate-200 px-3.5 py-1.5 text-xs sm:text-sm font-extrabold text-slate-700 shadow-2xs hover:border-emerald-300 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Map</span>
        </button>

        {/* Calm Progress Dots */}
        <div
          aria-label="Pack scene progress"
          data-testid="calm-progress-dots"
          className="flex items-center gap-2 bg-white/90 border border-slate-200/90 rounded-full px-3.5 py-2 shadow-2xs"
        >
          {scenes.map((sc, idx) => {
            const isDone = completedSceneIds.includes(sc.scene_id);
            const isCurrent = idx === currentSceneIdx;
            return (
              <span
                key={sc.scene_id}
                className={`h-3 rounded-full transition-all duration-300 ${
                  isCurrent
                    ? 'w-7 bg-[#FFA726]'
                    : isDone
                      ? 'w-3 bg-[#66BB6A]'
                      : 'w-3 bg-slate-200'
                }`}
              />
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <span
            data-testid="timer-status-pill"
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-extrabold border ${
              effectiveLockState === 'SOFT_WRAP'
                ? 'bg-indigo-100 text-indigo-950 border-indigo-300'
                : 'bg-white/95 text-emerald-900 border-emerald-200'
            }`}
          >
            {effectiveLockState === 'SOFT_WRAP' ? (
              <>
                <Moon className="w-3.5 h-3.5 text-indigo-700" />
                <span>Wind-Down • {remainingMinDisplay}m</span>
              </>
            ) : (
              <>
                <Clock className="w-3.5 h-3.5 text-emerald-700" />
                <span>{remainingMinDisplay}m left</span>
              </>
            )}
          </span>

          <ParentHoldLockPill onUnlockRequest={onRequestParentGate} compact />
        </div>
      </header>

      {/* Soft-Wrap Gentle Wind-Down Banner */}
      {effectiveLockState === 'SOFT_WRAP' && (
        <div
          data-testid="soft-wrap-banner"
          className="w-full max-w-4xl mx-auto px-4 sm:px-6 mt-1"
        >
          <div className="rounded-2xl bg-indigo-50/95 border border-indigo-200 px-4 py-2 text-center text-xs sm:text-sm font-bold text-indigo-950">
            🌙 Cozy wind-down lullaby! Let&apos;s finish this calm activity, then rest our eyes.
          </div>
        </div>
      )}

      {/* Main Play Stage: Module Pill + MamaMascot + Action-Triggered Video Button + Active Engine */}
      <main className="w-full max-w-4xl mx-auto px-4 sm:px-6 py-3 flex-1 flex flex-col gap-3.5 justify-center">
        {/* Scene Module & Action-Triggered Micro-Video Bar */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/95 border border-slate-200 px-3.5 py-1 text-xs font-extrabold text-slate-800 shadow-2xs">
            <span>{moduleMeta?.emoji ?? '🌟'}</span>
            <span>{moduleMeta?.shortTitle ?? currentScene.module}</span>
            <span className="text-slate-400">•</span>
            <span className="text-emerald-800">{theme.title}</span>
          </div>

          {currentScene.video_cue && (
            <button
              type="button"
              data-testid="open-micro-video-btn"
              onClick={() => {
                soundSynth.playTap();
                setVideoModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 hover:bg-amber-200 border border-amber-300 px-3.5 py-1.5 text-xs font-extrabold text-amber-950 shadow-2xs transition cursor-pointer"
            >
              <Film className="w-3.5 h-3.5 text-amber-700" />
              <span>
                Tap to Watch Story ({Math.max(3, Math.min(15, currentScene.video_cue.duration_sec))}s)
              </span>
            </button>
          )}
        </div>

        {/* Expressive Animated Mama Mascot */}
        <MamaMascot
          state={effectiveLockState === 'SOFT_WRAP' ? 'soft_wrap_wave' : mamaState}
          promptText={currentScene.mama_prompt}
          secondaryPromptText={secondaryPrompt}
          gentleCueText={gentleCue}
          visemeLevel={visemeLevel}
          languageTag={primaryLang}
          onTapSpeak={() => speakCurrentScenePrompt(currentScene)}
        />

        {/* Tactile Activity Engine Switcher */}
        <div className="w-full py-1">
          {currentScene.interaction === 'tap' && (
            <TapEngine
              scene={currentScene}
              themeId={pack.theme_id ?? theme.themeId}
              onGentleRetry={(cue) => setGentleCue(cue)}
              onComplete={handleSceneCompleted}
            />
          )}

          {currentScene.interaction === 'drag_drop' && (
            <DragDropEngine
              scene={currentScene}
              themeId={pack.theme_id ?? theme.themeId}
              onGentleRetry={(cue) => setGentleCue(cue)}
              onComplete={handleSceneCompleted}
            />
          )}

          {currentScene.interaction === 'sort' && (
            <SortEngine
              scene={currentScene}
              themeId={pack.theme_id ?? theme.themeId}
              onGentleRetry={(cue) => setGentleCue(cue)}
              onComplete={handleSceneCompleted}
            />
          )}

          {currentScene.interaction === 'trace' && (
            <TraceCanvasEngine
              scene={currentScene}
              onGentleRetry={(cue) => setGentleCue(cue)}
              onComplete={handleSceneCompleted}
            />
          )}

          {currentScene.interaction === 'voice_turn' && (
            <VoiceTurnEngine
              child={child}
              scene={currentScene}
              themeId={pack.theme_id ?? theme.themeId}
              isOfflinePreview={isOfflinePreview}
              onMamaStateChange={(st) => {
                if (effectiveLockState !== 'SOFT_WRAP') {
                  setMamaState(st);
                }
              }}
              onVisemeLevel={setVisemeLevel}
              onGentleRetry={(cue) => setGentleCue(cue)}
              onComplete={handleSceneCompleted}
            />
          )}
        </div>
      </main>

      {/* AlphabetApp Radial Prev / Repeat-Prompt / Next Navigation Footer */}
      <footer className="w-full max-w-3xl mx-auto px-6 pt-2 pb-5">
        <div className="flex items-center justify-between">
          {/* Previous Button (AlphabetApp #4ECDC4 -> #44A08D radial) */}
          <button
            type="button"
            disabled={currentSceneIdx === 0}
            data-testid="scene-prev-button"
            aria-label="Previous activity"
            onClick={() => {
              if (currentSceneIdx > 0) {
                navigator.vibrate?.(15);
                soundSynth.playTap();
                setCurrentSceneIdx((idx) => Math.max(0, idx - 1));
              }
            }}
            className="w-16 h-16 rounded-full flex items-center justify-center text-white shadow-md active:scale-95 transition disabled:opacity-40 disabled:cursor-default cursor-pointer"
            style={{
              background:
                currentSceneIdx > 0
                  ? 'radial-gradient(circle, #4ECDC4 0%, #44A08D 100%)'
                  : 'radial-gradient(circle, #CBD5E1 0%, #94A3B8 100%)',
            }}
          >
            <ArrowLeft className="w-7 h-7 stroke-[2.6]" />
          </button>

          {/* Center Repeat-Prompt Radial Button (AlphabetApp #FF6B6B -> #FF8E53) */}
          <div className="flex flex-col items-center">
            <button
              type="button"
              data-testid="scene-repeat-prompt-button"
              aria-label="Repeat Mama prompt"
              onClick={() => {
                navigator.vibrate?.(15);
                soundSynth.playTap();
                speakCurrentScenePrompt(currentScene);
              }}
              className="w-18 h-18 rounded-full flex items-center justify-center text-white shadow-lg active:scale-95 transition cursor-pointer"
              style={{
                background: 'radial-gradient(circle, #FF6B6B 0%, #FF8E53 100%)',
              }}
            >
              <RotateCw className="w-8 h-8 stroke-[2.6]" />
            </button>
            <span className="mt-1.5 text-xs font-extrabold text-slate-700">
              {currentSceneIdx + 1} / {scenes.length}
            </span>
          </div>

          {/* Next Button (AlphabetApp #45B7D1 -> #2980B9 radial) */}
          <button
            type="button"
            data-testid="scene-next-button"
            aria-label={
              currentSceneIdx < scenes.length - 1 ? 'Next activity' : 'Finish today pack'
            }
            onClick={() => {
              navigator.vibrate?.(15);
              soundSynth.playTap();
              if (currentSceneIdx < scenes.length - 1) {
                if (effectiveLockState === 'SOFT_WRAP' && currentScene.wrap_safe !== false) {
                  setPackFinishedCalmly(true);
                } else {
                  setCurrentSceneIdx((idx) => idx + 1);
                }
              } else {
                setPackFinishedCalmly(true);
              }
            }}
            className="w-16 h-16 rounded-full flex items-center justify-center text-white shadow-md active:scale-95 transition cursor-pointer"
            style={{
              background: 'radial-gradient(circle, #45B7D1 0%, #2980B9 100%)',
            }}
          >
            <ArrowRight className="w-7 h-7 stroke-[2.6]" />
          </button>
        </div>
      </footer>

      {/* Action-Triggered Bounded Micro-Video Modal (autoplay=false) */}
      <MicroVideoModal
        open={videoModalOpen}
        scene={currentScene}
        themeId={pack.theme_id ?? theme.themeId}
        onClose={() => setVideoModalOpen(false)}
      />
    </div>
  );
};
