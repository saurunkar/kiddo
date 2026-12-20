import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import type { AgeYears, LanguageTag, PackScene, SortSpec } from '../../types/contracts';
import { soundSynth } from '../../lib/soundSynth';
import { voicePlayer } from '../../lib/voicePlayer';
import {
  describeBucketVisual,
  describeItemVisual,
  type ChildMistakeReaction,
} from '../curriculumMeta';
import { HandHintOverlay } from '../HandHintOverlay';

export interface SortEngineProps {
  scene: PackScene;
  themeId?: string | null;
  ageYears?: AgeYears;
  languageTag?: LanguageTag;
  disabled?: boolean;
  onChildReaction?: (reaction: ChildMistakeReaction) => void;
  onGentleRetry?: (cue: string) => void;
  onComplete: () => void;
}

const BASKET_HITBOX_PADDING_PX = 34;

export const SortEngine: React.FC<SortEngineProps> = ({
  scene,
  themeId,
  ageYears = 5,
  languageTag = 'en-IN',
  disabled = false,
  onChildReaction,
  onGentleRetry,
  onComplete,
}) => {
  const spec: SortSpec = useMemo(() => {
    if (scene.interaction_spec && scene.interaction_spec.kind === 'sort') {
      return scene.interaction_spec;
    }
    return {
      kind: 'sort',
      buckets: ['yellow', 'green'],
      item_bucket_map: {
        mango: 'yellow',
        banana: 'yellow',
        guava: 'green',
        grapes: 'green',
      },
    };
  }, [scene.interaction_spec]);

  const allItems = useMemo(() => Object.keys(spec.item_bucket_map), [spec.item_bucket_map]);
  const isAge4 = ageYears === 4;

  const [sortedItems, setSortedItems] = useState<Record<string, string>>({});
  const [selectedItem, setSelectedItem] = useState<string | null>(null);
  const [dragging, setDragging] = useState<{
    item: string;
    x: number;
    y: number;
    pointerId: number;
  } | null>(null);
  const [hoveredBucket, setHoveredBucket] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [completed, setCompleted] = useState(false);

  const bucketRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const startPointRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setSortedItems({});
    setSelectedItem(null);
    setDragging(null);
    setHoveredBucket(null);
    setRetryCount(0);
    setCompleted(false);
  }, [scene.scene_id]);

  const findBucketAt = (clientX: number, clientY: number): string | null => {
    for (const bucketId of spec.buckets) {
      const el = bucketRefs.current[bucketId];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (
        clientX >= rect.left - BASKET_HITBOX_PADDING_PX &&
        clientX <= rect.right + BASKET_HITBOX_PADDING_PX &&
        clientY >= rect.top - BASKET_HITBOX_PADDING_PX &&
        clientY <= rect.bottom + BASKET_HITBOX_PADDING_PX
      ) {
        return bucketId;
      }
    }
    return null;
  };

  const trySortIntoBucket = async (itemId: string, bucketId: string) => {
    if (disabled || completed) return;
    const correctBucket = spec.item_bucket_map[itemId];
    const bucketMeta = describeBucketVisual(bucketId, languageTag);

    if (correctBucket === bucketId) {
      navigator.vibrate?.(20);
      const next = { ...sortedItems, [itemId]: bucketId };
      const countIdx = Object.keys(next).length - 1;
      soundSynth.playCountNote(countIdx);

      setSortedItems(next);
      setSelectedItem(null);

      const allSorted = allItems.every((id) => Boolean(next[id]));
      if (allSorted) {
        setCompleted(true);
        const speakDone = voicePlayer.speak({
          text: bucketMeta.spokenWord,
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
          text: bucketMeta.spokenWord,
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

      const itemVis = describeItemVisual(itemId, themeId, languageTag);
      const correctBucketVis = describeBucketVisual(correctBucket, languageTag);
      if (onChildReaction) {
        onChildReaction({
          kind: 'wrong_bucket',
          attempt,
          touchedWord: itemVis.spokenWord,
          expectedWord: correctBucketVis.spokenWord,
        });
      } else {
        onGentleRetry?.('');
      }
    }
  };

  const remainingItems = allItems.filter((id) => !sortedItems[id]);
  const activeHintItemId = selectedItem ?? dragging?.item ?? remainingItems[0] ?? null;
  const spotlightBucketId =
    retryCount >= 2 && activeHintItemId && !completed
      ? spec.item_bucket_map[activeHintItemId]
      : null;

  const dragVisual = dragging
    ? describeItemVisual(dragging.item, themeId, languageTag)
    : null;

  return (
    <div
      data-testid="sort-engine"
      className="relative w-full flex flex-col gap-4 select-none"
      style={{ touchAction: 'none' }}
    >
      <HandHintOverlay mode="drag" sceneKey={scene.scene_id} retrySignal={retryCount} />

      {/* Color-Matched Picture Baskets */}
      <div
        className={`grid gap-4 ${
          spec.buckets.length >= 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2'
        }`}
      >
        {spec.buckets.map((bucketId) => {
          const bMeta = describeBucketVisual(bucketId, languageTag);
          const itemsInBucket = allItems.filter((id) => sortedItems[id] === bucketId);
          const isHovered = hoveredBucket === bucketId;
          const isSpotlighted = spotlightBucketId === bucketId;
          const isReadyTarget = isHovered || Boolean(selectedItem);

          return (
            <motion.div
              key={bucketId}
              ref={(el) => {
                bucketRefs.current[bucketId] = el;
              }}
              data-testid={`sort-basket-${bucketId}`}
              data-spotlight={isSpotlighted ? 'true' : undefined}
              animate={
                isHovered
                  ? { scale: 1.07, y: -6 }
                  : isSpotlighted
                    ? { scale: [1, 1.04, 1], y: 0 }
                    : { scale: 1, y: 0 }
              }
              transition={
                isSpotlighted && !isHovered
                  ? { duration: 1.0, repeat: Infinity, ease: 'easeInOut' }
                  : { type: 'spring', stiffness: 340, damping: 18 }
              }
              onClick={() => {
                if (selectedItem) {
                  void trySortIntoBucket(selectedItem, bucketId);
                } else {
                  soundSynth.playTap();
                  void voicePlayer.speak({
                    text: bMeta.spokenWord,
                    languageTag,
                    priority: 'word',
                  });
                }
              }}
              className={`min-h-[156px] rounded-3xl p-4 border-4 shadow-sm flex flex-col items-center justify-between transition cursor-pointer ${
                isSpotlighted
                  ? 'ring-4 ring-amber-400 animate-pulse shadow-xl'
                  : isReadyTarget
                    ? 'ring-4 ring-amber-200/80'
                    : ''
              }`}
              style={{
                backgroundColor: bMeta.bgTint,
                borderColor: isSpotlighted ? '#FFB300' : bMeta.borderHex,
              }}
            >
              <div className="flex flex-col items-center">
                <span className={isAge4 ? 'text-5xl' : 'text-4xl'} aria-hidden="true">
                  {bMeta.emoji}
                </span>
                {!isAge4 && (
                  <h3
                    className="mt-1 text-base sm:text-lg font-extrabold leading-tight"
                    style={{ color: bMeta.textHex }}
                  >
                    {bMeta.label}
                  </h3>
                )}
              </div>

              <div className="mt-2 w-full min-h-[56px] rounded-2xl bg-white/85 border border-white p-2 flex flex-wrap items-center justify-center gap-2">
                {itemsInBucket.map((itemId) => {
                  const vis = describeItemVisual(itemId, themeId, languageTag);
                  return (
                    <motion.span
                      key={itemId}
                      initial={{ scale: 0.4, y: -12 }}
                      animate={{ scale: 1, y: 0 }}
                      transition={{ type: 'spring', stiffness: 360, damping: 18 }}
                      className="inline-flex items-center gap-1 rounded-full bg-white border-2 border-emerald-300 px-2.5 py-1 text-xl shadow-2xs"
                    >
                      <span>{vis.emoji}</span>
                      {!isAge4 && (
                        <span className="text-xs font-extrabold text-slate-800">
                          {vis.label}
                        </span>
                      )}
                    </motion.span>
                  );
                })}
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Unsorted Picture Items Tray */}
      <div className="bg-white/95 rounded-3xl border-2 border-slate-200 p-4">
        <div className="flex flex-wrap items-center justify-center gap-3.5 min-h-[88px]">
          {remainingItems.map((itemId) => {
            const vis = describeItemVisual(itemId, themeId, languageTag);
            const isSelected = selectedItem === itemId;
            const isDragged = dragging?.item === itemId;

            return (
              <motion.div
                key={itemId}
                layout
                role="button"
                tabIndex={0}
                aria-label={vis.spokenWord}
                data-testid={`sort-item-${itemId}`}
                style={{ touchAction: 'none' }}
                transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    soundSynth.playTap();
                    void voicePlayer.speak({
                      text: vis.spokenWord,
                      languageTag,
                      priority: 'word',
                    });
                    setSelectedItem((prev) => (prev === itemId ? null : itemId));
                  }
                }}
                onPointerDown={(e) => {
                  if (disabled || completed) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  startPointRef.current = { x: e.clientX, y: e.clientY };
                  setDragging({
                    item: itemId,
                    x: e.clientX,
                    y: e.clientY,
                    pointerId: e.pointerId,
                  });
                }}
                onPointerMove={(e) => {
                  if (!dragging || dragging.pointerId !== e.pointerId) return;
                  setDragging({ ...dragging, x: e.clientX, y: e.clientY });
                  setHoveredBucket(findBucketAt(e.clientX, e.clientY));
                }}
                onPointerUp={(e) => {
                  if (!dragging || dragging.pointerId !== e.pointerId) return;
                  const start = startPointRef.current;
                  const dist = start ? Math.hypot(e.clientX - start.x, e.clientY - start.y) : 0;
                  const targetBucket = findBucketAt(e.clientX, e.clientY);

                  setDragging(null);
                  setHoveredBucket(null);
                  startPointRef.current = null;

                  if (targetBucket) {
                    void trySortIntoBucket(itemId, targetBucket);
                  } else if (dist < 14) {
                    soundSynth.playTap();
                    void voicePlayer.speak({
                      text: vis.spokenWord,
                      languageTag,
                      priority: 'word',
                    });
                    setSelectedItem((prev) => (prev === itemId ? null : itemId));
                  }
                }}
                onPointerCancel={() => {
                  setDragging(null);
                  setHoveredBucket(null);
                  startPointRef.current = null;
                }}
                className={`min-w-[100px] min-h-[100px] rounded-3xl px-4 py-3 border-4 shadow-sm flex flex-col items-center justify-center gap-1.5 cursor-grab active:cursor-grabbing ${
                  isDragged
                    ? 'opacity-40 scale-95 bg-amber-50 border-amber-400'
                    : isSelected
                      ? 'bg-amber-50 border-amber-500 ring-4 ring-amber-200 scale-105'
                      : 'bg-white border-sky-300 hover:border-emerald-400'
                }`}
              >
                {vis.spritePath ? (
                  <img
                    src={vis.spritePath}
                    alt=""
                    className={isAge4 ? 'w-15 h-15 object-contain' : 'w-11 h-11 object-contain'}
                  />
                ) : (
                  <span className={isAge4 ? 'text-5xl' : 'text-4xl'} aria-hidden="true">
                    {vis.emoji}
                  </span>
                )}
                {!isAge4 && (
                  <span className="text-sm font-extrabold text-slate-900 leading-tight">
                    {vis.label}
                  </span>
                )}
              </motion.div>
            );
          })}
        </div>
      </div>

      {dragging && dragVisual && (
        <div
          aria-hidden="true"
          className="fixed z-50 pointer-events-none -translate-x-1/2 -translate-y-1/2 rounded-3xl bg-white border-4 border-amber-400 shadow-xl p-3 flex flex-col items-center gap-1"
          style={{ left: dragging.x, top: dragging.y }}
        >
          <span className="text-4xl">{dragVisual.emoji}</span>
          {!isAge4 && (
            <span className="text-xs font-extrabold text-slate-900">{dragVisual.label}</span>
          )}
        </div>
      )}
    </div>
  );
};
