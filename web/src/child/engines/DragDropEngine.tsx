import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Plus } from 'lucide-react';
import type { AgeYears, DragDropSpec, LanguageTag, PackScene } from '../../types/contracts';
import { soundSynth } from '../../lib/soundSynth';
import { voicePlayer } from '../../lib/voicePlayer';
import {
  describeItemVisual,
  LANGUAGE_META,
  SEQUENCE_SLOT_WORDS,
  THEME_BY_ID,
} from '../curriculumMeta';
import { HandHintOverlay } from '../HandHintOverlay';

export interface DragDropEngineProps {
  scene: PackScene;
  themeId?: string | null;
  ageYears?: AgeYears;
  languageTag?: LanguageTag;
  disabled?: boolean;
  onGentleRetry: (cue: string) => void;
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
  const [completed, setCompleted] = useState(false);

  const zoneRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const pointerStartPosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setPlacedByZone({});
    setSelectedItemId(null);
    setActiveDrag(null);
    setHoveredZoneId(null);
    setRetryCount(0);
    setCompleted(false);
  }, [scene.scene_id]);

  const placedItemSet = useMemo(() => new Set(Object.values(placedByZone)), [placedByZone]);

  const findDropZoneAtPoint = (clientX: number, clientY: number): string | null => {
    for (const zoneId of zoneIds) {
      const el = zoneRefs.current[zoneId];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      const pad = 20;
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

  const attemptPlace = (itemId: string, targetZoneId: string) => {
    if (disabled || completed) return;
    const expectedZone = spec.drop_zone_map[itemId];
    const vis = describeItemVisual(itemId, themeId, languageTag);

    if (expectedZone === targetZoneId) {
      navigator.vibrate?.(20);
      soundSynth.playSuccess();
      void voicePlayer.speak({ text: vis.spokenWord, languageTag });

      const nextPlaced = { ...placedByZone, [targetZoneId]: itemId };
      setPlacedByZone(nextPlaced);
      setSelectedItemId(null);

      const allSatisfied = Object.entries(spec.drop_zone_map).every(
        ([reqItem, reqZone]) => nextPlaced[reqZone] === reqItem,
      );
      if (allSatisfied) {
        setCompleted(true);
        void voicePlayer.speak({ text: langMeta.praiseWord, languageTag });
        window.setTimeout(() => {
          onComplete();
        }, 700);
      }
    } else {
      navigator.vibrate?.(15);
      setRetryCount((c) => c + 1);
      soundSynth.playGentleRetry();
      onGentleRetry('');
    }
  };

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

            {/* Pulsing Plus Connector */}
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

              return (
                <div
                  key={zoneId}
                  ref={(el) => {
                    zoneRefs.current[zoneId] = el;
                  }}
                  data-testid={`drop-zone-${zoneId}`}
                  onClick={() => {
                    if (selectedItemId && !placedId) {
                      attemptPlace(selectedItemId, zoneId);
                    }
                  }}
                  className={`w-36 sm:w-44 h-34 rounded-3xl p-3 border-4 transition flex flex-col items-center justify-center text-center cursor-pointer ${
                    placedItem
                      ? 'bg-emerald-50 border-emerald-500 shadow-md'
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
                    <span className="text-4xl opacity-45" aria-hidden="true">
                      ✨
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {completed && (
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              className="mt-4 flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 text-white px-4 py-2.5 font-extrabold text-base shadow-md"
            >
              <Check className="w-5 h-5 stroke-[3]" />
              <span>🌟 {langMeta.praiseWord}!</span>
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
            const slotWordMap = SEQUENCE_SLOT_WORDS[idx];
            const slotWord = slotWordMap ? slotWordMap[languageTag] : undefined;

            return (
              <div
                key={zoneId}
                ref={(el) => {
                  zoneRefs.current[zoneId] = el;
                }}
                data-testid={`drop-zone-${zoneId}`}
                onClick={() => {
                  if (selectedItemId && !placedId) {
                    attemptPlace(selectedItemId, zoneId);
                  } else if (slotWord) {
                    soundSynth.playTap();
                    void voicePlayer.speak({ text: slotWord, languageTag });
                  }
                }}
                className={`min-h-[128px] sm:min-h-[142px] rounded-3xl p-3 border-4 transition flex flex-col items-center justify-between text-center cursor-pointer ${
                  placedItem
                    ? 'bg-emerald-50 border-emerald-500 shadow-sm'
                    : isHighlighted
                      ? 'bg-amber-50/90 border-amber-400 border-dashed scale-[1.02]'
                      : 'bg-white/90 border-slate-300 border-dashed'
                }`}
              >
                {/* Visual Dots (1 • 2 • 3) */}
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

      {/* Tactile Draggable + Tap-to-Place Picture Cards (Zero instruction text!) */}
      <div className="bg-white/90 rounded-3xl border-2 border-slate-200/90 p-4">
        <div className="flex flex-wrap items-center justify-center gap-3.5">
          {shuffledDraggables.map((itemId) => {
            if (placedItemSet.has(itemId)) return null;
            const item = describeItemVisual(itemId, themeId, languageTag);
            const isSelected = selectedItemId === itemId;
            const isBeingDragged = activeDrag?.itemId === itemId;

            return (
              <div
                key={itemId}
                role="button"
                tabIndex={0}
                aria-label={item.spokenWord}
                data-testid={`draggable-card-${itemId}`}
                style={{ touchAction: 'none' }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    soundSynth.playTap();
                    void voicePlayer.speak({ text: item.spokenWord, languageTag });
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
                    attemptPlace(itemId, hitZone);
                  } else if (moveDist < 14) {
                    soundSynth.playTap();
                    void voicePlayer.speak({ text: item.spokenWord, languageTag });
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

      {/* Floating Pointer Ghost Card while Dragging */}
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
