import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Eraser, Sparkles } from 'lucide-react';
import type { AgeYears, LanguageTag, PackScene, TraceSpec } from '../../types/contracts';
import { soundSynth } from '../../lib/soundSynth';
import { voicePlayer } from '../../lib/voicePlayer';
import {
  formatGlyphForLang,
  LANGUAGE_META,
  type ChildMistakeReaction,
} from '../curriculumMeta';
import { HandHintOverlay } from '../HandHintOverlay';

export interface TraceCanvasEngineProps {
  scene: PackScene;
  ageYears?: AgeYears;
  languageTag?: LanguageTag;
  disabled?: boolean;
  onChildReaction?: (reaction: ChildMistakeReaction) => void;
  onGentleRetry?: (cue: string) => void;
  onComplete: () => void;
}

interface Point2D {
  x: number;
  y: number;
}

interface SparkleParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  color: string;
}

const SPARKLE_COLORS = ['#FFB300', '#4ECDC4', '#EC407A', '#66BB6A', '#42A5F5'];
const INDIC_SCRIPT_TAGS: ReadonlySet<LanguageTag> = new Set([
  'mr-IN',
  'hi-IN',
  'ta-IN',
  'te-IN',
]);

function parseSvgStrokes(pathSvg: string): { polylines: Point2D[][]; waypoints: Point2D[] } {
  const tokens = pathSvg.match(/[MLC]|-?\d+(?:\.\d+)?/gi) ?? [];
  const polylines: Point2D[][] = [];
  let currentLine: Point2D[] = [];
  let cur: Point2D = { x: 80, y: 100 };
  let idx = 0;

  const readNum = (): number => {
    const val = Number.parseFloat(tokens[idx] ?? '0');
    idx += 1;
    return Number.isFinite(val) ? val : 0;
  };

  while (idx < tokens.length) {
    const cmd = tokens[idx].toUpperCase();
    if (cmd === 'M') {
      idx += 1;
      if (currentLine.length > 1) {
        polylines.push(currentLine);
      }
      cur = { x: readNum(), y: readNum() };
      currentLine = [cur];
    } else if (cmd === 'L') {
      idx += 1;
      const nextPt = { x: readNum(), y: readNum() };
      currentLine.push(nextPt);
      cur = nextPt;
    } else if (cmd === 'C') {
      idx += 1;
      const x1 = readNum();
      const y1 = readNum();
      const x2 = readNum();
      const y2 = readNum();
      const x3 = readNum();
      const y3 = readNum();
      const steps = 14;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const mt = 1 - t;
        const bx =
          mt * mt * mt * cur.x +
          3 * mt * mt * t * x1 +
          3 * mt * t * t * x2 +
          t * t * t * x3;
        const by =
          mt * mt * mt * cur.y +
          3 * mt * mt * t * y1 +
          3 * mt * t * t * y2 +
          t * t * t * y3;
        currentLine.push({ x: bx, y: by });
      }
      cur = { x: x3, y: y3 };
    } else {
      idx += 1;
    }
  }

  if (currentLine.length > 1) {
    polylines.push(currentLine);
  }

  if (polylines.length === 0) {
    const fallback: Point2D[] = [];
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      fallback.push({ x: 80 + Math.cos(a) * 44, y: 100 + Math.sin(a) * 52 });
    }
    polylines.push(fallback);
  }

  const waypoints: Point2D[] = [];
  for (const line of polylines) {
    if (line.length === 0) continue;
    waypoints.push(line[0]);
    let accum = 0;
    for (let i = 1; i < line.length; i++) {
      const prev = line[i - 1];
      const pt = line[i];
      const segLen = Math.hypot(pt.x - prev.x, pt.y - prev.y);
      if (segLen < 0.01) continue;
      let d = 10 - accum;
      while (d <= segLen) {
        const ratio = d / segLen;
        waypoints.push({
          x: prev.x + (pt.x - prev.x) * ratio,
          y: prev.y + (pt.y - prev.y) * ratio,
        });
        d += 10;
      }
      accum = (accum + segLen) % 10;
    }
    waypoints.push(line[line.length - 1]);
  }

  return { polylines, waypoints };
}

export const TraceCanvasEngine: React.FC<TraceCanvasEngineProps> = ({
  scene,
  ageYears = 5,
  languageTag = 'en-IN',
  disabled = false,
  onChildReaction,
  onGentleRetry,
  onComplete,
}) => {
  const spec: TraceSpec = useMemo(() => {
    if (scene.interaction_spec && scene.interaction_spec.kind === 'trace') {
      return scene.interaction_spec;
    }
    return {
      kind: 'trace',
      glyph: 'M',
      stroke_path_svg: 'M32 160 L32 40 L80 110 L128 40 L128 160',
      tolerance_px: 30,
    };
  }, [scene.interaction_spec]);

  const parsed = useMemo(() => parseSvgStrokes(spec.stroke_path_svg), [spec.stroke_path_svg]);
  const displayGlyph = useMemo(
    () => formatGlyphForLang(spec.glyph, languageTag),
    [spec.glyph, languageTag],
  );
  const showIndicWatermark = INDIC_SCRIPT_TAGS.has(languageTag) || displayGlyph !== spec.glyph;
  const langMeta = LANGUAGE_META[languageTag] ?? LANGUAGE_META['en-IN'];
  const isAge4 = ageYears === 4;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const userStrokesRef = useRef<Point2D[][]>([]);
  const activeStrokeRef = useRef<Point2D[] | null>(null);
  const coveredSetRef = useRef<Set<number>>(new Set());
  const sparklesRef = useRef<SparkleParticle[]>([]);
  const completedRef = useRef<boolean>(false);

  // Multi-stroke tracking refs (lifting finger between strokes NEVER fires false error!)
  const strokeMinDistRef = useRef<number>(Infinity);
  const strokeAddedWaypointsRef = useRef<number>(0);
  const offPathStrokeCountRef = useRef<number>(0);
  const lastMilestoneRef = useRef<number>(0);

  const [coveragePct, setCoveragePct] = useState(0);
  const [retryCount, setRetryCount] = useState(0);
  const [completed, setCompleted] = useState(false);

  const CANVAS_W = 320;
  const CANVAS_H = 300;

  const mapGlyphPt = useCallback((pt: Point2D): Point2D => {
    const scale = 1.35;
    const offsetX = (CANVAS_W - 160 * scale) / 2;
    const offsetY = (CANVAS_H - 200 * scale) / 2;
    return {
      x: offsetX + pt.x * scale,
      y: offsetY + pt.y * scale,
    };
  }, []);

  const canvasWaypoints = useMemo(
    () => parsed.waypoints.map((pt) => mapGlyphPt(pt)),
    [parsed.waypoints, mapGlyphPt],
  );

  const canvasPolylines = useMemo(
    () => parsed.polylines.map((line) => line.map((pt) => mapGlyphPt(pt))),
    [parsed.polylines, mapGlyphPt],
  );

  const resetTrace = useCallback(() => {
    userStrokesRef.current = [];
    activeStrokeRef.current = null;
    coveredSetRef.current = new Set();
    sparklesRef.current = [];
    completedRef.current = false;
    strokeMinDistRef.current = Infinity;
    strokeAddedWaypointsRef.current = 0;
    offPathStrokeCountRef.current = 0;
    lastMilestoneRef.current = 0;
    setCoveragePct(0);
    setCompleted(false);
  }, []);

  useEffect(() => {
    resetTrace();
    setRetryCount(0);
  }, [scene.scene_id, resetTrace]);

  useEffect(() => {
    let rafId = 0;

    const renderFrame = (timeMs: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = CANVAS_W * dpr;
        const targetH = CANVAS_H * dpr;
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.scale(dpr, dpr);
          ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

          ctx.fillStyle = '#FFFDF7';
          ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

          ctx.strokeStyle = '#E8F5E9';
          ctx.lineWidth = 2;
          for (const rowY of [65, 150, 235]) {
            ctx.beginPath();
            ctx.moveTo(24, rowY);
            ctx.lineTo(CANVAS_W - 24, rowY);
            ctx.stroke();
          }

          // Soft centered Indic script watermark so kids see their real script alongside strokes!
          if (showIndicWatermark && displayGlyph) {
            ctx.save();
            ctx.font = '800 132px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillStyle = 'rgba(251, 140, 0, 0.14)';
            ctx.fillText(displayGlyph, CANVAS_W / 2, CANVAS_H / 2 + 6);
            ctx.restore();
          }

          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.strokeStyle = completedRef.current ? '#A5D6A7' : '#FFE082';
          ctx.lineWidth = 28;
          ctx.shadowColor = completedRef.current ? '#66BB6A' : '#FFB300';
          ctx.shadowBlur = 12;
          for (const line of canvasPolylines) {
            if (line.length < 2) continue;
            ctx.beginPath();
            ctx.moveTo(line[0].x, line[0].y);
            for (let i = 1; i < line.length; i++) {
              ctx.lineTo(line[i].x, line[i].y);
            }
            ctx.stroke();
          }
          ctx.restore();

          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.setLineDash([8, 9]);
          ctx.strokeStyle = '#FB8C00';
          ctx.lineWidth = 3.5;
          for (const line of canvasPolylines) {
            if (line.length < 2) continue;
            ctx.beginPath();
            ctx.moveTo(line[0].x, line[0].y);
            for (let i = 1; i < line.length; i++) {
              ctx.lineTo(line[i].x, line[i].y);
            }
            ctx.stroke();
          }
          ctx.restore();

          let nextUncoveredIdx = -1;
          for (let i = 0; i < canvasWaypoints.length; i++) {
            if (!coveredSetRef.current.has(i)) {
              nextUncoveredIdx = i;
              break;
            }
          }

          if (nextUncoveredIdx >= 0 && !completedRef.current) {
            const target = canvasWaypoints[nextUncoveredIdx];
            const pulse = 10 + Math.sin(timeMs / 180) * 3.5;
            ctx.save();
            ctx.beginPath();
            ctx.arc(target.x, target.y, pulse + 5, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(78, 205, 196, 0.32)';
            ctx.fill();

            ctx.beginPath();
            ctx.arc(target.x, target.y, 9.5, 0, Math.PI * 2);
            ctx.fillStyle = '#00897B';
            ctx.fill();
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = '#FFFFFF';
            ctx.stroke();
            ctx.restore();
          }

          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.lineWidth = 15;
          ctx.strokeStyle = completedRef.current ? '#2E7D32' : '#26A69A';
          for (const stroke of userStrokesRef.current) {
            if (stroke.length === 1) {
              ctx.beginPath();
              ctx.arc(stroke[0].x, stroke[0].y, 7.5, 0, Math.PI * 2);
              ctx.fillStyle = '#26A69A';
              ctx.fill();
            } else if (stroke.length > 1) {
              ctx.beginPath();
              ctx.moveTo(stroke[0].x, stroke[0].y);
              for (let i = 1; i < stroke.length; i++) {
                ctx.lineTo(stroke[i].x, stroke[i].y);
              }
              ctx.stroke();
            }
          }
          ctx.restore();

          const nextSparkles: SparkleParticle[] = [];
          for (const sp of sparklesRef.current) {
            const nx = sp.x + sp.vx;
            const ny = sp.y + sp.vy;
            const nAlpha = sp.alpha - 0.032;
            if (nAlpha > 0.02) {
              nextSparkles.push({ ...sp, x: nx, y: ny, alpha: nAlpha });
              ctx.save();
              ctx.globalAlpha = nAlpha;
              ctx.fillStyle = sp.color;
              ctx.translate(nx, ny);
              ctx.beginPath();
              for (let p = 0; p < 4; p++) {
                ctx.rotate(Math.PI / 2);
                ctx.moveTo(0, 0);
                ctx.lineTo(sp.size * 0.35, sp.size * 0.35);
                ctx.lineTo(0, sp.size);
                ctx.lineTo(-sp.size * 0.35, sp.size * 0.35);
              }
              ctx.closePath();
              ctx.fill();
              ctx.restore();
            }
          }
          sparklesRef.current = nextSparkles;

          ctx.restore();
        }
      }
      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [canvasPolylines, canvasWaypoints, displayGlyph, showIndicWatermark]);

  const getLocalCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point2D => {
    const rect = e.currentTarget.getBoundingClientRect();
    const scaleX = CANVAS_W / Math.max(1, rect.width);
    const scaleY = CANVAS_H / Math.max(1, rect.height);
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const spawnSparklesAt = (pt: Point2D, count = 3) => {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.6 + Math.random() * 1.6;
      sparklesRef.current.push({
        x: pt.x + (Math.random() - 0.5) * 8,
        y: pt.y + (Math.random() - 0.5) * 8,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 0.4,
        size: 5 + Math.random() * 5,
        alpha: 1,
        color: SPARKLE_COLORS[Math.floor(Math.random() * SPARKLE_COLORS.length)],
      });
    }
    if (sparklesRef.current.length > 90) {
      sparklesRef.current = sparklesRef.current.slice(-90);
    }
  };

  const evaluateWaypointCoverage = (pt: Point2D) => {
    if (completedRef.current) return;
    const tol = Math.max(28, (spec.tolerance_px ?? 28) * 1.3);
    let newlyCovered = 0;
    let nearestDist = Infinity;

    for (let i = 0; i < canvasWaypoints.length; i++) {
      const wp = canvasWaypoints[i];
      const d = Math.hypot(pt.x - wp.x, pt.y - wp.y);
      if (d < nearestDist) {
        nearestDist = d;
      }
      if (!coveredSetRef.current.has(i) && d <= tol) {
        coveredSetRef.current.add(i);
        newlyCovered += 1;
      }
    }

    if (nearestDist < strokeMinDistRef.current) {
      strokeMinDistRef.current = nearestDist;
    }

    if (newlyCovered > 0 && canvasWaypoints.length > 0) {
      strokeAddedWaypointsRef.current += newlyCovered;
      offPathStrokeCountRef.current = 0;

      const ratio = coveredSetRef.current.size / canvasWaypoints.length;
      const pct = Math.min(100, Math.round(ratio * 100));
      setCoveragePct(pct);

      const milestone = Math.min(5, Math.floor(pct / 20));
      if (milestone > lastMilestoneRef.current && ratio < 0.8) {
        lastMilestoneRef.current = milestone;
        soundSynth.playCountNote(milestone - 1);
      }

      if (ratio >= 0.8 && !completedRef.current) {
        completedRef.current = true;
        lastMilestoneRef.current = 5;
        setCoveragePct(100);
        setCompleted(true);
        navigator.vibrate?.(25);
        soundSynth.playCountNote(4);
        spawnSparklesAt(pt, 20);
        window.setTimeout(() => {
          onComplete();
        }, 320);
      }
    }
  };

  return (
    <div
      data-testid="trace-canvas-engine"
      data-indic-watermark={showIndicWatermark ? displayGlyph : undefined}
      className="w-full flex flex-col items-center gap-3 select-none"
    >
      {/* Visual Glyph Badge + Sparkle Progress Meter + Clear Button */}
      <div className="w-full max-w-xs flex items-center justify-between gap-3 bg-white/95 rounded-2xl border border-emerald-200 px-3.5 py-2 shadow-2xs">
        <button
          type="button"
          onClick={() => {
            soundSynth.playTap();
            void voicePlayer.speak({
              text: displayGlyph,
              languageTag,
              priority: 'word',
            });
          }}
          className="w-11 h-11 rounded-xl bg-amber-100 border-2 border-amber-300 flex items-center justify-center text-xl font-extrabold text-amber-950 cursor-pointer"
        >
          {displayGlyph}
        </button>

        <div className="flex-1 flex items-center gap-2">
          <div className="flex-1 h-3.5 rounded-full bg-slate-100 border border-slate-200 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#FFB300] to-[#43A047] transition-all duration-150"
              style={{ width: `${coveragePct}%` }}
            />
          </div>
          {completed ? (
            <Check className="w-5 h-5 text-emerald-600 stroke-[3] shrink-0" />
          ) : (
            <Sparkles className="w-5 h-5 text-amber-500 shrink-0" />
          )}
        </div>

        <button
          type="button"
          aria-label={langMeta.clearWord}
          onClick={() => {
            soundSynth.playTap();
            resetTrace();
          }}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 hover:bg-amber-50 border border-slate-200 px-3 py-2 text-xs font-extrabold text-slate-700 active:scale-95 transition cursor-pointer"
        >
          <Eraser className="w-4 h-4 text-amber-600" />
          {!isAge4 && <span>{langMeta.clearWord}</span>}
        </button>
      </div>

      {/* Tactile HTML5 Trace Canvas + Animated Hand Coach */}
      <div className="relative rounded-3xl border-4 border-amber-300 bg-[#FFFDF7] shadow-md overflow-hidden">
        <HandHintOverlay mode="trace" sceneKey={scene.scene_id} retrySignal={retryCount} />

        <canvas
          ref={canvasRef}
          data-testid="trace-canvas"
          style={{
            width: `${CANVAS_W}px`,
            height: `${CANVAS_H}px`,
            touchAction: 'none',
          }}
          onPointerDown={(e) => {
            if (disabled || completedRef.current) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            const pt = getLocalCanvasPoint(e);
            const stroke = [pt];
            activeStrokeRef.current = stroke;
            userStrokesRef.current.push(stroke);
            strokeMinDistRef.current = Infinity;
            strokeAddedWaypointsRef.current = 0;
            soundSynth.playTap();
            spawnSparklesAt(pt, 4);
            evaluateWaypointCoverage(pt);
          }}
          onPointerMove={(e) => {
            if (!activeStrokeRef.current || disabled || completedRef.current) return;
            const pt = getLocalCanvasPoint(e);
            activeStrokeRef.current.push(pt);
            spawnSparklesAt(pt, 2);
            evaluateWaypointCoverage(pt);
          }}
          onPointerUp={() => {
            const finishedStroke = activeStrokeRef.current;
            activeStrokeRef.current = null;
            if (!finishedStroke || completedRef.current) return;

            // Multi-stroke friendly: ONLY count as off-path if the child drew >=5 pts
            // completely >60px away from every waypoint with 0 new waypoints covered!
            if (
              finishedStroke.length >= 5 &&
              strokeAddedWaypointsRef.current === 0 &&
              strokeMinDistRef.current > 60
            ) {
              offPathStrokeCountRef.current += 1;
              if (offPathStrokeCountRef.current >= 2) {
                offPathStrokeCountRef.current = 0;
                const attempt = retryCount + 1;
                setRetryCount(attempt);
                soundSynth.playGentleRetry();
                if (onChildReaction) {
                  onChildReaction({
                    kind: 'trace_nudge',
                    attempt,
                  });
                } else {
                  onGentleRetry?.('');
                }
              }
            } else if (strokeMinDistRef.current <= 60) {
              offPathStrokeCountRef.current = 0;
            }
          }}
          onPointerCancel={() => {
            activeStrokeRef.current = null;
          }}
          className="block cursor-crosshair"
        />
      </div>
    </div>
  );
};
