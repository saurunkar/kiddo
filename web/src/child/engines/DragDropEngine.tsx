import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Plus, Sparkles } from 'lucide-react';
import type { AgeYears, DragDropSpec, LanguageTag, PackScene } from '../../types/contracts';
import { soundSynth } from '../../lib/soundSynth';
import { voicePlayer } from '../../lib/voicePlayer';
import {
  describeItemVisual,
  LANGUAGE_META,
  SEQUENCE_SLOT_WORDS,
  THEME_BY_ID,
  type ChildMistakeReaction,
} from '../curriculumMeta';
import { HandHintOverlay } from '../HandHintOverlay';

export interface DragDropEngineProps {
  scene: PackScene;
  themeId?: string | null;
  ageYears?: AgeYears;
  languageTag?: LanguageTag;
  disabled?: boolean;
  onChildReaction?: (reaction: ChildMistakeReaction) => void;
  onGentleRetry?: (cue: string) => void;
  onComplete: () => void;
}

interface ActivePointerDrag {
  itemId: string;
  pointerId: number;
  x: number;
  y: number;
}

function deterministicShuffle(items: string[], seedStr: string): string[] {
  const arr = [...items];
  let seed = 0;
  for (let i = 0; i < seedStr.length; i++) {
    seed = (seed * 31 + seedStr.charCodeAt(i)) >>> 0;
  }
  for (let i = arr.length - 1; i > 0; i--) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const j = seed % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  if (arr.length > 1 && arr.every((val, idx) => val === items[idx])) {
    [arr[0], arr[arr.length - 1]] = [arr[arr.length - 1], arr[0]];
  }
  return arr;
}

export const DragDropEngine: React.FC<DragDropEngineProps> = ({
  scene,
  themeId,
  ageYears = 5,
  languageTag = 'en-IN',
  disabled = false,
  onChildReaction,
  onGentleRetry,
  onComplete,
}) => {
  const spec: DragDropSpec = useMemo(() => {
    if (scene.interaction_spec && scene.interaction_spec.kind === 'drag_drop') {
      return scene.interaction_spec;
    }
    return {
      kind: 'drag_drop',
      draggable_ids: ['step_1', 'step_2', 'step_3'],
      drop_zone_map: { step_1: 'slot_1', step_2: 'slot_2', step_3: 'slot_3' },
    };
  }, [scene.interaction_spec]);

  const theme = themeId ? THEME_BY_ID[themeId] : undefined;
  const isAge4 = ageYears === 4;
  const langMeta = LANGUAGE_META[languageTag] ?? LANGUAGE_META['en-IN'];

  const zoneIds = useMemo(() => {
    const seen: string[] = [];
    for (const z of Object.values(spec.drop_zone_map)) {
      if (!seen.includes(z)) seen.push(z);
    }
    return seen;
  }, [spec.drop_zone_map]);

  const isCombineLab = scene.module === 'cause_effect' || zoneIds.length === 1;

  const shuffledDraggables = useMemo(
    () => deterministicShuffle(spec.draggable_ids, scene.scene_id),
    [spec.draggable_ids, scene.scene_id],
  );

  const [placedByZone, setPlacedByZone] = useState<Record<string, string>>({});
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [activeDrag, setActiveDrag] = useState<ActivePointerDrag | null>(null);
  const [hoveredZoneId, setHoveredZoneId] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [magicReactionActive, setMagicReactionActive] = useState(false);
  const [completed, setCompleted] = useState(false);

  const zoneRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const pointerStartPosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setPlacedByZone({});
    setSelectedItemId(null);
    setActiveDrag(null);
    setHoveredZoneId(null);
    setRetryCount(0);
    setMagicReactionActive(false);
    setCompleted(false);
  }, [scene.scene_id]);

  const placedItemSet = useMemo(() => new Set(Object.values(placedByZone)), [placedByZone]);

  const findDropZoneAtPoint = (clientX: number, clientY: number): string | null => {
    for (const zoneId of zoneIds) {
      const el = zoneRefs.current[zoneId];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      const pad = 28;
      if (
        clientX >= rect.left - pad &&
        clientX <= rect.right + pad &&
        clientY >= rect.top - pad &&
        clientY <= rect.bottom + pad
      ) {
        return zoneId;
      }
    }
    return null;
  };

  const attemptPlace = async (itemId: string, targetZoneId: string) => {
    if (disabled || completed) return;
    const expectedZone = spec.drop_zone_map[itemId];
    const vis = describeItemVisual(itemId, themeId, languageTag);

    if (expectedZone === targetZoneId) {
      navigator.vibrate?.(20);
      const nextPlaced = { ...placedByZone, [targetZoneId]: itemId };
      setPlacedByZone(nextPlaced);
      setSelectedItemId(null);

      const allSatisfied = Object.entries(spec.drop_zone_map).every(
        ([reqItem, reqZone]) => nextPlaced[reqZone] === reqItem,
      );

      if (isCombineLab && allSatisfied) {
        setCompleted(true);
        setMagicReactionActive(true);
        soundSynth.playMagicSparkle();
        void voicePlayer.speak({
          text: vis.spokenWord,
          languageTag,
          priority: 'word',
          interrupt: true,
        });
        await new Promise<void>((resolve) => window.setTimeout(resolve, 920));
        onComplete();
        return;
      }

      soundSynth.playCountNote(Object.keys(nextPlaced).length - 1);
      if (allSatisfied) {
        setCompleted(true);
        const speakDone = voicePlayer.speak({
          text: vis.spokenWord,
          languageTag,
          priority: 'word',
          interrupt: true,
        });
        await Promise.race([
          speakDone,
          new Promise<void>((resolve) => window.setTimeout(resolve, 850)),
        ]);
        onComplete();
      } else {
        void voicePlayer.speak({
          text: vis.spokenWord,
          languageTag,
          priority: 'word',
          interrupt: true,
        });
      }
    } else {
      navigator.vibrate?.(15);
      const attempt = retryCount + 1;
      setRetryCount(attempt);
      soundSynth.playGentleRetry();

      let expectedWord: string | undefined;
      if (expectedZone) {
        const expectedIdx = zoneIds.indexOf(expectedZone);
        expectedWord =
          SEQUENCE_SLOT_WORDS[expectedIdx]?.[languageTag] ?? vis.spokenWord;
      } else {
        const rightDraggable = Object.keys(spec.drop_zone_map)[0];
        if (rightDraggable) {
          expectedWord = describeItemVisual(rightDraggable, themeId, languageTag).spokenWord;
        }
      }

      if (onChildReaction) {
        onChildReaction({
          kind: 'wrong_slot',
          attempt,
          touchedWord: vis.spokenWord,
          expectedWord,
        });
      } else {
        onGentleRetry?.('');
      }
    }
  };

  // Determine spotlighted target zone & card on retryCount >= 2
  const activeHintCardId = useMemo(() => {
    if (selectedItemId && spec.drop_zone_map[selectedItemId]) return selectedItemId;
    if (activeDrag?.itemId && spec.drop_zone_map[activeDrag.itemId]) return activeDrag.itemId;
    return Object.keys(spec.drop_zone_map).find((id) => !placedItemSet.has(id)) ?? null;
  }, [selectedItemId, activeDrag, spec.drop_zone_map, placedItemSet]);

  const spotlightZoneId =
    retryCount >= 2 && activeHintCardId && !completed
      ? spec.drop_zone_map[activeHintCardId]
      : null;

  const activeDragVisual = activeDrag
    ? describeItemVisual(activeDrag.itemId, themeId, languageTag)
    : null;

  return (
    <div
      data-testid="drag-drop-engine"
      className="relative w-full flex flex-col gap-4 select-none"
      style={{ touchAction: 'none' }}
    >
      <HandHintOverlay mode="drag" sceneKey={scene.scene_id} retrySignal={retryCount} />

      {/* Element-Friends Two-Slot Combine Lab OR 3-Panel Sequence Drop Zones */}
      {isCombineLab ? (
        <div className="bg-gradient-to-br from-[#E8F5E9]/85 via-[#FCFDF9] to-[#E0F7FA]/85 rounded-3xl border-3 border-teal-200 p-5 shadow-xs">
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 sm:gap-6">
            {/* Slot 1: Picture Vessel */}
            <div className="w-36 sm:w-44 h-34 rounded-3xl bg-white border-4 border-emerald-300 p-3 flex flex-col items-center justify-center text-center shadow-xs">
              <img
                src={theme?.spritePath ?? '/catalog/evergreen_v1/sprites/mango.svg'}
                alt=""
                className="w-18 h-18 object-contain"
              />
            </div>

            <motion.div
              animate={{ scale: [1, 1.15, 1] }}
              transition={{ duration: 1.4, repeat: Infinity }}
              className="w-11 h-11 rounded-full bg-amber-100 border-2 border-amber-300 flex items-center justify-center text-amber-800 shrink-0"
            >
              <Plus className="w-6 h-6 stroke-[3]" />
            </motion.div>

            {/* Slot 2: Drop Vessel */}
            {zoneIds.map((zoneId) => {
              const placedId = placedByZone[zoneId];
              const placedItem = placedId
                ? describeItemVisual(placedId, themeId, languageTag)
                : null;
              const isHovered = hoveredZoneId === zoneId || Boolean(selectedItemId && !placedId);
              const isSpotlighted = spotlightZoneId === zoneId && !placedId;

              return (
                <div
                  key={zoneId}
                  ref={(el) => {
                    zoneRefs.current[zoneId] = el;
                  }}
                  data-testid={`drop-zone-${zoneId}`}
                  data-spotlight={isSpotlighted ? 'true' : undefined}
                  onClick={() => {
                    if (selectedItemId && !placedId) {
                      void attemptPlace(selectedItemId, zoneId);
                    }
                  }}
                  className={`w-36 sm:w-44 h-34 rounded-3xl p-3 border-4 transition flex flex-col items-center justify-center text-center cursor-pointer ${
                    placedItem
                      ? 'bg-emerald-50 border-emerald-500 shadow-md'
                      : isSpotlighted
                        ? 'bg-amber-50 border-amber-400 border-dashed ring-4 ring-amber-400 animate-pulse shadow-xl'
                        : isHovered
                          ? 'bg-amber-50 border-amber-400 border-dashed scale-105'
                          : 'bg-white/90 border-teal-300 border-dashed'
                  }`}
                >
                  {placedItem ? (
                    <>
                      <span className="text-4xl">{placedItem.emoji}</span>
                      {!isAge4 && (
                        <span className="mt-1 text-sm font-extrabold text-emerald-900">
                          {placedItem.label}
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-4xl opacity-55" aria-hidden="true">
                      ✨
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* Joyful Animated Magic Reaction Card */}
          {magicReactionActive && (
            <motion.div
              data-testid="wonder-magic-result-card"
              initial={{ opacity: 0, scale: 0.72, y: 12 }}
              animate={{ opacity: 1, scale: [1, 1.06, 1], y: 0 }}
              transition={{ duration: 0.55 }}
              className="mt-5 mx-auto max-w-xs rounded-3xl bg-gradient-to-r from-[#FFF8E1] via-[#E8F5E9] to-[#E0F7FA] border-4 border-amber-400 px-6 py-4 shadow-xl flex flex-col items-center text-center"
            >
              <div className="flex items-center justify-center gap-3">
                <Sparkles className="w-7 h-7 text-amber-500 animate-spin" />
                <motion.img
                  src={theme?.spritePath ?? '/catalog/evergreen_v1/sprites/rainbow.svg'}
                  alt=""
                  animate={{ rotate: [0, -8, 8, 0], scale: [1, 1.16, 1] }}
                  transition={{ duration: 0.7, repeat: Infinity }}
                  className="w-16 h-16 object-contain drop-shadow-md"
                />
                <span className="text-4xl" aria-hidden="true">
                  {theme?.medallionEmoji ?? '🌟'}
                </span>
              </div>
              {!isAge4 && (
                <span className="mt-2 text-base font-extrabold text-emerald-900">
                  {langMeta.praiseWord}!
                </span>
              )}
            </motion.div>
          )}
        </div>
      ) : (
        /* 3-Panel Sequence / Pattern Mat Drop Zones with 1 • 2 • 3 Visual Dots */
        <div
          className={`grid gap-3.5 ${
            zoneIds.length >= 3 ? 'grid-cols-3' : 'grid-cols-2'
          }`}
        >
          {zoneIds.map((zoneId, idx) => {
            const placedId = placedByZone[zoneId];
            const placedItem = placedId
              ? describeItemVisual(placedId, themeId, languageTag)
              : null;
            const isHighlighted = hoveredZoneId === zoneId || Boolean(selectedItemId && !placedId);
            const isSpotlighted = spotlightZoneId === zoneId && !placedId;
            const slotWordMap = SEQUENCE_SLOT_WORDS[idx];
            const slotWord = slotWordMap ? slotWordMap[languageTag] : undefined;

            return (
              <div
                key={zoneId}
                ref={(el) => {
                  zoneRefs.current[zoneId] = el;
                }}
                data-testid={`drop-zone-${zoneId}`}
                data-spotlight={isSpotlighted ? 'true' : undefined}
                onClick={() => {
                  if (selectedItemId && !placedId) {
                    void attemptPlace(selectedItemId, zoneId);
                  } else if (slotWord) {
                    soundSynth.playTap();
                    void voicePlayer.speak({ text: slotWord, languageTag, priority: 'word' });
                  }
                }}
                className={`min-h-[128px] sm:min-h-[142px] rounded-3xl p-3 border-4 transition flex flex-col items-center justify-between text-center cursor-pointer ${
                  placedItem
                    ? 'bg-emerald-50 border-emerald-500 shadow-sm'
                    : isSpotlighted
                      ? 'bg-amber-50 border-amber-400 border-dashed ring-4 ring-amber-400 animate-pulse shadow-xl'
                      : isHighlighted
                        ? 'bg-amber-50/90 border-amber-400 border-dashed scale-[1.02]'
                        : 'bg-white/90 border-slate-300 border-dashed'
                }`}
              >
                <div className="flex items-center gap-1.5 pt-1" aria-hidden="true">
                  {Array.from({ length: idx + 1 }, (_, dIdx) => (
                    <span
                      key={dIdx}
                      className="w-3 h-3 rounded-full bg-amber-500 inline-block"
                    />
                  ))}
                </div>

                {placedItem ? (
                  <motion.div
                    initial={{ scale: 0.8 }}
                    animate={{ scale: 1 }}
                    className="my-auto flex flex-col items-center"
                  >
                    {placedItem.spritePath ? (
                      <img src={placedItem.spritePath} alt="" className="w-12 h-12 object-contain" />
                    ) : (
                      <span className="text-4xl">{placedItem.emoji}</span>
                    )}
                    {!isAge4 && (
                      <span className="mt-1 text-xs sm:text-sm font-extrabold text-slate-900 line-clamp-1">
                        {placedItem.label}
                      </span>
                    )}
                  </motion.div>
                ) : (
                  <div className="my-auto flex flex-col items-center">
                    <span className="w-10 h-10 rounded-full bg-slate-100 border border-dashed border-slate-300" />
                    {!isAge4 && slotWord && (
                      <span className="mt-1.5 text-xs font-extrabold text-slate-500">
                        {slotWord}
                      </span>
                    )}
                  </div>
                )}

                <span className="h-1" aria-hidden="true" />
              </div>
            );
          })}
        </div>
      )}

      {/* Tactile Draggable + Tap-to-Place Picture Cards */}
      <div className="bg-white/90 rounded-3xl border-2 border-slate-200/90 p-4">
        <div className="flex flex-wrap items-center justify-center gap-3.5">
          {shuffledDraggables.map((itemId) => {
            if (placedItemSet.has(itemId)) return null;
            const item = describeItemVisual(itemId, themeId, languageTag);
            const isSelected = selectedItemId === itemId;
            const isBeingDragged = activeDrag?.itemId === itemId;
            const isCardSpotlighted =
              retryCount >= 2 && !completed && activeHintCardId === itemId;

          return (
            <div
              key={itemId}
              role="button"
              tabIndex={0}
              aria-label={item.spokenWord}
              data-testid={`draggable-card-${itemId}`}
              data-spotlight={isCardSpotlighted ? 'true' : undefined}
              style={{ touchAction: 'none' }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  soundSynth.playTap();
                  void voicePlayer.speak({
                    text: item.spokenWord,
                    languageTag,
                    priority: 'word',
                  });
                  setSelectedItemId((prev) => (prev === itemId ? null : itemId));
                }
              }}
              onPointerDown={(e) => {
                if (disabled || completed) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                pointerStartPosRef.current = { x: e.clientX, y: e.clientY };
                setActiveDrag({
                  itemId,
                  pointerId: e.pointerId,
                  x: e.clientX,
                  y: e.clientY,
                });
              }}
              onPointerMove={(e) => {
                if (!activeDrag || activeDrag.pointerId !== e.pointerId) return;
                setActiveDrag({
                  ...activeDrag,
                  x: e.clientX,
                  y: e.clientY,
                });
                setHoveredZoneId(findDropZoneAtPoint(e.clientX, e.clientY));
              }}
              onPointerUp={(e) => {
                if (!activeDrag || activeDrag.pointerId !== e.pointerId) return;
                const start = pointerStartPosRef.current;
                const moveDist = start
                  ? Math.hypot(e.clientX - start.x, e.clientY - start.y)
                  : 0;
                const hitZone = findDropZoneAtPoint(e.clientX, e.clientY);

                setActiveDrag(null);
                setHoveredZoneId(null);
                pointerStartPosRef.current = null;

                if (hitZone && !placedByZone[hitZone]) {
                  void attemptPlace(itemId, hitZone);
                } else if (moveDist < 14) {
                  soundSynth.playTap();
                  void voicePlayer.speak({
                    text: item.spokenWord,
                    languageTag,
                    priority: 'word',
                  });
                  setSelectedItemId((prev) => (prev === itemId ? null : itemId));
                }
              }}
              onPointerCancel={() => {
                setActiveDrag(null);
                setHoveredZoneId(null);
                pointerStartPosRef.current = null;
              }}
              className={`min-w-[104px] sm:min-w-[124px] min-h-[104px] rounded-3xl px-4 py-3 border-4 shadow-sm flex flex-col items-center justify-center gap-1.5 transition cursor-grab active:cursor-grabbing ${
                isBeingDragged
                  ? 'opacity-45 scale-95 border-amber-400 bg-amber-50'
                  : isSelected
                    ? 'bg-amber-50 border-amber-500 ring-4 ring-amber-200 scale-105'
                    : isCardSpotlighted
                      ? 'bg-amber-50 border-amber-400 ring-4 ring-amber-400 animate-pulse shadow-xl'
                      : 'bg-white border-emerald-300 hover:border-emerald-500'
              }`}
            >
              {item.spritePath ? (
                <img
                  src={item.spritePath}
                  alt=""
                  className={isAge4 ? 'w-16 h-16 object-contain' : 'w-12 h-12 object-contain'}
                />
              ) : (
                <span className={isAge4 ? 'text-5xl' : 'text-4xl'} aria-hidden="true">
                  {item.emoji}
                </span>
              )}
              {!isAge4 && (
                <span className="text-sm font-extrabold text-slate-900 leading-tight">
                  {item.label}
                </span>
              )}
            </div>
          );
          })}
        </div>
      </div>

      {activeDrag && activeDragVisual && (
        <div
          aria-hidden="true"
          className="fixed z-50 pointer-events-none -translate-x-1/2 -translate-y-1/2 rounded-3xl bg-white border-4 border-amber-400 shadow-xl p-3 flex flex-col items-center gap-1"
          style={{ left: activeDrag.x, top: activeDrag.y }}
        >
          <span className="text-4xl">{activeDragVisual.emoji}</span>
          {!isAge4 && (
            <span className="text-xs font-extrabold text-slate-900">{activeDragVisual.label}</span>
          )}
        </div>
      )}
    </div>
  );
};
