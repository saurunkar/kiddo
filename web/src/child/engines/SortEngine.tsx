import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import type { PackScene, SortSpec } from '../../types/contracts';
import { soundSynth } from '../../lib/soundSynth';
import { describeBucketVisual, describeItemVisual } from '../curriculumMeta';

export interface SortEngineProps {
  scene: PackScene;
  themeId?: string | null;
  disabled?: boolean;
  onGentleRetry: (cue: string) => void;
  onComplete: () => void;
}

const BASKET_COLORS = [
  { bg: '#FFF8E1', border: '#FFB300', headerBg: '#FFE082', text: '#BF360C' },
  { bg: '#E8F5E9', border: '#66BB6A', headerBg: '#C8E6C9', text: '#1B5E20' },
  { bg: '#E3F2FD', border: '#42A5F5', headerBg: '#BBDEFB', text: '#0D47A1' },
];

export const SortEngine: React.FC<SortEngineProps> = ({
  scene,
  themeId,
  disabled = false,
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
      gentle_retry_cue: 'Let us look closely at the shape and color together!',
    };
  }, [scene.interaction_spec]);

  const allItems = useMemo(() => Object.keys(spec.item_bucket_map), [spec.item_bucket_map]);

  const [sortedItems, setSortedItems] = useState<Record<string, string>>({});
  const [selectedItem, setSelectedItem] = useState<string | null>(null);
  const [dragging, setDragging] = useState<{ item: string; x: number; y: number; pointerId: number } | null>(null);
  const [hoveredBucket, setHoveredBucket] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);

  const bucketRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const startPointRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setSortedItems({});
    setSelectedItem(null);
    setDragging(null);
    setHoveredBucket(null);
    setCompleted(false);
  }, [scene.scene_id]);

  const findBucketAt = (clientX: number, clientY: number): string | null => {
    for (const bucketId of spec.buckets) {
      const el = bucketRefs.current[bucketId];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (
        clientX >= rect.left - 14 &&
        clientX <= rect.right + 14 &&
        clientY >= rect.top - 14 &&
        clientY <= rect.bottom + 14
      ) {
        return bucketId;
      }
    }
    return null;
  };

  const trySortIntoBucket = (itemId: string, bucketId: string) => {
    if (disabled || completed) return;
    const correctBucket = spec.item_bucket_map[itemId];
    if (correctBucket === bucketId) {
      navigator.vibrate?.(20);
      soundSynth.playSuccess();
      const next = { ...sortedItems, [itemId]: bucketId };
      setSortedItems(next);
      setSelectedItem(null);

      if (allItems.every((id) => Boolean(next[id]))) {
        setCompleted(true);
        window.setTimeout(() => {
          onComplete();
        }, 600);
      }
    } else {
      navigator.vibrate?.(15);
      soundSynth.playGentleRetry();
      onGentleRetry(
        spec.gentle_retry_cue ?? 'Let us look closely at the shape and color together.',
      );
    }
  };

  const remainingItems = allItems.filter((id) => !sortedItems[id]);
  const dragVisual = dragging ? describeItemVisual(dragging.item, themeId) : null;

  return (
    <div
      data-testid="sort-engine"
      className="w-full flex flex-col gap-4 select-none"
      style={{ touchAction: 'none' }}
    >
      {/* Multi-Basket Sorting Row with Spring Animations & Bilingual Labels */}
      <div
        className={`grid gap-4 ${
          spec.buckets.length >= 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'
        }`}
      >
        {spec.buckets.map((bucketId, idx) => {
          const bMeta = describeBucketVisual(bucketId);
          const palette = BASKET_COLORS[idx % BASKET_COLORS.length];
          const itemsInBucket = allItems.filter((id) => sortedItems[id] === bucketId);
          const isReadyTarget = hoveredBucket === bucketId || Boolean(selectedItem);

          return (
            <motion.div
              key={bucketId}
              ref={(el) => {
                bucketRefs.current[bucketId] = el;
              }}
              data-testid={`sort-basket-${bucketId}`}
              animate={{ scale: hoveredBucket === bucketId ? 1.03 : 1 }}
              transition={{ type: 'spring', stiffness: 320, damping: 22 }}
              onClick={() => {
                if (selectedItem) {
                  trySortIntoBucket(selectedItem, bucketId);
                }
              }}
              className={`min-h-[154px] rounded-3xl p-4 border-4 shadow-sm flex flex-col justify-between transition cursor-pointer ${
                isReadyTarget ? 'ring-4 ring-amber-200/80' : ''
              }`}
              style={{
                backgroundColor: palette.bg,
                borderColor: palette.border,
              }}
            >
              {/* Bilingual Basket Label Header */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-10 h-10 rounded-2xl flex items-center justify-center text-xl shadow-2xs"
                    style={{ backgroundColor: palette.headerBg }}
                  >
                    {bMeta.emoji}
                  </span>
                  <div className="text-left">
                    <h3
                      className="text-base font-extrabold leading-tight"
                      style={{ color: palette.text }}
                    >
                      {bMeta.label}
                    </h3>
                    <p className="text-xs font-bold text-slate-700">{bMeta.subLabel}</p>
                  </div>
                </div>

                <span className="rounded-full bg-white/90 px-2.5 py-0.5 text-xs font-extrabold text-slate-700">
                  {itemsInBucket.length}
                </span>
              </div>

              {/* Collected Items inside Basket */}
              <div className="mt-3 min-h-[54px] rounded-2xl bg-white/80 border border-white p-2 flex flex-wrap items-center gap-2">
                {itemsInBucket.length === 0 ? (
                  <span className="text-xs font-semibold text-slate-500 mx-auto">
                    {selectedItem ? 'Tap basket to drop here!' : 'Drop matching pieces here'}
                  </span>
                ) : (
                  itemsInBucket.map((itemId) => {
                    const vis = describeItemVisual(itemId, themeId);
                    return (
                      <motion.span
                        key={itemId}
                        initial={{ scale: 0.4, y: -12 }}
                        animate={{ scale: 1, y: 0 }}
                        transition={{ type: 'spring', stiffness: 360, damping: 18 }}
                        className="inline-flex items-center gap-1.5 rounded-full bg-white border border-emerald-300 px-3 py-1 text-xs font-extrabold text-slate-800 shadow-2xs"
                      >
                        <span>{vis.emoji}</span>
                        <span>{vis.label}</span>
                      </motion.span>
                    );
                  })
                )}
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Unsorted Tactile Items Tray */}
      <div className="bg-white/95 rounded-3xl border-2 border-slate-200 p-4">
        <p className="text-center text-xs font-bold text-slate-600 mb-3">
          {remainingItems.length === 0
            ? '🌟 Shabash! Every basket is neatly sorted!'
            : selectedItem
              ? '👆 Tap the matching basket above!'
              : '🧺 Slide or tap an item below to sort it into a basket'}
        </p>

        <div className="flex flex-wrap items-center justify-center gap-3">
          {remainingItems.map((itemId) => {
            const vis = describeItemVisual(itemId, themeId);
            const isSelected = selectedItem === itemId;
            const isDragged = dragging?.item === itemId;

            return (
              <motion.div
                key={itemId}
                layout
                role="button"
                tabIndex={0}
                data-testid={`sort-item-${itemId}`}
                style={{ touchAction: 'none' }}
                transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    soundSynth.playTap();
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
                    trySortIntoBucket(itemId, targetBucket);
                  } else if (dist < 14) {
                    soundSynth.playTap();
                    setSelectedItem((prev) => (prev === itemId ? null : itemId));
                  }
                }}
                onPointerCancel={() => {
                  setDragging(null);
                  setHoveredBucket(null);
                  startPointRef.current = null;
                }}
                className={`rounded-2xl px-4 py-3 border-3 shadow-sm flex items-center gap-2.5 cursor-grab active:cursor-grabbing ${
                  isDragged
                    ? 'opacity-40 scale-95 bg-amber-50 border-amber-400'
                    : isSelected
                      ? 'bg-amber-50 border-amber-500 ring-4 ring-amber-200 scale-105'
                      : 'bg-white border-sky-300 hover:border-emerald-400'
                }`}
              >
                {vis.spritePath ? (
                  <img src={vis.spritePath} alt="" className="w-8 h-8 object-contain" />
                ) : (
                  <span className="text-2xl">{vis.emoji}</span>
                )}
                <div className="text-left">
                  <p className="text-sm font-extrabold text-slate-900 leading-tight">
                    {vis.label}
                  </p>
                  <p className="text-[11px] font-semibold text-slate-500">
                    {vis.bilingualHint}
                  </p>
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>

      {/* Floating Item Under Finger */}
      {dragging && dragVisual && (
        <div
          aria-hidden="true"
          className="fixed z-50 pointer-events-none -translate-x-1/2 -translate-y-1/2 rounded-full bg-white border-3 border-amber-400 shadow-xl px-4 py-2 flex items-center gap-2"
          style={{ left: dragging.x, top: dragging.y }}
        >
          <span className="text-xl">{dragVisual.emoji}</span>
          <span className="text-sm font-extrabold text-slate-900">{dragVisual.label}</span>
        </div>
      )}
    </div>
  );
};
