import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';

export type DesignStyle = 'liquid' | 'frosted' | 'glass' | 'plain';

export interface LiquidOpticsConfig {
  refractionHeight: number;
  refractionAmount: number;
  chromaticAberration: number;
  depthEffect: number;
  blurPx: number;
  specularIntensity: number;
}

export const DEFAULT_LIQUID_OPTICS: LiquidOpticsConfig = {
  refractionHeight: 20,
  refractionAmount: 28,
  chromaticAberration: 0.78,
  depthEffect: 0.16,
  blurPx: 6,
  specularIntensity: 0.92,
};

export interface LiquidThemePalette {
  background: string;
  primary: string;
  secondary: string;
  tertiary: string;
  isLight: boolean;
}

export const DAYLIGHT_PASTEL_PALETTE: LiquidThemePalette = {
  background: '#FCFDF9',
  primary: '#66BB6A',
  secondary: '#FFA726',
  tertiary: '#90CAF9',
  isLight: true,
};

function sdRoundedRect(
  x: number,
  y: number,
  hx: number,
  hy: number,
  r: number
): number {
  const cr = Math.min(Math.max(0, r), hx, hy);
  const qx = Math.abs(x) - hx + cr;
  const qy = Math.abs(y) - hy + cr;
  const outX = Math.max(qx, 0);
  const outY = Math.max(qy, 0);
  return Math.hypot(outX, outY) + Math.min(Math.max(qx, qy), 0) - cr;
}

function gradSdRoundedRect(
  x: number,
  y: number,
  hx: number,
  hy: number,
  r: number
): { x: number; y: number } {
  const cr = Math.min(Math.max(0, r), hx, hy);
  const sx = x >= 0 ? 1 : -1;
  const sy = y >= 0 ? 1 : -1;
  const qx = Math.abs(x) - hx + cr;
  const qy = Math.abs(y) - hy + cr;

  let gx = 0;
  let gy = 0;
  if (qx > 0 || qy > 0) {
    const ox = Math.max(qx, 0);
    const oy = Math.max(qy, 0);
    const len = Math.hypot(ox, oy) || 1;
    gx = (ox / len) * sx;
    gy = (oy / len) * sy;
  } else if (qx > qy) {
    gx = sx;
    gy = 0;
  } else {
    gx = 0;
    gy = sy;
  }
  return { x: gx, y: gy };
}

function circleMap(x: number): number {
  const clamped = Math.min(1, Math.max(0, x));
  return 1 - Math.sqrt(Math.max(0, 1 - clamped * clamped));
}

function computeRefractionVector(
  x: number,
  y: number,
  width: number,
  height: number,
  cornerRadius: number,
  optics: Pick<LiquidOpticsConfig, 'refractionHeight' | 'refractionAmount' | 'depthEffect'>
): { x: number; y: number } {
  const hx = width * 0.5;
  const hy = height * 0.5;
  if (hx <= 0 || hy <= 0 || optics.refractionHeight <= 0 || optics.refractionAmount <= 0) {
    return { x: 0, y: 0 };
  }

  const sd = sdRoundedRect(x, y, hx, hy, cornerRadius);
  if (sd > 0 || -sd >= optics.refractionHeight) {
    return { x: 0, y: 0 };
  }

  const normalizedEdge = 1 - -sd / optics.refractionHeight;
  const d = circleMap(normalizedEdge) * optics.refractionAmount;

  const gradRadius = Math.min(cornerRadius * 1.5, Math.min(hx, hy));
  const grad = gradSdRoundedRect(x, y, hx, hy, gradRadius);

  const centerLen = Math.hypot(x, y);
  const cx = centerLen > 0.0001 ? x / centerLen : 0;
  const cy = centerLen > 0.0001 ? y / centerLen : 0;

  let nx = grad.x + optics.depthEffect * cx;
  let ny = grad.y + optics.depthEffect * cy;
  const nLen = Math.hypot(nx, ny);
  if (nLen > 0.0001) {
    nx /= nLen;
    ny /= nLen;
  }

  return { x: -d * nx, y: -d * ny };
}

function computeChromaticScales(
  baseScale: number,
  chromaticAberration: number
): { red: number; green: number; blue: number } {
  const spread = Math.max(0, chromaticAberration) * 0.14;
  return {
    red: baseScale * (1 + spread),
    green: baseScale,
    blue: baseScale * (1 - spread),
  };
}

const displacementCache = new Map<string, { dataUrl: string; maxScale: number }>();

function generateLiquidDisplacementMap(
  width: number,
  height: number,
  cornerRadius: number,
  optics: LiquidOpticsConfig
): { dataUrl: string; maxScale: number } {
  const sampleW = Math.max(24, Math.min(160, Math.round(width * 0.5)));
  const sampleH = Math.max(24, Math.min(160, Math.round(height * 0.5)));
  const scaledRadius =
    (cornerRadius / Math.max(1, Math.min(width, height))) * Math.min(sampleW, sampleH);
  const scaledHeight =
    (optics.refractionHeight / Math.max(1, Math.min(width, height))) *
    Math.min(sampleW, sampleH);

  const cacheKey = `${sampleW}x${sampleH}:r${Math.round(scaledRadius)}:h${Math.round(scaledHeight)}:a${Math.round(optics.refractionAmount)}:d${optics.depthEffect.toFixed(2)}`;
  const cached = displacementCache.get(cacheKey);
  if (cached) return cached;

  if (typeof document === 'undefined') {
    return { dataUrl: '', maxScale: optics.refractionAmount };
  }

  const canvas = document.createElement('canvas');
  canvas.width = sampleW;
  canvas.height = sampleH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl: '', maxScale: optics.refractionAmount };
  }

  const vectors = new Float32Array(sampleW * sampleH * 2);
  let maxMag = 1;

  for (let py = 0; py < sampleH; py++) {
    const cy = py + 0.5 - sampleH * 0.5;
    for (let px = 0; px < sampleW; px++) {
      const cx = px + 0.5 - sampleW * 0.5;
      const v = computeRefractionVector(cx, cy, sampleW, sampleH, scaledRadius, {
        refractionHeight: Math.max(3, scaledHeight),
        refractionAmount: optics.refractionAmount,
        depthEffect: optics.depthEffect,
      });
      const idx = (py * sampleW + px) * 2;
      vectors[idx] = v.x;
      vectors[idx + 1] = v.y;
      maxMag = Math.max(maxMag, Math.abs(v.x), Math.abs(v.y));
    }
  }

  const imageData = ctx.createImageData(sampleW, sampleH);
  const data = imageData.data;

  for (let py = 0; py < sampleH; py++) {
    for (let px = 0; px < sampleW; px++) {
      const idx = (py * sampleW + px) * 2;
      const edgeDist = Math.min(px, py, sampleW - 1 - px, sampleH - 1 - py);
      const edgeFeather = Math.min(1, edgeDist / 2);
      const dx = (vectors[idx] * edgeFeather) / maxMag;
      const dy = (vectors[idx + 1] * edgeFeather) / maxMag;

      const r = Math.max(0, Math.min(255, Math.round((dx * 0.5 + 0.5) * 255)));
      const g = Math.max(0, Math.min(255, Math.round((dy * 0.5 + 0.5) * 255)));

      const p = (py * sampleW + px) * 4;
      data[p] = r;
      data[p + 1] = g;
      data[p + 2] = g;
      data[p + 3] = 255;
    }
  }

  ctx.putImageData(imageData, 0, 0);
  const result = { dataUrl: canvas.toDataURL('image/png'), maxScale: maxMag };
  if (displacementCache.size > 48) {
    const firstKey = displacementCache.keys().next().value;
    if (firstKey) displacementCache.delete(firstKey);
  }
  displacementCache.set(cacheKey, result);
  return result;
}

export interface LiquidGlassSurfaceProps {
  children: React.ReactNode;
  className?: string;
  cornerRadius?: number;
  designStyle?: DesignStyle;
  optics?: Partial<LiquidOpticsConfig>;
  isLight?: boolean;
  tintColor?: string;
  interactive?: boolean;
  as?: 'div' | 'section' | 'aside' | 'header' | 'nav' | 'article' | 'main';
  ariaLabel?: string;
  testId?: string;
  style?: React.CSSProperties;
  onClick?: React.MouseEventHandler<HTMLElement>;
}

/**
 * Authentic iOS 26 Liquid Glass container ported from MESHFOSS.
 * Generates a RoundedRect SDF displacement map with RGB chromatic dispersion
 * and specular rim highlights over Mama's cozy daylight pastel palette.
 */
export const LiquidGlassSurface: React.FC<LiquidGlassSurfaceProps> = ({
  children,
  className = '',
  cornerRadius = 26,
  designStyle = 'liquid',
  optics: partialOptics,
  isLight = true,
  tintColor,
  interactive = false,
  as: Tag = 'div',
  ariaLabel,
  testId,
  style,
  onClick,
}) => {
  const optics = useMemo<LiquidOpticsConfig>(
    () => ({
      ...DEFAULT_LIQUID_OPTICS,
      ...(partialOptics ?? {}),
    }),
    [partialOptics]
  );

  const rawId = useId();
  const filterId = `lg-refract-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const containerRef = useRef<HTMLElement | null>(null);
  const [dims, setDims] = useState({ width: 320, height: 140 });
  const [pointer, setPointer] = useState<{ x: number; y: number; active: boolean }>({
    x: 0.5,
    y: 0.25,
    active: false,
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(48, Math.round(rect.width));
      const h = Math.max(40, Math.round(rect.height));
      setDims((prev) =>
        Math.abs(prev.width - w) > 8 || Math.abs(prev.height - h) > 8
          ? { width: w, height: h }
          : prev
      );
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const isLiquid = designStyle === 'liquid';
  const isFrosted = designStyle === 'frosted';
  const isGlass = designStyle === 'glass';

  const displacement = useMemo(() => {
    if (!isLiquid) return { dataUrl: '', maxScale: 0 };
    return generateLiquidDisplacementMap(dims.width, dims.height, cornerRadius, optics);
  }, [isLiquid, dims.width, dims.height, cornerRadius, optics]);

  const chromatic = useMemo(
    () =>
      computeChromaticScales(
        Math.min(36, displacement.maxScale * 0.72),
        optics.chromaticAberration
      ),
    [displacement.maxScale, optics.chromaticAberration]
  );

  const handleMouseMove = (e: React.MouseEvent<HTMLElement>) => {
    if (!interactive && !isLiquid) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    setPointer({
      x: (e.clientX - rect.left) / rect.width,
      y: (e.clientY - rect.top) / rect.height,
      active: true,
    });
  };

  const handleMouseLeave = () => {
    setPointer((prev) => ({ ...prev, active: false }));
  };

  const surfaceBackground = useMemo(() => {
    if (designStyle === 'plain') {
      return isLight ? 'rgba(255, 255, 255, 0.96)' : 'rgba(22, 31, 49, 0.94)';
    }
    if (isFrosted) {
      return isLight ? 'rgba(255, 255, 255, 0.80)' : 'rgba(20, 26, 40, 0.68)';
    }
    if (isGlass) {
      return isLight ? 'rgba(255, 255, 255, 0.62)' : 'rgba(255, 255, 255, 0.08)';
    }
    return isLight
      ? 'linear-gradient(155deg, rgba(255,255,255,0.78) 0%, rgba(248,253,249,0.58) 55%, rgba(255,255,255,0.70) 100%)'
      : 'linear-gradient(155deg, rgba(255,255,255,0.14) 0%, rgba(16,22,36,0.34) 55%, rgba(255,255,255,0.08) 100%)';
  }, [designStyle, isFrosted, isGlass, isLight]);

  const backdropFilterValue = useMemo(() => {
    if (designStyle === 'plain') return 'none';
    if (isFrosted) return `blur(${Math.max(14, optics.blurPx * 2.4)}px) saturate(160%)`;
    if (isGlass) return `blur(${Math.max(10, optics.blurPx * 1.8)}px) saturate(150%)`;
    const blur = Math.max(2, optics.blurPx);
    const sat = isLight ? 165 : 195;
    const bright = isLight ? 1.03 : 1.08;
    if (displacement.dataUrl) {
      return `url(#${filterId}) blur(${blur}px) saturate(${sat}%) brightness(${bright})`;
    }
    return `blur(${blur}px) saturate(${sat}%) brightness(${bright})`;
  }, [designStyle, isFrosted, isGlass, optics.blurPx, isLight, displacement.dataUrl, filterId]);

  const rimClass =
    designStyle === 'plain'
      ? isLight
        ? 'border border-slate-200/90 shadow-sm'
        : 'border border-white/10 shadow-sm'
      : isLiquid
        ? isLight
          ? 'liquid-rim-light liquid-chromatic-ring'
          : 'liquid-rim-dark liquid-chromatic-ring'
        : isLight
          ? 'border border-white/80 shadow-md'
          : 'border border-white/15 shadow-lg';

  return (
    <Tag
      ref={containerRef as React.RefObject<never>}
      aria-label={ariaLabel}
      data-testid={testId}
      data-design-style={designStyle}
      onClick={onClick}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={`relative overflow-hidden transition-colors duration-200 ${rimClass} ${className}`}
      style={{
        borderRadius: `${cornerRadius}px`,
        background: surfaceBackground,
        backdropFilter: backdropFilterValue,
        WebkitBackdropFilter: backdropFilterValue,
        ...style,
      }}
    >
      {isLiquid && displacement.dataUrl && (
        <svg
          width="0"
          height="0"
          aria-hidden="true"
          className="pointer-events-none absolute h-0 w-0"
          data-testid="liquid-glass-svg-filter"
        >
          <defs>
            <filter
              id={filterId}
              x="-15%"
              y="-15%"
              width="130%"
              height="130%"
              colorInterpolationFilters="sRGB"
            >
              <feImage
                href={displacement.dataUrl}
                x="0"
                y="0"
                width="100%"
                height="100%"
                preserveAspectRatio="none"
                result="DISP_MAP"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="DISP_MAP"
                scale={chromatic.red}
                xChannelSelector="R"
                yChannelSelector="G"
                result="RED_SHIFT"
              />
              <feColorMatrix
                in="RED_SHIFT"
                type="matrix"
                values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"
                result="RED_CH"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="DISP_MAP"
                scale={chromatic.green}
                xChannelSelector="R"
                yChannelSelector="G"
                result="GREEN_SHIFT"
              />
              <feColorMatrix
                in="GREEN_SHIFT"
                type="matrix"
                values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"
                result="GREEN_CH"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="DISP_MAP"
                scale={chromatic.blue}
                xChannelSelector="R"
                yChannelSelector="G"
                result="BLUE_SHIFT"
              />
              <feColorMatrix
                in="BLUE_SHIFT"
                type="matrix"
                values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"
                result="BLUE_CH"
              />
              <feBlend in="RED_CH" in2="GREEN_CH" mode="screen" result="RG" />
              <feBlend in="RG" in2="BLUE_CH" mode="screen" result="RGB" />
            </filter>
          </defs>
        </svg>
      )}

      {tintColor && isLiquid && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background: tintColor,
            opacity: isLight ? 0.14 : 0.18,
          }}
        />
      )}

      {isLiquid && optics.specularIntensity > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-200"
          style={{
            opacity: optics.specularIntensity * (pointer.active ? 1 : 0.72),
            background: `radial-gradient(420px circle at ${Math.round(
              pointer.x * 100
            )}% ${Math.round(pointer.y * 100)}%, ${
              isLight ? 'rgba(255,255,255,0.62)' : 'rgba(255,255,255,0.16)'
            }, transparent 58%)`,
          }}
        />
      )}

      <div className="relative z-10 h-full w-full">{children}</div>
    </Tag>
  );
};

export interface DockItem {
  key: string;
  label: string;
  icon: React.ReactNode;
  badgeCount?: number;
}

export interface LiquidGlassDockProps {
  items: DockItem[];
  activeKey: string;
  onSelect: (key: string) => void;
  designStyle?: DesignStyle;
  optics?: Partial<LiquidOpticsConfig>;
  isLight?: boolean;
  primaryColor?: string;
  layoutId?: string;
  ariaLabel?: string;
}

export const LiquidGlassDock: React.FC<LiquidGlassDockProps> = ({
  items,
  activeKey,
  onSelect,
  designStyle = 'liquid',
  optics,
  isLight = true,
  primaryColor = '#43A047',
  layoutId = 'mama-liquid-lens',
  ariaLabel = 'Primary navigation',
}) => {
  return (
    <LiquidGlassSurface
      as="nav"
      ariaLabel={ariaLabel}
      cornerRadius={30}
      designStyle={designStyle}
      optics={optics}
      isLight={isLight}
      interactive
      className="p-1.5"
    >
      <div className="relative flex items-center gap-1">
        {items.map((item) => {
          const active = item.key === activeKey;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onSelect(item.key)}
              aria-current={active ? 'page' : undefined}
              className={`relative flex min-h-[52px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-[24px] px-1.5 py-1.5 text-[11px] font-semibold transition-colors duration-150 sm:min-h-[46px] sm:flex-row sm:gap-1.5 sm:px-3 sm:text-xs whitespace-nowrap ${
                active
                  ? isLight
                    ? 'text-slate-950'
                    : 'text-white'
                  : isLight
                    ? 'text-slate-600 hover:text-slate-950'
                    : 'text-slate-300 hover:text-white'
              }`}
            >
              {active && (
                <motion.span
                  layoutId={layoutId}
                  transition={{
                    type: 'spring',
                    stiffness: 340,
                    damping: 26,
                    mass: 0.78,
                  }}
                  aria-hidden="true"
                  className={`absolute inset-0 rounded-[24px] ${
                    designStyle === 'liquid'
                      ? isLight
                        ? 'liquid-lens-light liquid-chromatic-ring bg-white/82'
                        : 'liquid-lens-dark liquid-chromatic-ring bg-white/18'
                      : isLight
                        ? 'bg-white shadow-sm'
                        : 'bg-white/14'
                  }`}
                />
              )}
              <span
                className="relative z-10 flex items-center justify-center"
                style={{ color: active ? primaryColor : undefined }}
              >
                {item.icon}
              </span>
              <span className="relative z-10 max-w-[74px] truncate sm:max-w-none">
                {item.label}
              </span>
              {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                <span className="relative z-10 rounded-full bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-800 tabular-nums">
                  {item.badgeCount}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </LiquidGlassSurface>
  );
};

export interface LiquidAmbientWallpaperProps {
  theme?: LiquidThemePalette;
  designStyle?: DesignStyle;
}

export const LiquidAmbientWallpaper: React.FC<LiquidAmbientWallpaperProps> = ({
  theme = DAYLIGHT_PASTEL_PALETTE,
  designStyle = 'liquid',
}) => {
  if (designStyle === 'plain') {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 transition-colors duration-300"
        style={{ backgroundColor: theme.background }}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden transition-colors duration-300"
      style={{ backgroundColor: theme.background }}
    >
      <svg
        className="h-full w-full object-cover"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <radialGradient id="mama-orb-1" cx="14%" cy="16%" r="55%">
            <stop offset="0%" stopColor="#E8F5E9" stopOpacity="0.95" />
            <stop offset="55%" stopColor="#66BB6A" stopOpacity="0.18" />
            <stop offset="100%" stopColor={theme.background} stopOpacity="0" />
          </radialGradient>
          <radialGradient id="mama-orb-2" cx="88%" cy="22%" r="48%">
            <stop offset="0%" stopColor="#E3F2FD" stopOpacity="0.92" />
            <stop offset="55%" stopColor="#FFFDE7" stopOpacity="0.36" />
            <stop offset="100%" stopColor={theme.background} stopOpacity="0" />
          </radialGradient>
          <radialGradient id="mama-orb-3" cx="48%" cy="94%" r="54%">
            <stop offset="0%" stopColor="#FFF3E0" stopOpacity="0.88" />
            <stop offset="60%" stopColor="#FFA726" stopOpacity="0.12" />
            <stop offset="100%" stopColor={theme.background} stopOpacity="0" />
          </radialGradient>
        </defs>

        <rect width="1440" height="900" fill={theme.background} />
        <rect width="1440" height="900" fill="url(#mama-orb-1)" />
        <rect width="1440" height="900" fill="url(#mama-orb-2)" />
        <rect width="1440" height="900" fill="url(#mama-orb-3)" />

        <path
          d="M-80 280 C 260 120, 560 480, 960 220 C 1200 65, 1380 180, 1520 120 L 1520 420 C 1280 510, 960 320, 640 520 C 320 710, 80 560, -80 640 Z"
          fill="#E8F5E9"
          fillOpacity="0.55"
        />
        <path
          d="M-60 284 C 260 124, 560 484, 960 224 C 1200 69, 1380 184, 1520 124"
          fill="none"
          stroke="#FFFFFF"
          strokeOpacity="0.72"
          strokeWidth="2"
        />
      </svg>
    </div>
  );
};

export default LiquidGlassSurface;
