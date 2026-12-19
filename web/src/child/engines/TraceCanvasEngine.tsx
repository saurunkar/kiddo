import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Eraser, Sparkles } from 'lucide-react';
import type { PackScene, TraceSpec } from '../../types/contracts';
import { soundSynth } from '../../lib/soundSynth';

export interface TraceCanvasEngineProps {
  scene: PackScene;
  disabled?: boolean;
  onGentleRetry: (cue: string) => void;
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

/**
 * Parses M / L / C commands from factory.py _GLYPH_STROKES (in 0..160 x 0..200 space)
 * into polylines and evenly sampled waypoints.
 */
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

  // Sample dense waypoints every ~10 units in 160x200 glyph space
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
  disabled = false,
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
      gentle_retry_cue: 'Follow the glowing dot with your finger!',
    };
  }, [scene.interaction_spec]);

  const parsed = useMemo(() => parseSvgStrokes(spec.stroke_path_svg), [spec.stroke_path_svg]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const userStrokesRef = useRef<Point2D[][]>([]);
  const activeStrokeRef = useRef<Point2D[] | null>(null);
  const coveredSetRef = useRef<Set<number>>(new Set());
  const sparklesRef = useRef<SparkleParticle[]>([]);
  const completedRef = useRef<boolean>(false);

  const [coveragePct, setCoveragePct] = useState(0);
  const [completed, setCompleted] = useState(false);

  const CANVAS_W = 320;
  const CANVAS_H = 300;

  const mapGlyphPt = useCallback((pt: Point2D): Point2D => {
    // Glyph coordinates live in [0..160] x [0..200] -> center nicely in 320x300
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
    setCoveragePct(0);
    setCompleted(false);
  }, []);

  useEffect(() => {
    resetTrace();
  }, [scene.scene_id, resetTrace]);

  // Animation loop rendering glowing stroke guide + user finger ink + sparkle trail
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

          // 1. Cozy lined paper backdrop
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

          // 2. Glowing outer guide track
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.strokeStyle = completedRef.current ? '#A5D6A7' : '#FFE082';
          ctx.lineWidth = 26;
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

          // 3. Dashed inner center guide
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

          // 4. Covered waypoint dots & glowing next-target dot
          let nextUncoveredIdx = -1;
          for (let i = 0; i < canvasWaypoints.length; i++) {
            if (!coveredSetRef.current.has(i)) {
              nextUncoveredIdx = i;
              break;
            }
          }

          if (nextUncoveredIdx >= 0 && !completedRef.current) {
            const target = canvasWaypoints[nextUncoveredIdx];
            const pulse = 9 + Math.sin(timeMs / 180) * 3;
            ctx.save();
            ctx.beginPath();
            ctx.arc(target.x, target.y, pulse + 5, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(78, 205, 196, 0.28)';
            ctx.fill();

            ctx.beginPath();
            ctx.arc(target.x, target.y, 9, 0, Math.PI * 2);
            ctx.fillStyle = '#00897B';
            ctx.fill();
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = '#FFFFFF';
            ctx.stroke();
            ctx.restore();
          }

          // 5. Child's drawn strokes
          ctx.save();
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.lineWidth = 14;
          ctx.strokeStyle = completedRef.current ? '#2E7D32' : '#26A69A';
          for (const stroke of userStrokesRef.current) {
            if (stroke.length === 1) {
              ctx.beginPath();
              ctx.arc(stroke[0].x, stroke[0].y, 7, 0, Math.PI * 2);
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

          // 6. Finger Sparkle Trail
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
  }, [canvasPolylines, canvasWaypoints]);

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
    const tol = Math.max(26, (spec.tolerance_px ?? 28) * 1.25);
    let newlyCovered = false;

    for (let i = 0; i < canvasWaypoints.length; i++) {
      if (coveredSetRef.current.has(i)) continue;
      const wp = canvasWaypoints[i];
      if (Math.hypot(pt.x - wp.x, pt.y - wp.y) <= tol) {
        coveredSetRef.current.add(i);
        newlyCovered = true;
      }
    }

    if (newlyCovered && canvasWaypoints.length > 0) {
      const ratio = coveredSetRef.current.size / canvasWaypoints.length;
      const pct = Math.min(100, Math.round(ratio * 100));
      setCoveragePct(pct);

      if (ratio >= 0.8 && !completedRef.current) {
        completedRef.current = true;
        setCoveragePct(100);
        setCompleted(true);
        navigator.vibrate?.(25);
        soundSynth.playSuccess();
        spawnSparklesAt(pt, 18);
        window.setTimeout(() => {
          onComplete();
        }, 650);
      }
    }
  };

  return (
    <div data-testid="trace-canvas-engine" className="w-full flex flex-col items-center gap-3 select-none">
      {/* Top Glyph & Waypoint Coverage Bar */}
      <div className="w-full max-w-md flex items-center justify-between gap-2 bg-white/95 rounded-2xl border border-emerald-200 px-4 py-2 shadow-2xs">
        <div className="flex items-center gap-2">
          <span className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center text-lg font-extrabold text-amber-950">
            {spec.glyph}
          </span>
          <div className="text-left">
            <p className="text-xs font-extrabold text-slate-800">
              Trace &ldquo;{spec.glyph}&rdquo; with Sparkles
            </p>
            <p className="text-[11px] font-semibold text-slate-500">
              उंगली से चमकीली रेखा पर चलाओ
            </p>
          </div>
        </div>

        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-extrabold text-emerald-800">
          {completed ? (
            <>
              <Check className="w-3.5 h-3.5 stroke-[3]" /> 100%
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5 text-amber-500" /> {coveragePct}%
            </>
          )}
        </span>
      </div>

      {/* Tactile HTML5 Trace Canvas (touch-action: none) */}
      <div className="relative rounded-3xl border-4 border-amber-300 bg-[#FFFDF7] shadow-md overflow-hidden">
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
            if (!activeStrokeRef.current) return;
            activeStrokeRef.current = null;
            if (!completedRef.current && coveragePct < 35) {
              soundSynth.playGentleRetry();
              onGentleRetry(
                spec.gentle_retry_cue ?? 'Follow the glowing teal dot gently along the golden line!',
              );
            }
          }}
          onPointerCancel={() => {
            activeStrokeRef.current = null;
          }}
          className="block cursor-crosshair"
        />
      </div>

      {/* Clear & Retry Button */}
      <button
        type="button"
        onClick={() => {
          soundSynth.playTap();
          resetTrace();
        }}
        className="inline-flex items-center gap-1.5 rounded-full bg-white border-2 border-slate-200 hover:border-amber-300 px-4 py-2 text-xs font-extrabold text-slate-700 shadow-2xs active:scale-95 transition cursor-pointer"
      >
        <Eraser className="w-4 h-4 text-amber-600" />
        <span>Clear Slate • फिर से लिखो</span>
      </button>
    </div>
  );
};
