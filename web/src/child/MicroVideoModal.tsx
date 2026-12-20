import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Play, RotateCcw, X } from 'lucide-react';
import type { AgeYears, LanguageTag, PackScene } from '../types/contracts';
import { soundSynth } from '../lib/soundSynth';
import { formatNumeralsForLang, THEME_BY_ID } from './curriculumMeta';

export interface MicroVideoModalProps {
  open: boolean;
  scene: PackScene;
  themeId?: string | null;
  languageTag?: LanguageTag;
  ageYears?: AgeYears;
  onClose: () => void;
}

export const MicroVideoModal: React.FC<MicroVideoModalProps> = ({
  open,
  scene,
  themeId,
  languageTag = 'en-IN',
  ageYears = 5,
  onClose,
}) => {
  const videoCue = scene.video_cue;
  const durationSec = useMemo(() => {
    const raw = videoCue?.duration_sec ?? 8;
    return Math.max(3, Math.min(15, raw));
  }, [videoCue?.duration_sec]);

  const [isPlaying, setIsPlaying] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [finishedOnce, setFinishedOnce] = useState(false);

  useEffect(() => {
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
  const stageEmojis = ['🌱', '✨', '🌟'];
  const themeTitle = theme ? theme.titles[languageTag] : '';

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
      aria-label="Story Stage"
      data-testid="micro-video-modal"
      data-autoplay="false"
      className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4 select-none"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-md bg-[#FCFDF9] rounded-3xl border-4 border-emerald-200 shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-3 bg-gradient-to-r from-[#E8F5E9] to-[#E3F2FD] border-b border-emerald-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xl" aria-hidden="true">
              🎬
            </span>
            {ageYears >= 5 && themeTitle && (
              <span className="text-sm font-extrabold text-slate-900">{themeTitle}</span>
            )}
          </div>

          <button
            type="button"
            aria-label="Close"
            onClick={() => {
              soundSynth.playTap();
              onClose();
            }}
            className="w-9 h-9 rounded-full bg-white border border-slate-200 flex items-center justify-center text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5">
          <div className="relative h-52 rounded-2xl bg-gradient-to-b from-[#FFFDE7] via-[#E8F5E9] to-[#E0F7FA] border-2 border-emerald-200 flex flex-col items-center justify-center p-5 text-center overflow-hidden">
            {/* Step Dots (1 • 2 • 3) */}
            <div className="flex items-center gap-2 mb-4" aria-hidden="true">
              {[0, 1, 2].map((idx) => (
                <span
                  key={idx}
                  className={`h-2.5 rounded-full transition-all ${
                    idx === stageStep ? 'w-6 bg-emerald-600' : 'w-2.5 bg-emerald-200'
                  }`}
                />
              ))}
            </div>

            <motion.div
              animate={
                isPlaying
                  ? { scale: [1, 1.14, 1], rotate: [0, 4, -4, 0], y: [0, -6, 0] }
                  : { scale: 1 }
              }
              transition={{ duration: 1.3, repeat: isPlaying ? Infinity : 0 }}
              className="relative flex items-center justify-center gap-4"
            >
              <img
                src={spriteUrl}
                alt=""
                className="w-24 h-24 object-contain drop-shadow-sm"
              />
              <span className="text-5xl" aria-hidden="true">
                {stageEmojis[stageStep]}
              </span>
            </motion.div>
          </div>

          {/* Bounded Progress Bar (3s–15s) */}
          <div className="mt-4">
            <div className="flex items-center justify-end text-xs font-bold text-slate-500 mb-1">
              <span>
                {formatNumeralsForLang(Math.min(durationSec, Math.ceil(elapsedMs / 1000)), languageTag)} /{' '}
                {formatNumeralsForLang(durationSec, languageTag)}
              </span>
            </div>
            <div className="w-full h-3 rounded-full bg-slate-200 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#4ECDC4] to-[#66BB6A] transition-all duration-100"
                style={{ width: `${Math.round(progressRatio * 100)}%` }}
              />
            </div>
          </div>

          {/* Giant Icon Controls — Zero "Up Next" Feed */}
          <div className="mt-5 flex items-center justify-center gap-5">
            <button
              type="button"
              data-testid="micro-video-play-btn"
              aria-label="Play"
              onClick={handleStartOrReplay}
              className="w-16 h-16 rounded-full bg-gradient-to-r from-[#4ECDC4] to-[#44A08D] text-white shadow-md flex items-center justify-center hover:brightness-105 active:scale-95 transition cursor-pointer"
            >
              {finishedOnce ? (
                <RotateCcw className="w-7 h-7" />
              ) : (
                <Play className="w-7 h-7 fill-white" />
              )}
            </button>

            <button
              type="button"
              data-testid="micro-video-done-btn"
              aria-label="Done"
              onClick={() => {
                soundSynth.playTap();
                onClose();
              }}
              className="w-16 h-16 rounded-full bg-emerald-600 text-white shadow-md flex items-center justify-center hover:bg-emerald-700 active:scale-95 transition cursor-pointer"
            >
              <Check className="w-7 h-7 stroke-[3]" />
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
