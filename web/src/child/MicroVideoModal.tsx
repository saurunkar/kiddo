import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Play, RotateCcw, Sparkles, X } from 'lucide-react';
import type { PackScene } from '../types/contracts';
import { soundSynth } from '../lib/soundSynth';
import { THEME_BY_ID } from './curriculumMeta';

export interface MicroVideoModalProps {
  open: boolean;
  scene: PackScene;
  themeId?: string | null;
  onClose: () => void;
}

export const MicroVideoModal: React.FC<MicroVideoModalProps> = ({
  open,
  scene,
  themeId,
  onClose,
}) => {
  const videoCue = scene.video_cue;
  // Strictly clamp micro-video duration to [3, 15] seconds and NEVER autoplay without user action
  const durationSec = useMemo(() => {
    const raw = videoCue?.duration_sec ?? 8;
    return Math.max(3, Math.min(15, raw));
  }, [videoCue?.duration_sec]);

  const [isPlaying, setIsPlaying] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [finishedOnce, setFinishedOnce] = useState(false);

  useEffect(() => {
    // autoplay=false strictly enforced: opening the modal resets stage and waits for explicit Play tap
    setIsPlaying(false);
    setElapsedMs(0);
    setFinishedOnce(false);
  }, [open, scene.scene_id]);

  useEffect(() => {
    if (!open || !isPlaying) return;
    const totalMs = durationSec * 1000;
    const tickMs = 100;
    const interval = window.setInterval(() => {
      setElapsedMs((prev) => {
        const next = prev + tickMs;
        if (next >= totalMs) {
          setIsPlaying(false);
          setFinishedOnce(true);
          soundSynth.playSuccess();
          return totalMs;
        }
        return next;
      });
    }, tickMs);
    return () => window.clearInterval(interval);
  }, [open, isPlaying, durationSec]);

  if (!open || !videoCue) return null;

  const theme = themeId ? THEME_BY_ID[themeId] : undefined;
  const spriteUrl = theme?.spritePath ?? '/catalog/evergreen_v1/sprites/rainbow.svg';
  const progressRatio = Math.min(1, elapsedMs / (durationSec * 1000));
  const stageStep = progressRatio < 0.34 ? 0 : progressRatio < 0.7 ? 1 : 2;

  const stageSlides = theme
    ? scene.module === 'story_sequence'
      ? [
          { badge: 'Step 1 • First', text: theme.storyBeats[0], emoji: '🌱' },
          { badge: 'Step 2 • Next', text: theme.storyBeats[1], emoji: '✨' },
          { badge: 'Step 3 • Together!', text: theme.storyBeats[2], emoji: '🌟' },
        ]
      : [
          { badge: 'Try Gently', text: theme.causeEffectPair[0], emoji: '🤲' },
          { badge: 'Look Closely...', text: 'Watch the gentle change happen!', emoji: '🔍' },
          { badge: 'What Happened!', text: theme.causeEffectPair[1], emoji: '🎉' },
        ]
    : [
        { badge: 'Step 1', text: scene.mama_prompt, emoji: '🌟' },
        { badge: 'Step 2', text: videoCue.captions_text ?? scene.mama_prompt, emoji: '✨' },
        { badge: 'Step 3', text: videoCue.captions_text ?? 'Lovely observation!', emoji: '💛' },
      ];

  const currentSlide = stageSlides[stageStep];

  const handleStartOrReplay = () => {
    navigator.vibrate?.(15);
    soundSynth.playTap();
    setElapsedMs(0);
    setIsPlaying(true);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Bounded Visual Story Stage"
      data-testid="micro-video-modal"
      data-autoplay="false"
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4 select-none"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-lg bg-[#FCFDF9] rounded-3xl border-4 border-emerald-200 shadow-2xl overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-5 py-3.5 bg-gradient-to-r from-[#E8F5E9] to-[#E3F2FD] border-b border-emerald-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-500" />
            <span className="text-sm font-extrabold text-slate-900">
              Mini Story Stage ({durationSec}s • No Autoplay)
            </span>
          </div>
          <button
            type="button"
            aria-label="Close Mini Story Stage"
            onClick={() => {
              soundSynth.playTap();
              onClose();
            }}
            className="w-8 h-8 rounded-full bg-white border border-slate-200 flex items-center justify-center text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Visual Story / Science Stage */}
        <div className="p-5">
          <div className="relative h-56 rounded-2xl bg-gradient-to-b from-[#FFFDE7] via-[#E8F5E9] to-[#E0F7FA] border-2 border-emerald-200 flex flex-col items-center justify-center p-5 text-center overflow-hidden">
            <span className="rounded-full bg-white/90 border border-emerald-200 px-3 py-0.5 text-xs font-extrabold text-emerald-900 mb-3">
              {currentSlide.badge}
            </span>

            <motion.div
              animate={
                isPlaying
                  ? { scale: [1, 1.12, 1], rotate: [0, 4, -4, 0], y: [0, -6, 0] }
                  : { scale: 1 }
              }
              transition={{ duration: 1.4, repeat: isPlaying ? Infinity : 0 }}
              className="relative flex items-center justify-center gap-3 mb-3"
            >
              <img
                src={spriteUrl}
                alt={theme?.title ?? 'Story visual'}
                className="w-20 h-20 object-contain drop-shadow-sm"
              />
              <span className="text-4xl" aria-hidden="true">
                {currentSlide.emoji}
              </span>
            </motion.div>

            <p className="text-base sm:text-lg font-extrabold text-slate-900 max-w-sm">
              {currentSlide.text}
            </p>
          </div>

          {/* Captions Strip */}
          {videoCue.captions_text && (
            <p className="mt-3 text-center text-xs sm:text-sm font-semibold text-slate-700 bg-amber-50/80 border border-amber-200 rounded-2xl px-3.5 py-2">
              {videoCue.captions_text}
            </p>
          )}

          {/* Bounded Progress Bar (3s–15s) */}
          <div className="mt-4">
            <div className="flex items-center justify-between text-xs font-bold text-slate-600 mb-1">
              <span>{isPlaying ? 'Playing bounded clip...' : finishedOnce ? 'Clip complete!' : 'Tap Play to watch'}</span>
              <span>
                {Math.min(durationSec, Math.ceil(elapsedMs / 1000))}s / {durationSec}s
              </span>
            </div>
            <div className="w-full h-3 rounded-full bg-slate-200 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#4ECDC4] to-[#66BB6A] transition-all duration-100"
                style={{ width: `${Math.round(progressRatio * 100)}%` }}
              />
            </div>
          </div>

          {/* Action Controls — Strictly ZERO "Up Next" Feed */}
          <div className="mt-5 flex items-center justify-between gap-3">
            <button
              type="button"
              data-testid="micro-video-play-btn"
              onClick={handleStartOrReplay}
              className="flex-1 inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#4ECDC4] to-[#44A08D] text-white font-extrabold text-sm px-5 py-3 shadow-md hover:brightness-105 active:scale-95 transition cursor-pointer"
            >
              {finishedOnce ? (
                <>
                  <RotateCcw className="w-4 h-4" />
                  <span>Replay ({durationSec}s)</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 fill-white" />
                  <span>{isPlaying ? 'Restart Clip' : `Play (${durationSec}s)`}</span>
                </>
              )}
            </button>

            <button
              type="button"
              data-testid="micro-video-done-btn"
              onClick={() => {
                soundSynth.playTap();
                onClose();
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-full bg-emerald-600 text-white font-extrabold text-sm px-5 py-3 shadow-md hover:bg-emerald-700 active:scale-95 transition cursor-pointer"
            >
              <Check className="w-4 h-4 stroke-[3]" />
              <span>Back to Activity</span>
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
