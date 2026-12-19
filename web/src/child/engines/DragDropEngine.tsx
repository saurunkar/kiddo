import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Check, Plus, Sparkles } from 'lucide-react';
import type { DragDropSpec, PackScene } from '../../types/contracts';
import { soundSynth } from '../../lib/soundSynth';
import { describeItemVisual, THEME_BY_ID } from '../curriculumMeta';

export interface DragDropEngineProps {
  scene: PackScene;
  themeId?: string | null;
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
      gentle_retry_cue: 'Almost there! Slide or tap a card, then tap its matching spot.',
    };
  }, [scene.interaction_spec]);

  const theme = themeId ? THEME_BY_ID[themeId] : undefined;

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
  const [completed, setCompleted] = useState(false);

  const zoneRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const pointerStartPosRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setPlacedByZone({});
    setSelectedItemId(null);
    setActiveDrag(null);
    setHoveredZoneId(null);
    setCompleted(false);
  }, [scene.scene_id]);

  const placedItemSet = useMemo(() => new Set(Object.values(placedByZone)), [placedByZone]);

  const findDropZoneAtPoint = (clientX: number, clientY: number): string | null => {
    for (const zoneId of zoneIds) {
      const el = zoneRefs.current[zoneId];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      const pad = 18;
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
    if (expectedZone === targetZoneId) {
      navigator.vibrate?.(20);
      soundSynth.playSuccess();
      const nextPlaced = { ...placedByZone, [targetZoneId]: itemId };
      setPlacedByZone(nextPlaced);
      setSelectedItemId(null);

      const allSatisfied = Object.entries(spec.drop_zone_map).every(
        ([reqItem, reqZone]) => nextPlaced[reqZone] === reqItem,
      );
      if (allSatisfied) {
        setCompleted(true);
        window.setTimeout(() => {
          onComplete();
        }, 700);
      }
    } else {
      navigator.vibrate?.(15);
      soundSynth.playGentleRetry();
      onGentleRetry(
        spec.gentle_retry_cue ?? 'Almost there! Let us try sliding or tapping the matching spot.',
      );
    }
  };

  const getZoneLabel = (zoneId: string, idx: number): { title: string; subtitle: string } => {
    if (isCombineLab) {
      return {
        title: 'Vessel ② • Action Spark',
        subtitle: 'क्रिया स्लॉट • Drop or Tap Here',
      };
    }
    if (scene.module === 'story_sequence') {
      const titles = ['1 • First', '2 • Next', '3 • Last'];
      const subs = ['पहले • Pehle', 'फिर • Phir', 'आख़िर • Aakhir'];
      return {
        title: titles[idx] ?? `Step ${idx + 1}`,
        subtitle: subs[idx] ?? 'Story Beat',
      };
    }
    return {
      title: `Mat Spot ${idx + 1}`,
      subtitle: `पैटर्न ${idx + 1} • Drop Here`,
    };
  };

  const activeDragVisual = activeDrag ? describeItemVisual(activeDrag.itemId, themeId) : null;

  return (
    <div
      data-testid="drag-drop-engine"
      className="w-full flex flex-col gap-4 select-none"
      style={{ touchAction: 'none' }}
    >
      {/* Element-Friends Two-Slot Combine Lab OR 3-Panel Sequence Drop Zones */}
      {isCombineLab ? (
        <div className="bg-gradient-to-br from-[#E8F5E9]/85 via-[#FCFDF9] to-[#E0F7FA]/85 rounded-3xl border-2 border-teal-200 p-4 sm:p-5 shadow-xs">
          <div className="text-center mb-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white border border-teal-200 px-3 py-1 text-xs font-extrabold text-teal-900">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              Wonder Combine Lab • दो स्लॉट जोड़ो
            </span>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-5">
            {/* Slot 1: Pre-loaded Theme Object Vessel (element-friends Vessel 1) */}
            <div className="w-full sm:w-48 min-h-[124px] rounded-3xl bg-white border-3 border-emerald-300 p-3.5 flex flex-col items-center justify-center text-center shadow-xs">
              <span className="text-[11px] font-extrabold uppercase text-emerald-800 mb-1">
                Vessel ① • Ready
              </span>
              <img
                src={theme?.spritePath ?? '/catalog/evergreen_v1/sprites/mango.svg'}
                alt={theme?.title ?? 'Theme object'}
                className="w-12 h-12 object-contain mb-1"
              />
              <span className="text-xs font-extrabold text-slate-800">
                {theme?.title ?? 'Wonder Object'}
              </span>
            </div>

            {/* Pulsing Plus / Bond Connector */}
            <motion.div
              animate={{ scale: [1, 1.15, 1] }}
              transition={{ duration: 1.4, repeat: Infinity }}
              className="w-10 h-10 rounded-full bg-amber-100 border-2 border-amber-300 flex items-center justify-center text-amber-800 shrink-0"
            >
              <Plus className="w-5 h-5 stroke-[3]" />
            </motion.div>

            {/* Slot 2: Interactive Drop Zone (Vessel 2) */}
            {zoneIds.map((zoneId, idx) => {
              const placedId = placedByZone[zoneId];
              const placedItem = placedId ? describeItemVisual(placedId, themeId) : null;
              const isHovered = hoveredZoneId === zoneId || Boolean(selectedItemId && !placedId);
              const meta = getZoneLabel(zoneId, idx);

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
                  className={`w-full sm:w-52 min-h-[124px] rounded-3xl p-3.5 border-3 transition flex flex-col items-center justify-center text-center cursor-pointer ${
                    placedItem
                      ? 'bg-emerald-50 border-emerald-500 shadow-md'
                      : isHovered
                        ? 'bg-amber-50 border-amber-400 border-dashed scale-[1.02]'
                        : 'bg-white/90 border-teal-300 border-dashed'
                  }`}
                >
                  {placedItem ? (
                    <>
                      <span className="inline-flex items-center gap-1 text-xs font-extrabold text-emerald-800 mb-1">
                        <Check className="w-4 h-4 stroke-[3]" /> Combined!
                      </span>
                      <span className="text-3xl mb-1">{placedItem.emoji}</span>
                      <span className="text-xs font-extrabold text-slate-900">
                        {placedItem.label}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="text-xs font-extrabold text-teal-900">{meta.title}</span>
                      <span className="text-[11px] font-semibold text-slate-500 mt-1">
                        {selectedItemId ? 'Tap here to place!' : meta.subtitle}
                      </span>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {/* Celebration Effect Banner once Combined */}
          {completed && theme && (
            <motion.div
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              className="mt-4 rounded-2xl bg-emerald-600 text-white px-4 py-3 text-center font-extrabold text-sm shadow-md"
            >
              ⚡ {theme.causeEffectPair[1]}
            </motion.div>
          )}
        </div>
      ) : (
        /* 3-Panel Story Sequence / Pattern Mat Drop Zones */
        <div
          className={`grid gap-3 ${
            zoneIds.length >= 3 ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2'
          }`}
        >
          {zoneIds.map((zoneId, idx) => {
            const placedId = placedByZone[zoneId];
            const placedItem = placedId ? describeItemVisual(placedId, themeId) : null;
            const isHighlighted = hoveredZoneId === zoneId || Boolean(selectedItemId && !placedId);
            const meta = getZoneLabel(zoneId, idx);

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
                className={`min-h-[118px] rounded-3xl p-3.5 border-3 transition flex flex-col items-center justify-center text-center cursor-pointer ${
                  placedItem
                    ? 'bg-emerald-50 border-emerald-500 shadow-sm'
                    : isHighlighted
                      ? 'bg-amber-50/90 border-amber-400 border-dashed scale-[1.01]'
                      : 'bg-white/90 border-slate-300 border-dashed'
                }`}
              >
                <span className="text-xs font-extrabold uppercase tracking-wide text-emerald-900">
                  {meta.title}
                </span>
                {placedItem ? (
                  <motion.div
                    initial={{ scale: 0.85 }}
                    animate={{ scale: 1 }}
                    className="mt-1.5 flex flex-col items-center"
                  >
                    <span className="text-2xl">{placedItem.emoji}</span>
                    <span className="text-xs sm:text-sm font-extrabold text-slate-900 mt-0.5">
                      {placedItem.label}
                    </span>
                  </motion.div>
                ) : (
                  <span className="mt-2 text-xs font-semibold text-slate-500">
                    {selectedItemId ? 'Tap to place card here' : meta.subtitle}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Draggable + Tap-to-Place Card Tray */}
      <div className="bg-white/90 rounded-3xl border-2 border-slate-200/90 p-3.5 sm:p-4">
        <p className="text-center text-xs font-bold text-slate-600 mb-3">
          {selectedItemId
            ? '👆 Now tap a glowing spot above to place your card!'
            : '🖐️ Slide a card to its spot — or tap a card, then tap a spot!'}
        </p>

        <div className="flex flex-wrap items-center justify-center gap-3">
          {shuffledDraggables.map((itemId) => {
            if (placedItemSet.has(itemId)) return null;
            const item = describeItemVisual(itemId, themeId);
            const isSelected = selectedItemId === itemId;
            const isBeingDragged = activeDrag?.itemId === itemId;

            return (
              <div
                key={itemId}
                role="button"
                tabIndex={0}
                data-testid={`draggable-card-${itemId}`}
                style={{ touchAction: 'none' }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    soundSynth.playTap();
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
                    // Tap-to-place fallback!
                    soundSynth.playTap();
                    setSelectedItemId((prev) => (prev === itemId ? null : itemId));
                  }
                }}
                onPointerCancel={() => {
                  setActiveDrag(null);
                  setHoveredZoneId(null);
                  pointerStartPosRef.current = null;
                }}
                className={`min-w-[140px] sm:min-w-[168px] rounded-2xl px-4 py-3 border-3 shadow-sm flex items-center gap-3 transition cursor-grab active:cursor-grabbing ${
                  isBeingDragged
                    ? 'opacity-45 scale-95 border-amber-400 bg-amber-50'
                    : isSelected
                      ? 'bg-amber-50 border-amber-500 ring-4 ring-amber-200 scale-105'
                      : 'bg-white border-emerald-300 hover:border-emerald-500'
                }`}
              >
                {item.spritePath ? (
                  <img src={item.spritePath} alt="" className="w-9 h-9 object-contain shrink-0" />
                ) : (
                  <span className="text-2xl shrink-0">{item.emoji}</span>
                )}
                <div className="text-left">
                  <p className="text-sm font-extrabold text-slate-900 leading-tight">
                    {item.label}
                  </p>
                  <p className="text-[11px] font-semibold text-slate-500">
                    {item.bilingualHint}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Floating Pointer Ghost Card while Dragging */}
      {activeDrag && activeDragVisual && (
        <div
          aria-hidden="true"
          className="fixed z-50 pointer-events-none -translate-x-1/2 -translate-y-1/2 rounded-2xl bg-white border-3 border-amber-400 shadow-xl px-4 py-2.5 flex items-center gap-2.5"
          style={{ left: activeDrag.x, top: activeDrag.y }}
        >
          <span className="text-2xl">{activeDragVisual.emoji}</span>
          <span className="text-sm font-extrabold text-slate-900">{activeDragVisual.label}</span>
        </div>
      )}
    </div>
  );
};
