import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Check } from 'lucide-react';
import type { PackScene, TapSpec } from '../../types/contracts';
import { soundSynth } from '../../lib/soundSynth';
import { describeItemVisual } from '../curriculumMeta';

export interface TapEngineProps {
  scene: PackScene;
  themeId?: string | null;
  disabled?: boolean;
  onGentleRetry: (cue: string) => void;
  onComplete: () => void;
}

const CARD_PALETTES = [
  { bg: '#FFF8E1', border: '#FFB300', badgeBg: '#FFE082', text: '#BF360C' },
  { bg: '#E8F5E9', border: '#66BB6A', badgeBg: '#C8E6C9', text: '#1B5E20' },
  { bg: '#E3F2FD', border: '#42A5F5', badgeBg: '#BBDEFB', text: '#0D47A1' },
  { bg: '#FCE4EC', border: '#EC407A', badgeBg: '#F8BBD0', text: '#880E4F' },
  { bg: '#EDE7F6', border: '#9575CD', badgeBg: '#D1C4E9', text: '#311B92' },
  { bg: '#E0F7FA', border: '#26C6DA', badgeBg: '#B2EBF2', text: '#006064' },
];

export const TapEngine: React.FC<TapEngineProps> = ({
  scene,
  themeId,
  disabled = false,
  onGentleRetry,
  onComplete,
}) => {
  const spec: TapSpec = useMemo(() => {
    if (scene.interaction_spec && scene.interaction_spec.kind === 'tap') {
      return scene.interaction_spec;
    }
    return {
      kind: 'tap',
      target_ids: ['mango', 'banana', 'lotus', 'star'],
      correct_target_ids: ['mango'],
      gentle_retry_cue: 'Try tapping gently one more time!',
    };
  }, [scene.interaction_spec]);

  const targets = useMemo(() => {
    const raw = spec.target_ids.slice(0, 6);
    if (raw.length >= 4) return raw;
    return raw;
  }, [spec.target_ids]);

  const correctSet = useMemo(() => new Set(spec.correct_target_ids), [spec.correct_target_ids]);

  const [tappedCorrect, setTappedCorrect] = useState<string[]>([]);
  const [wobbleTarget, setWobbleTarget] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    setTappedCorrect([]);
    setWobbleTarget(null);
    setCompleted(false);
  }, [scene.scene_id]);

  const handleCardTap = (targetId: string) => {
    if (disabled || completed) return;
    navigator.vibrate?.(20);

    if (correctSet.has(targetId)) {
      if (tappedCorrect.includes(targetId)) {
        soundSynth.playTap();
        return;
      }
      const nextTapped = [...tappedCorrect, targetId];
      setTappedCorrect(nextTapped);
      soundSynth.playSuccess();

      const allFound = spec.correct_target_ids.every((id) => nextTapped.includes(id));
      if (allFound) {
        setCompleted(true);
        window.setTimeout(() => {
          onComplete();
        }, 550);
      }
    } else {
      setWobbleTarget(targetId);
      soundSynth.playGentleRetry();
      onGentleRetry(spec.gentle_retry_cue ?? 'Try tapping gently one more time!');
      window.setTimeout(() => {
        setWobbleTarget((prev) => (prev === targetId ? null : prev));
      }, 460);
    }
  };

  const useThreeCols = targets.length > 4;

  return (
    <div data-testid="tap-engine" className="w-full flex flex-col items-center">
      {/* Multi-target Counting Pill (for number_grab) */}
      {spec.correct_target_ids.length > 1 && (
        <div className="mb-3 inline-flex items-center gap-2 rounded-full bg-amber-50 border-2 border-amber-300 px-4 py-1.5 text-xs sm:text-sm font-extrabold text-amber-950 shadow-xs">
          <span>🔢 Count Along:</span>
          <span>
            {tappedCorrect.length} / {spec.correct_target_ids.length}
          </span>
        </div>
      )}

      {/* High-Contrast 2x2 or 3x2 Bouncy Cards (AlphabetApp + edutainment style) */}
      <div
        className={`w-full grid gap-3.5 sm:gap-4 ${
          useThreeCols
            ? 'grid-cols-2 sm:grid-cols-3'
            : targets.length === 3
              ? 'grid-cols-1 sm:grid-cols-3'
              : 'grid-cols-2'
        }`}
      >
        {targets.map((targetId, idx) => {
          const item = describeItemVisual(targetId, themeId);
          const palette = CARD_PALETTES[idx % CARD_PALETTES.length];
          const isMatched = tappedCorrect.includes(targetId);
          const isWobbling = wobbleTarget === targetId;
          const tapOrder = tappedCorrect.indexOf(targetId) + 1;

          return (
            <motion.button
              key={targetId}
              type="button"
              disabled={disabled}
              data-testid={`tap-card-${targetId}`}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={
                isWobbling
                  ? { x: [0, -8, 8, -5, 5, 0], scale: 1, opacity: 1 }
                  : isMatched
                    ? { scale: [1, 1.06, 1], opacity: 1 }
                    : { scale: 1, opacity: 1 }
              }
              transition={{ type: 'spring', stiffness: 320, damping: 20 }}
              whileHover={!disabled ? { y: -4, scale: 1.02 } : undefined}
              whileTap={!disabled ? { scale: 0.94 } : undefined}
              onClick={() => handleCardTap(targetId)}
              className="relative min-h-[136px] sm:min-h-[156px] rounded-3xl p-4 border-4 shadow-md flex flex-col items-center justify-center text-center transition cursor-pointer focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-400"
              style={{
                backgroundColor: isMatched ? '#E8F5E9' : '#FFFFFF',
                borderColor: isMatched ? '#43A047' : palette.border,
              }}
            >
              {/* Matched Checkmark / Counting Number Badge */}
              {isMatched && (
                <span className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-emerald-600 text-white font-extrabold text-sm flex items-center justify-center shadow-xs">
                  {spec.correct_target_ids.length > 1 ? tapOrder : <Check className="w-4 h-4 stroke-[3]" />}
                </span>
              )}

              {/* Visual Circle */}
              <div
                className="w-18 h-18 sm:w-20 sm:h-20 rounded-full flex items-center justify-center mb-2.5 shadow-inner"
                style={{ backgroundColor: palette.bg }}
              >
                {item.spritePath ? (
                  <img
                    src={item.spritePath}
                    alt={item.label}
                    className="w-13 h-13 sm:w-14 sm:h-14 object-contain"
                  />
                ) : (
                  <span className="text-4xl sm:text-5xl" aria-hidden="true">
                    {item.emoji}
                  </span>
                )}
              </div>

              <span
                className="text-base sm:text-lg font-extrabold leading-tight"
                style={{ color: isMatched ? '#1B5E20' : palette.text }}
              >
                {item.label}
              </span>
              <span className="mt-0.5 text-xs font-semibold text-slate-600">
                {item.bilingualHint}
              </span>
            </motion.button>
          );
        })}
      </div>
    </div>
  );
};
