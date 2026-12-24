import { useEffect, useMemo } from 'react';
import {
  createCapsuleDisplacementDataUrl,
  supportsSvgBackdropFilterUrl,
} from './glass/liquidGlassMap';

interface LiquidGlassFilterProps {
  /** Developer Options Liquid Glass strength: 0 (frosted only) .. 50 (default balanced) .. 100 (max water glass). */
  strengthPct?: number;
  /** Developer Options Glass Color Distortion: 0 (neutral color) .. 50 (balanced) .. 100 (vivid prism saturation). */
  colorDistortionPct?: number;
}

/**
 * Global hidden SVG optical lens filters providing silky Apple iOS 26 / iOS 27
 * Liquid Glass SDF capsule refraction across the bottom dock, mini player, and
 * floating header/back pills.
 *
 * Uses heavily smoothed unified displacement maps so underlying text melts into
 * liquid light along curved water-glass rims instead of doubling or glitching.
 */
export function LiquidGlassFilter({
  strengthPct = 50,
  colorDistortionPct = 50,
}: LiquidGlassFilterProps) {
  const canRefract = useMemo(() => supportsSvgBackdropFilterUrl(), []);
  const clampedPct = Number.isFinite(strengthPct)
    ? Math.max(0, Math.min(100, Math.round(strengthPct)))
    : 50;
  const clampedColorPct = Number.isFinite(colorDistortionPct)
    ? Math.max(0, Math.min(100, Math.round(colorDistortionPct)))
    : 50;
  // 50% => 1.0 baseline, 100% => 2.0 lush water glass, 0% => pure frosted glass (no warp)
  const factor = clampedPct / 50;
  // 0% => 0.0 (1.0x saturation = zero color distortion), 50% => 1.0 baseline, 100% => 1.65 vivid
  const colorFactor =
    clampedColorPct <= 50
      ? clampedColorPct / 50
      : 1 + ((clampedColorPct - 50) / 50) * 0.65;
  const refractActive = canRefract && clampedPct > 0;

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.liquidRefract = refractActive ? 'true' : 'false';
    return () => {
      delete root.dataset.liquidRefract;
    };
  }, [refractActive]);

  const maps = useMemo(() => {
    if (!canRefract) return null;
    return {
      dock: createCapsuleDisplacementDataUrl({
        width: 400,
        height: 62,
        bevelPx: 29,
        centerDome: 0.36,
        rippleAmp: 0.14,
      }),
      circle: createCapsuleDisplacementDataUrl({
        width: 54,
        height: 54,
        bevelPx: 25,
        centerDome: 0.34,
        rippleAmp: 0.08,
      }),
      mini: createCapsuleDisplacementDataUrl({
        width: 400,
        height: 52,
        bevelPx: 22,
        centerDome: 0.24,
        rippleAmp: 0.08,
      }),
      pill: createCapsuleDisplacementDataUrl({
        width: 140,
        height: 44,
        bevelPx: 19,
        centerDome: 0.18,
        rippleAmp: 0.04,
      }),
    };
  }, [canRefract]);

  if (!canRefract || !maps || !maps.dock) {
    return null;
  }

  // Smooth, silky lens scales: balanced at 50%, unmistakably lush full-bar water-glass at 100%
  const dockScale = Number((22 * factor).toFixed(2));
  const circleScale = Number((19 * factor).toFixed(2));
  const miniScale = Number((17 * factor).toFixed(2));
  const pillScale = Number((13 * factor).toFixed(2));
  const dockSat = Number((1 + (0.14 + 0.16 * Math.min(2, factor)) * colorFactor).toFixed(2));
  const circleSat = Number((1 + (0.16 + 0.15 * Math.min(2, factor)) * colorFactor).toFixed(2));
  const miniSat = Number((1 + (0.12 + 0.14 * Math.min(2, factor)) * colorFactor).toFixed(2));
  const pillSat = Number((1 + (0.09 + 0.11 * Math.min(2, factor)) * colorFactor).toFixed(2));

  return (
    <svg
      aria-hidden="true"
      width="0"
      height="0"
      style={{
        position: 'fixed',
        left: 0,
        top: 0,
        width: 0,
        height: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
      }}
    >
      <defs>
        {/* Primary Bottom Navigation Dock: full-capsule water-glass lens across all 4 tabs */}
        <filter
          id="vesper-liquid-refract-dock"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={maps.dock}
            x="0"
            y="0"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            result="dispMap"
          />
          <feGaussianBlur in="dispMap" stdDeviation="2.6" result="smoothMap" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="smoothMap"
            scale={dockScale}
            xChannelSelector="R"
            yChannelSelector="G"
            result="refracted"
          />
          <feColorMatrix in="refracted" type="saturate" values={String(dockSat)} />
        </filter>

        {/* Collapsed Circular Dock Buttons (Active Tab + Search): 360° curved water-glass droplet */}
        <filter
          id="vesper-liquid-refract-circle"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={maps.circle}
            x="0"
            y="0"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            result="circleMap"
          />
          <feGaussianBlur in="circleMap" stdDeviation="2.4" result="smoothCircle" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="smoothCircle"
            scale={circleScale}
            xChannelSelector="R"
            yChannelSelector="G"
            result="cRefracted"
          />
          <feColorMatrix in="cRefracted" type="saturate" values={String(circleSat)} />
        </filter>

        {/* Floating Mini Player Capsule: smooth full-capsule optical curl */}
        <filter
          id="vesper-liquid-refract-mini"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={maps.mini}
            x="0"
            y="0"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            result="miniMap"
          />
          <feGaussianBlur in="miniMap" stdDeviation="2.8" result="smoothMini" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="smoothMini"
            scale={miniScale}
            xChannelSelector="R"
            yChannelSelector="G"
            result="mRefracted"
          />
          <feColorMatrix in="mRefracted" type="saturate" values={String(miniSat)} />
        </filter>

        {/* Floating Header Title Pill & Circular Back Button */}
        <filter
          id="vesper-liquid-refract-pill"
          x="0%"
          y="0%"
          width="100%"
          height="100%"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={maps.pill}
            x="0"
            y="0"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            result="pillMap"
          />
          <feGaussianBlur in="pillMap" stdDeviation="3.2" result="smoothPill" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="smoothPill"
            scale={pillScale}
            xChannelSelector="R"
            yChannelSelector="G"
            result="pRefracted"
          />
          <feColorMatrix in="pRefracted" type="saturate" values={String(pillSat)} />
        </filter>
      </defs>
    </svg>
  );
}
