import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Check } from 'lucide-react';
import type { AgeYears, LanguageTag, PackScene, TapSpec } from '../../types/contracts';
import { soundSynth } from '../../lib/soundSynth';
import { voicePlayer } from '../../lib/voicePlayer';
import {
  describeItemVisual,
  formatNumeralsForLang,
  type ChildMistakeReaction,
} from '../curriculumMeta';
import { HandHintOverlay } from '../HandHintOverlay';

export interface TapEngineProps {
  scene: PackScene;
  themeId?: string | null;
  ageYears?: AgeYears;
  languageTag?: LanguageTag;
  disabled?: boolean;
  onChildReaction?: (reaction: ChildMistakeReaction) => void;
  onGentleRetry?: (cue: string) => void;
  onComplete: () => void;
}

const CARD_PALETTES = [
  { bg: '#FFF8E1', border: '#FFB300', text: '#BF360C' },
  { bg: '#E8F5E9', border: '#66BB6A', text: '#1B5E20' },
  { bg: '#E3F2FD', border: '#42A5F5', text: '#0D47A1' },
  { bg: '#FCE4EC', border: '#EC407A', text: '#880E4F' },
  { bg: '#EDE7F6', border: '#9575CD', text: '#311B92' },
  { bg: '#E0F7FA', border: '#26C6DA', text: '#006064' },
];

export const TapEngine: React.FC<TapEngineProps> = ({
  scene,
  themeId,
  ageYears = 5,
  languageTag = 'en-IN',
  disabled = false,
  onChildReaction,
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
    };
  }, [scene.interaction_spec]);

  const targets = useMemo(() => spec.target_ids.slice(0, 6), [spec.target_ids]);
  const correctSet = useMemo(() => new Set(spec.correct_target_ids), [spec.correct_target_ids]);

  const [tappedCorrect, setTappedCorrect] = useState<string[]>([]);
  const [wobbleTarget, setWobbleTarget] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    setTappedCorrect([]);
    setWobbleTarget(null);
    setRetryCount(0);
    setCompleted(false);
  }, [scene.scene_id]);

  const isAge4 = ageYears === 4;

  const handleCardTap = async (targetId: string) => {
    if (disabled || completed) return;
    navigator.vibrate?.(20);
    const item = describeItemVisual(targetId, themeId, languageTag);

    if (correctSet.has(targetId)) {
      if (tappedCorrect.includes(targetId)) {
        soundSynth.playTap();
        void voicePlayer.speak({ text: item.spokenWord, languageTag, priority: 'word' });
        return;
      }

      const nextTapped = [...tappedCorrect, targetId];
      setTappedCorrect(nextTapped);
      soundSynth.playCountNote(nextTapped.length - 1);

      const spokenCountOrWord =
        spec.correct_target_ids.length > 1
          ? formatNumeralsForLang(nextTapped.length, languageTag)
          : item.spokenWord;

      const allFound = spec.correct_target_ids.every((id) => nextTapped.includes(id));
      if (allFound) {
        setCompleted(true);
        const speakDone = voicePlayer.speak({
          text: spokenCountOrWord,
          languageTag,
          priority: 'word',
          interrupt: true,
        });
        await Promise.race([
          speakDone,
          new Promise<void>((resolve) => window.setTimeout(resolve, 900)),
        ]);
        onComplete();
      } else {
        void voicePlayer.speak({
          text: spokenCountOrWord,
          languageTag,
          priority: 'word',
          interrupt: true,
        });
      }
    } else {
      const attempt = retryCount + 1;
      setWobbleTarget(targetId);
      setRetryCount(attempt);
      soundSynth.playGentleRetry();

      const unfoundCorrectId =
        spec.correct_target_ids.find((id) => !tappedCorrect.includes(id)) ??
        spec.correct_target_ids[0];
      const expectedVis = unfoundCorrectId
        ? describeItemVisual(unfoundCorrectId, themeId, languageTag)
        : undefined;

      if (onChildReaction) {
        onChildReaction({
          kind: 'wrong_item',
          attempt,
          touchedWord: item.spokenWord,
          expectedWord: expectedVis?.spokenWord,
        });
      } else {
        onGentleRetry?.('');
      }

      window.setTimeout(() => {
        setWobbleTarget((prev) => (prev === targetId ? null : prev));
      }, 480);
    }
  };

  const useThreeCols = targets.length > 4;

  return (
    <div data-testid="tap-engine" className="relative w-full flex flex-col items-center">
      <HandHintOverlay mode="tap" sceneKey={scene.scene_id} retrySignal={retryCount} />

      {/* Visual Counting Dots for Multi-Target Number Grab */}
      {spec.correct_target_ids.length > 1 && (
        <div
          aria-hidden="true"
          className="mb-3 inline-flex items-center gap-2.5 rounded-full bg-amber-50 border-2 border-amber-300 px-4 py-2 shadow-2xs"
        >
          {spec.correct_target_ids.map((cid, idx) => {
            const filled = idx < tappedCorrect.length;
            return (
              <span
                key={cid}
                className={`w-4 h-4 rounded-full transition-transform ${
                  filled ? 'bg-emerald-600 scale-115' : 'bg-amber-200'
                }`}
              />
            );
          })}
        </div>
      )}

      {/* High-Contrast Bouncy Picture Cards */}
      <div
        className={`w-full grid gap-4 ${
          useThreeCols
            ? 'grid-cols-2 sm:grid-cols-3'
            : targets.length === 3
              ? 'grid-cols-1 sm:grid-cols-3'
              : 'grid-cols-2'
        }`}
      >
        {targets.map((targetId, idx) => {
          const item = describeItemVisual(targetId, themeId, languageTag);
          const palette = CARD_PALETTES[idx % CARD_PALETTES.length];
          const isMatched = tappedCorrect.includes(targetId);
          const isWobbling = wobbleTarget === targetId;
          const isSpotlighted =
            retryCount >= 2 && correctSet.has(targetId) && !isMatched && !completed;
          const tapOrder = tappedCorrect.indexOf(targetId) + 1;

          return (
            <motion.button
              key={targetId}
              type="button"
              disabled={disabled}
              aria-label={item.spokenWord}
              data-testid={`tap-card-${targetId}`}
              data-spotlight={isSpotlighted ? 'true' : undefined}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={
                isWobbling
                  ? { x: [0, -9, 9, -6, 6, 0], scale: 1, opacity: 1 }
                  : isMatched
                    ? { scale: [1, 1.07, 1], opacity: 1 }
                    : isSpotlighted
                      ? { scale: [1, 1.04, 1], opacity: 1 }
                      : { scale: 1, opacity: 1 }
              }
              transition={
                isSpotlighted
                  ? { duration: 1.0, repeat: Infinity, ease: 'easeInOut' }
                  : { type: 'spring', stiffness: 320, damping: 20 }
              }
              whileHover={!disabled ? { y: -4, scale: 1.02 } : undefined}
              whileTap={!disabled ? { scale: 0.94 } : undefined}
              onClick={() => void handleCardTap(targetId)}
              className={`relative min-h-[144px] sm:min-h-[164px] rounded-3xl p-4 border-4 shadow-md flex flex-col items-center justify-center text-center transition cursor-pointer focus:outline-none focus-visible:ring-4 focus-visible:ring-emerald-400 ${
                isSpotlighted ? 'ring-4 ring-amber-400 animate-pulse shadow-xl' : ''
              }`}
              style={{
                backgroundColor: isMatched ? '#E8F5E9' : isSpotlighted ? '#FFFDE7' : '#FFFFFF',
                borderColor: isMatched ? '#43A047' : isSpotlighted ? '#FFB300' : palette.border,
              }}
            >
              {isMatched && (
                <span className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-emerald-600 text-white font-extrabold text-sm flex items-center justify-center shadow-xs">
                  {spec.correct_target_ids.length > 1 && !isAge4 ? (
                    formatNumeralsForLang(tapOrder, languageTag)
                  ) : (
                    <Check className="w-4 h-4 stroke-[3]" />
                  )}
                </span>
              )}

              <div
                className={`${
                  isAge4 ? 'w-24 h-24 sm:w-28 sm:h-28' : 'w-20 h-20 sm:w-22 sm:h-22 mb-2'
                } rounded-full flex items-center justify-center shadow-inner`}
                style={{ backgroundColor: palette.bg }}
              >
                {item.spritePath ? (
                  <img
                    src={item.spritePath}
                    alt=""
                    className={isAge4 ? 'w-18 h-18 object-contain' : 'w-14 h-14 object-contain'}
                  />
                ) : (
                  <span className={isAge4 ? 'text-6xl' : 'text-5xl'} aria-hidden="true">
                    {item.emoji}
                  </span>
                )}
              </div>

              {!isAge4 && (
                <span
                  className="text-base sm:text-lg font-extrabold leading-tight line-clamp-1"
                  style={{ color: isMatched ? '#1B5E20' : palette.text }}
                >
                  {item.label}
                </span>
              )}
            </motion.button>
          );
        })}
      </div>
    </div>
  );
};
