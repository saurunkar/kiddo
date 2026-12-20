import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Clock,
  Film,
  Moon,
  Play,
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
import { voicePlayer } from '../lib/voicePlayer';
import {
  buildMamaGiggleLine,
  buildPlayfulCelebration,
  buildPlayfulMistakeHint,
  formatNumeralsForLang,
  getThemeForDay,
  LANGUAGE_META,
  MODULE_META_BY_ID,
  resolveAvatarSprite,
  type ChildMistakeReaction,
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

const CELEBRATION_BREATHER_AFTER_AUDIO_MS = 1800;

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
  const primaryLang: LanguageTag = child.preferred_languages?.[0] ?? 'en-IN';
  const langMeta = LANGUAGE_META[primaryLang] ?? LANGUAGE_META['en-IN'];
  const isAge4 = child.age_years === 4;

  const [pack, setPack] = useState<DailyPack | null>(null);
  const [loadingPack, setLoadingPack] = useState(true);
  const [currentSceneIdx, setCurrentSceneIdx] = useState(0);
  const [completedSceneIds, setCompletedSceneIds] = useState<string[]>([]);
  const [isCelebratingScene, setIsCelebratingScene] = useState(false);
  const [packFinishedCalmly, setPackFinishedCalmly] = useState(false);

  const [mamaState, setMamaState] = useState<MamaMascotState>('idle');
  const [activeLineText, setActiveLineText] = useState<string | null>(null);
  const [visemeLevel, setVisemeLevel] = useState(0);
  const [videoModalOpen, setVideoModalOpen] = useState(false);

  // Celebration lifecycle refs (prevents cut-offs and prevents double-advance)
  const celebrationRunIdRef = useRef<number>(0);
  const celebrationAutoTimerRef = useRef<number | null>(null);

  // Anti-Refresh Timer Controller State
  const bootIdRef = useRef<string>(createVolatileBootId());
  const bootPerfOriginRef = useRef<number>(
    typeof performance !== 'undefined' ? performance.now() : 0,
  );
  const lastKeepaliveFlushMsRef = useRef<number>(0);

  const [capMinutes, setCapMinutes] = useState<number>(child.cap_minutes || 15);
  const [consumedSec, setConsumedSec] = useState<number>(0);
  const [paused, setPaused] = useState<boolean>(false);
  const [serverLockState, setServerLockState] = useState<LockState>('ACTIVE');

  const pausedRef = useRef<boolean>(false);
  pausedRef.current = paused;
  const lockStateRef = useRef<LockState>('ACTIVE');

  const softWrapTriggeredRef = useRef<boolean>(false);
  const lockedChimeTriggeredRef = useRef<boolean>(false);
  const lullabyAudioElRef = useRef<HTMLAudioElement | null>(null);

  const effectiveLockState: LockState = useMemo(
    () => deriveLockState(consumedSec, capMinutes, serverLockState),
    [consumedSec, capMinutes, serverLockState],
  );
  lockStateRef.current = effectiveLockState;

  const clearCelebrationSchedule = useCallback(() => {
    celebrationRunIdRef.current += 1;
    if (celebrationAutoTimerRef.current !== null) {
      window.clearTimeout(celebrationAutoTimerRef.current);
      celebrationAutoTimerRef.current = null;
    }
  }, []);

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

  // Load Hydrated DailyPack
  useEffect(() => {
    let cancelled = false;
    clearCelebrationSchedule();
    setLoadingPack(true);
    setCurrentSceneIdx(0);
    setCompletedSceneIds([]);
    setIsCelebratingScene(false);
    setPackFinishedCalmly(false);
    setActiveLineText(null);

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
  }, [child, normalizedDay, currentChildToday, isOfflinePreview, clearCelebrationSchedule]);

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
      clearCelebrationSchedule();
      voicePlayer.stop();
      soundSynth.stopLullaby();
      if (lullabyAudioElRef.current) {
        lullabyAudioElRef.current.pause();
        lullabyAudioElRef.current = null;
      }
      setVideoModalOpen(false);
      playBundledAudioTrack('/catalog/evergreen_v1/audio/completion_stamp_chime.wav', false);
      soundSynth.playCompletionStamp();
      void voicePlayer.speak({
        text: `${langMeta.praiseWord}, ${child.display_name}! ${langMeta.seeYouTomorrow}`,
        languageTag: primaryLang,
        priority: 'celebration',
        interrupt: true,
      });
    }
  }, [
    effectiveLockState,
    packFinishedCalmly,
    langMeta.praiseWord,
    langMeta.seeYouTomorrow,
    child.display_name,
    primaryLang,
    clearCelebrationSchedule,
  ]);

  // Cleanup audio & timers on unmount
  useEffect(() => {
    return () => {
      clearCelebrationSchedule();
      voicePlayer.stop();
      soundSynth.stopLullaby();
      if (lullabyAudioElRef.current) {
        lullabyAudioElRef.current.pause();
        lullabyAudioElRef.current = null;
      }
    };
  }, [clearCelebrationSchedule]);

  const scenes: PackScene[] = useMemo(() => {
    if (!pack || !pack.scenes.length) return [];
    const enabled = new Set(child.enabled_modules ?? []);
    if (enabled.size === 0) return pack.scenes;
    const filtered = pack.scenes.filter((s) => enabled.has(s.module));
    return filtered.length > 0 ? filtered : pack.scenes;
  }, [pack, child.enabled_modules]);

  const currentScene: PackScene | null = scenes[currentSceneIdx] ?? scenes[0] ?? null;
  const theme = getThemeForDay(normalizedDay);

  const scenePromptText = useMemo(() => {
    if (!currentScene) return '';
    return currentScene.localized_prompts?.[primaryLang] ?? currentScene.mama_prompt;
  }, [currentScene, primaryLang]);

  // Warm LRU TTS cache ahead of time so prompts & celebrations play in ~0ms!
  useEffect(() => {
    if (!scenes.length || effectiveLockState === 'LOCKED') return;
    const nextScene = scenes[currentSceneIdx + 1];
    const nextPrompt = nextScene
      ? nextScene.localized_prompts?.[primaryLang] ?? nextScene.mama_prompt
      : '';
    const cheerLine = buildPlayfulCelebration(primaryLang, child.display_name, currentSceneIdx);
    const giggleLine = buildMamaGiggleLine(primaryLang);

    voicePlayer.prefetch(
      [scenePromptText, nextPrompt, cheerLine, giggleLine].filter(Boolean),
      primaryLang,
    );
  }, [
    scenes,
    currentSceneIdx,
    scenePromptText,
    primaryLang,
    child.display_name,
    effectiveLockState,
  ]);

  const speakCurrentScenePrompt = useCallback(
    (promptToSpeak: string) => {
      if (!promptToSpeak) return;
      setActiveLineText(promptToSpeak);
      void voicePlayer.speak({
        text: promptToSpeak,
        languageTag: primaryLang,
        priority: 'prompt',
        interrupt: true,
        onStateChange: (st) => {
          if (lockStateRef.current === 'SOFT_WRAP') {
            setMamaState('soft_wrap_wave');
          } else {
            setMamaState(st);
          }
        },
        onVisemeLevel: (lvl) => setVisemeLevel(lvl),
      });
    },
    [primaryLang],
  );

  // Auto-speak scene prompt via voicePlayer when entering a new scene
  useEffect(() => {
    clearCelebrationSchedule();
    setIsCelebratingScene(false);
    setVideoModalOpen(false);
    setActiveLineText(scenePromptText);

    if (!currentScene || effectiveLockState === 'LOCKED' || packFinishedCalmly) {
      return;
    }
    if (effectiveLockState === 'SOFT_WRAP') {
      setMamaState('soft_wrap_wave');
    } else {
      setMamaState('idle');
    }
    speakCurrentScenePrompt(scenePromptText);

    return () => {
      voicePlayer.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentScene?.scene_id, primaryLang, packFinishedCalmly]);

  // Context-aware playful mistake hints (NEVER repeats scene prompt or formal greeting!)
  const handleChildReaction = useCallback(
    (reaction: ChildMistakeReaction) => {
      if (isCelebratingScene || effectiveLockState === 'LOCKED') return;
      const hintLine = buildPlayfulMistakeHint({
        ...reaction,
        languageTag: primaryLang,
      });
      setActiveLineText(hintLine);
      void voicePlayer.speak({
        text: hintLine,
        languageTag: primaryLang,
        priority: 'reaction',
        interrupt: true,
        onStateChange: (st) => {
          if (lockStateRef.current === 'SOFT_WRAP') {
            setMamaState('soft_wrap_wave');
          } else {
            setMamaState(st);
          }
        },
        onVisemeLevel: (lvl) => setVisemeLevel(lvl),
      });
    },
    [effectiveLockState, isCelebratingScene, primaryLang],
  );

  const handlePokeMama = useCallback(() => {
    if (isCelebratingScene || effectiveLockState === 'LOCKED') return;
    const giggleLine = buildMamaGiggleLine(primaryLang);
    setActiveLineText(giggleLine);
    void voicePlayer.speak({
      text: giggleLine,
      languageTag: primaryLang,
      priority: 'reaction',
      interrupt: true,
      onStateChange: (st) => {
        if (lockStateRef.current === 'SOFT_WRAP') {
          setMamaState('soft_wrap_wave');
        } else {
          setMamaState(st);
        }
      },
      onVisemeLevel: (lvl) => setVisemeLevel(lvl),
    });
  }, [effectiveLockState, isCelebratingScene, primaryLang]);

  const advanceAfterSceneCelebration = useCallback(() => {
    clearCelebrationSchedule();
    voicePlayer.stop();
    setIsCelebratingScene(false);

    if (!currentScene) return;
    if (effectiveLockState === 'SOFT_WRAP' && currentScene.wrap_safe !== false) {
      setMamaState('soft_wrap_wave');
      setPackFinishedCalmly(true);
      return;
    }

    if (currentSceneIdx < scenes.length - 1) {
      setCurrentSceneIdx((idx) => Math.min(scenes.length - 1, idx + 1));
    } else {
      setPackFinishedCalmly(true);
    }
  }, [clearCelebrationSchedule, currentScene, currentSceneIdx, effectiveLockState, scenes.length]);

  /**
   * Unhurried Audio-Synced Interactive Celebration Stage:
   * Keeps the completed activity board visible, renders glowing High-Five `🙌 ▶` button,
   * awaits 100% completion of `voicePlayer.speak(celebrationLine)`, and only THEN
   * gives a calm 1.8s breather before advancing (or advances immediately on High-Five tap!).
   */
  const handleSceneCompleted = useCallback(() => {
    if (!currentScene || isCelebratingScene) return;

    setCompletedSceneIds((prev) =>
      prev.includes(currentScene.scene_id) ? prev : [...prev, currentScene.scene_id],
    );
    setIsCelebratingScene(true);
    setMamaState(effectiveLockState === 'SOFT_WRAP' ? 'soft_wrap_wave' : 'encouraging');
    soundSynth.playMagicSparkle();

    const cheerLine = buildPlayfulCelebration(primaryLang, child.display_name, currentSceneIdx);
    setActiveLineText(cheerLine);

    celebrationRunIdRef.current += 1;
    const runId = celebrationRunIdRef.current;

    void (async () => {
      await voicePlayer.speak({
        text: cheerLine,
        languageTag: primaryLang,
        priority: 'celebration',
        interrupt: true,
        onStateChange: (st) => {
          if (lockStateRef.current === 'SOFT_WRAP') {
            setMamaState('soft_wrap_wave');
          } else {
            setMamaState(st === 'speaking' ? 'speaking' : 'encouraging');
          }
        },
        onVisemeLevel: (lvl) => setVisemeLevel(lvl),
      });

      if (celebrationRunIdRef.current !== runId) {
        return;
      }

      celebrationAutoTimerRef.current = window.setTimeout(() => {
        if (celebrationRunIdRef.current === runId) {
          advanceAfterSceneCelebration();
        }
      }, CELEBRATION_BREATHER_AFTER_AUDIO_MS);
    })();
  }, [
    advanceAfterSceneCelebration,
    child.display_name,
    currentScene,
    currentSceneIdx,
    effectiveLockState,
    isCelebratingScene,
    primaryLang,
  ]);

  const remainingSec = Math.max(0, capMinutes * 60 - consumedSec);
  const remainingMinDisplay = Math.max(1, Math.ceil(remainingSec / 60));

  // LOCKED or Calm Completion Stamp Screen
  if (effectiveLockState === 'LOCKED' || packFinishedCalmly) {
    const completionHeading = `${langMeta.praiseWord}, ${child.display_name}! ${langMeta.seeYouTomorrow}`;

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
          <span className="w-11 h-11 rounded-full bg-white/90 border-2 border-indigo-200 flex items-center justify-center">
            <Moon className="w-5 h-5 text-indigo-600" />
          </span>

          <ParentHoldLockPill
            onUnlockRequest={onRequestParentGate}
            languageTag={primaryLang}
            iconOnly
          />
        </header>

        <main className="w-full max-w-md mx-auto my-auto bg-white rounded-3xl border-4 border-amber-200 shadow-xl p-7 sm:p-9 text-center flex flex-col items-center">
          <motion.div
            initial={{ scale: 0.5, rotate: -10, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={{ type: 'spring', stiffness: 260, damping: 18 }}
            className="w-28 h-28 rounded-full bg-gradient-to-b from-[#FFF8E1] to-[#FFE082] border-4 border-amber-400 shadow-md flex items-center justify-center mb-5"
          >
            <img
              src="/catalog/evergreen_v1/sprites/star.svg"
              alt=""
              className="w-20 h-20 object-contain"
            />
          </motion.div>

          <h1
            data-testid="completion-stamp-heading"
            className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight"
          >
            {completionHeading}
          </h1>

          {hasSiblings && (
            <div className="mt-6 pt-5 border-t border-slate-100 w-full flex justify-center">
              <button
                type="button"
                aria-label="Switch Sibling"
                data-testid="completion-switch-sibling"
                onClick={() => {
                  voicePlayer.stop();
                  soundSynth.playTap();
                  onSwitchSibling();
                }}
                className="w-14 h-14 rounded-full bg-slate-100 hover:bg-emerald-50 border-2 border-slate-200 flex items-center justify-center text-emerald-700 transition cursor-pointer"
              >
                <Users className="w-6 h-6" />
              </button>
            </div>
          )}
        </main>

        <div className="h-4" aria-hidden="true" />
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
          className="w-24 h-24 object-contain animate-bounce"
        />
      </div>
    );
  }

  const moduleMeta = MODULE_META_BY_ID[currentScene.module];
  const moduleWord = moduleMeta ? moduleMeta.labels[primaryLang] : '';

  return (
    <div
      data-testid="child-play-view"
      data-lock-state={effectiveLockState}
      data-celebrating={isCelebratingScene ? 'true' : 'false'}
      className="min-h-screen w-full flex flex-col justify-between select-none"
      style={{
        background:
          effectiveLockState === 'SOFT_WRAP'
            ? 'linear-gradient(180deg, #EDE7F6 0%, #FFFDF9 52%, #FFF3E0 100%)'
            : 'linear-gradient(180deg, #E8F5E9 0%, #FCFDF9 52%, #E3F2FD 100%)',
      }}
    >
      {/* Clean Icon-First Top Bar */}
      <header className="w-full max-w-5xl mx-auto px-4 sm:px-6 pt-3.5 pb-2 flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label="Road"
          onClick={() => {
            clearCelebrationSchedule();
            voicePlayer.stop();
            soundSynth.stopLullaby();
            soundSynth.playTap();
            onExitToRoad();
          }}
          className="w-11 h-11 rounded-full bg-white/95 border-2 border-slate-200 flex items-center justify-center text-slate-700 shadow-2xs hover:border-emerald-300 cursor-pointer"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>

        {/* Calm Progress Dots */}
        <div
          aria-label="Progress"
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
              <Moon className="w-4 h-4 text-indigo-700" />
            ) : (
              <Clock className="w-4 h-4 text-emerald-700" />
            )}
            <span>{formatNumeralsForLang(remainingMinDisplay, primaryLang)}</span>
          </span>

          <ParentHoldLockPill
            onUnlockRequest={onRequestParentGate}
            languageTag={primaryLang}
            iconOnly
          />
        </div>
      </header>

      {/* Soft-Wrap Calm Visual Moon Cue */}
      {effectiveLockState === 'SOFT_WRAP' && (
        <div
          data-testid="soft-wrap-banner"
          className="w-full max-w-xs mx-auto px-4 mt-1 flex justify-center"
        >
          <div className="inline-flex items-center gap-2 rounded-full bg-indigo-50/95 border border-indigo-200 px-4 py-1 text-base">
            <span>🌙</span>
            <span>🎵</span>
            <span>✨</span>
          </div>
        </div>
      )}

      {/* Main Play Stage */}
      <main className="relative w-full max-w-4xl mx-auto px-4 sm:px-6 py-3 flex-1 flex flex-col gap-3.5 justify-center">
        {/* Compact Picture Badge + Action-Triggered Micro-Video Icon Pill */}
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 rounded-full bg-white/95 border border-slate-200 px-3 py-1 text-sm font-extrabold text-slate-800 shadow-2xs">
            <span className="text-lg" aria-hidden="true">
              {moduleMeta?.emoji ?? '🌟'}
            </span>
            <span className="text-lg" aria-hidden="true">
              {theme.medallionEmoji}
            </span>
            {!isAge4 && moduleWord && <span>{moduleWord}</span>}
          </div>

          {currentScene.video_cue && (
            <button
              type="button"
              aria-label="Story Video"
              data-testid="open-micro-video-btn"
              onClick={() => {
                soundSynth.playTap();
                setVideoModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 hover:bg-amber-200 border-2 border-amber-300 px-3.5 py-1.5 text-xs font-extrabold text-amber-950 shadow-2xs transition cursor-pointer"
            >
              <Film className="w-4 h-4 text-amber-700" />
              <span aria-hidden="true">▶</span>
            </button>
          )}
        </div>

        {/* Regional Female Mama Mascot */}
        <MamaMascot
          state={effectiveLockState === 'SOFT_WRAP' ? 'soft_wrap_wave' : mamaState}
          promptText={scenePromptText}
          activeLineText={activeLineText}
          visemeLevel={visemeLevel}
          languageTag={primaryLang}
          ageYears={child.age_years}
          onTapSpeak={() => speakCurrentScenePrompt(scenePromptText)}
          onPokeMama={handlePokeMama}
        />

        {/* Tactile Activity Engine Switcher (Stays visible during High-Five Celebration!) */}
        <div className="relative w-full py-1">
          {currentScene.interaction === 'tap' && (
            <TapEngine
              scene={currentScene}
              themeId={pack.theme_id ?? theme.themeId}
              ageYears={child.age_years}
              languageTag={primaryLang}
              disabled={isCelebratingScene}
              onChildReaction={handleChildReaction}
              onComplete={handleSceneCompleted}
            />
          )}

          {currentScene.interaction === 'drag_drop' && (
            <DragDropEngine
              scene={currentScene}
              themeId={pack.theme_id ?? theme.themeId}
              ageYears={child.age_years}
              languageTag={primaryLang}
              disabled={isCelebratingScene}
              onChildReaction={handleChildReaction}
              onComplete={handleSceneCompleted}
            />
          )}

          {currentScene.interaction === 'sort' && (
            <SortEngine
              scene={currentScene}
              themeId={pack.theme_id ?? theme.themeId}
              ageYears={child.age_years}
              languageTag={primaryLang}
              disabled={isCelebratingScene}
              onChildReaction={handleChildReaction}
              onComplete={handleSceneCompleted}
            />
          )}

          {currentScene.interaction === 'trace' && (
            <TraceCanvasEngine
              scene={currentScene}
              ageYears={child.age_years}
              languageTag={primaryLang}
              disabled={isCelebratingScene}
              onChildReaction={handleChildReaction}
              onComplete={handleSceneCompleted}
            />
          )}

          {currentScene.interaction === 'voice_turn' && (
            <VoiceTurnEngine
              child={child}
              scene={currentScene}
              themeId={pack.theme_id ?? theme.themeId}
              ageYears={child.age_years}
              languageTag={primaryLang}
              isOfflinePreview={isOfflinePreview}
              disabled={isCelebratingScene}
              onMamaStateChange={(st) => {
                if (effectiveLockState !== 'SOFT_WRAP') {
                  setMamaState(st);
                }
              }}
              onVisemeLevel={setVisemeLevel}
              onChildReaction={handleChildReaction}
              onComplete={handleSceneCompleted}
            />
          )}

          {/* Interactive High-Five Celebration Stage Overlay */}
          {isCelebratingScene && (
            <motion.div
              data-testid="scene-celebration-banner"
              initial={{ opacity: 0, scale: 0.85, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 300, damping: 20 }}
              className="mt-4 flex flex-col items-center justify-center"
            >
              {/* Joyful Floating Sparkles */}
              <div
                aria-hidden="true"
                className="flex items-center justify-center gap-3 text-2xl mb-2 pointer-events-none"
              >
                {['✨', '🌟', '🎉', '🌟', '✨'].map((sp, i) => (
                  <motion.span
                    key={i}
                    animate={{ y: [0, -8, 0], scale: [1, 1.2, 1] }}
                    transition={{ duration: 0.9, delay: i * 0.1, repeat: Infinity }}
                  >
                    {sp}
                  </motion.span>
                ))}
              </div>

              <motion.button
                type="button"
                data-testid="scene-celebration-next-btn"
                aria-label="High Five Next"
                animate={{ scale: [1, 1.08, 1] }}
                transition={{ duration: 1.0, repeat: Infinity, ease: 'easeInOut' }}
                whileTap={{ scale: 0.92 }}
                onClick={() => {
                  navigator.vibrate?.(25);
                  soundSynth.playMagicSparkle();
                  advanceAfterSceneCelebration();
                }}
                className="inline-flex items-center justify-center gap-3 rounded-full px-8 py-4 text-white font-extrabold text-2xl shadow-2xl ring-4 ring-amber-200 cursor-pointer"
                style={{
                  background: 'linear-gradient(135deg, #FFB300 0%, #43A047 100%)',
                }}
              >
                <span aria-hidden="true">🙌</span>
                <Sparkles className="w-6 h-6 text-amber-100" />
                <Play className="w-7 h-7 fill-white" />
              </motion.button>
            </motion.div>
          )}
        </div>
      </main>

      {/* AlphabetApp Radial Prev / Repeat-Prompt / Next Navigation Footer */}
      <footer className="w-full max-w-3xl mx-auto px-6 pt-2 pb-5">
        <div className="flex items-center justify-between">
          <button
            type="button"
            disabled={currentSceneIdx === 0}
            data-testid="scene-prev-button"
            aria-label="Previous"
            onClick={() => {
              if (currentSceneIdx > 0) {
                clearCelebrationSchedule();
                setIsCelebratingScene(false);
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

          <div className="flex flex-col items-center">
            <button
              type="button"
              data-testid="scene-repeat-prompt-button"
              aria-label="Repeat"
              onClick={() => {
                navigator.vibrate?.(15);
                soundSynth.playTap();
                speakCurrentScenePrompt(scenePromptText);
              }}
              className="w-18 h-18 rounded-full flex items-center justify-center text-white shadow-lg active:scale-95 transition cursor-pointer"
              style={{
                background: 'radial-gradient(circle, #FF6B6B 0%, #FF8E53 100%)',
              }}
            >
              <RotateCw className="w-8 h-8 stroke-[2.6]" />
            </button>
            {!isAge4 && (
              <span className="mt-1 text-xs font-extrabold text-slate-700">
                {formatNumeralsForLang(currentSceneIdx + 1, primaryLang)} /{' '}
                {formatNumeralsForLang(scenes.length, primaryLang)}
              </span>
            )}
          </div>

          <button
            type="button"
            data-testid="scene-next-button"
            aria-label="Next"
            onClick={() => {
              navigator.vibrate?.(15);
              soundSynth.playTap();
              advanceAfterSceneCelebration();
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

      <MicroVideoModal
        open={videoModalOpen}
        scene={currentScene}
        themeId={pack.theme_id ?? theme.themeId}
        languageTag={primaryLang}
        ageYears={child.age_years}
        onClose={() => setVideoModalOpen(false)}
      />
    </div>
  );
};
