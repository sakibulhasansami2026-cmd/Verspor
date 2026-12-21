import { useEffect, useRef } from 'react';
import { liftLightMeshHex, type ArtworkPalette } from '../core/artworkColors';
import { BeatSyncTracker } from '../core/beatSyncEngine';
import type { BackgroundStyle } from '../core/types';
import { vesperAudio } from '../playback/audioEngine';

interface AmbientBackdropProps {
  backgroundStyle: BackgroundStyle;
  effectiveThemeMode: 'light' | 'dark' | 'amoled';
  customWallpaperDataUrl: string | null;
  wallpaperDimPct: number;
  accentColor: string;
  palette: ArtworkPalette;
  isPlaying: boolean;
  animationSpeedPct?: number;
  heroAnimations?: boolean;
  meshBeatPulse?: boolean;
  meshBrightnessPct?: number;
  meshSensitivityPct?: number;
  meshSyncOffsetMs?: number;
  meshVividColors?: boolean;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [59, 130, 246];
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function lerpChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

/**
 * Gently lifts saturation for Vivid Mesh mode while strictly preserving neutral grayscale
 * palettes (so B&W covers stay crisp silver/slate instead of picking up phantom green/red blobs).
 */
function enhanceMeshRgb(
  rgb: [number, number, number],
  vivid: boolean,
  isLight: boolean
): [number, number, number] {
  if (!vivid) return rgb;
  const [r, g, b] = rgb;
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  const chroma = maxC - minC;
  if (chroma < 16) return rgb;

  const mid = (maxC + minC) * 0.5;
  const boost = isLight ? 1.18 : 1.32;
  return [
    Math.max(0, Math.min(255, Math.round(mid + (r - mid) * boost))),
    Math.max(0, Math.min(255, Math.round(mid + (g - mid) * boost))),
    Math.max(0, Math.min(255, Math.round(mid + (b - mid) * boost))),
  ];
}

/**
 * Draws a wide elliptical multi-stop aurora ribbon across the offscreen silk canvas.
 * Combined with GPU CSS Gaussian blur + over-scale, there are zero circular borders ("futa futa").
 */
function fillEllipticalSilkWave(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  angleRad: number,
  rgb: [number, number, number],
  alpha: number
) {
  if (alpha <= 0.003 || rx <= 2 || ry <= 2) return;
  const [r, g, b] = rgb;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);
  ctx.scale(1, ry / rx);

  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  const stops: [number, number][] = [
    [0.0, 1.0],
    [0.18, 0.84],
    [0.36, 0.58],
    [0.54, 0.33],
    [0.72, 0.14],
    [0.88, 0.038],
    [1.0, 0.0],
  ];
  for (const [offset, weight] of stops) {
    const a = Math.max(0, Math.min(0.95, alpha * weight));
    grad.addColorStop(offset, `rgba(${r}, ${g}, ${b}, ${a.toFixed(4)})`);
  }
  ctx.fillStyle = grad;
  // Cover generously beyond viewport bounds in transformed space
  const span = Math.max(w, h) * 3;
  ctx.fillRect(-span, -span, span * 2, span * 2);
  ctx.restore();
}

export function AmbientBackdrop({
  backgroundStyle,
  effectiveThemeMode,
  customWallpaperDataUrl,
  wallpaperDimPct,
  accentColor,
  palette,
  isPlaying,
  animationSpeedPct = 100,
  heroAnimations = true,
  meshBeatPulse = true,
  meshBrightnessPct = 100,
  meshSensitivityPct = 55,
  meshSyncOffsetMs = 0,
  meshVividColors = true,
}: AmbientBackdropProps) {
  const raw1 = palette.primary || accentColor;
  const raw2 = palette.secondary || accentColor;
  const raw3 = palette.tertiary || accentColor;
  const isLight = effectiveThemeMode === 'light';
  const isAmoled = effectiveThemeMode === 'amoled';

  const c1 = isLight ? liftLightMeshHex(raw1) : raw1;
  const c2 = isLight ? liftLightMeshHex(raw2) : raw2;
  const c3 = isLight ? liftLightMeshHex(raw3) : raw3;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const targetRgbRef = useRef<{
    c1: [number, number, number];
    c2: [number, number, number];
    c3: [number, number, number];
  }>({
    c1: enhanceMeshRgb(parseHexRgb(c1), meshVividColors, isLight),
    c2: enhanceMeshRgb(parseHexRgb(c2), meshVividColors, isLight),
    c3: enhanceMeshRgb(parseHexRgb(c3), meshVividColors, isLight),
  });
  targetRgbRef.current = {
    c1: enhanceMeshRgb(parseHexRgb(c1), meshVividColors, isLight),
    c2: enhanceMeshRgb(parseHexRgb(c2), meshVividColors, isLight),
    c3: enhanceMeshRgb(parseHexRgb(c3), meshVividColors, isLight),
  };

  useEffect(() => {
    if (backgroundStyle !== 'mesh-wave') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let rafId = 0;
    let lastTs = 0;
    let phase = 0;

    const tracker = new BeatSyncTracker();

    const curC1: [number, number, number] = [...targetRgbRef.current.c1];
    const curC2: [number, number, number] = [...targetRgbRef.current.c2];
    const curC3: [number, number, number] = [...targetRgbRef.current.c3];

    const brightnessScale = Math.max(0.25, Math.min(1.6, meshBrightnessPct / 100));
    const sensNorm = Math.max(0.1, Math.min(1.0, meshSensitivityPct / 100));
    const speedFactor = heroAnimations ? Math.max(0.35, Math.min(1.6, animationSpeedPct / 100)) : 0.2;

    const renderFrame = (now: number) => {
      const dtSec = lastTs > 0 ? Math.min(0.08, Math.max(0.004, (now - lastTs) / 1000)) : 0.016;
      lastTs = now;

      // Compact offscreen silk resolution -> hardware GPU CSS blur diffuses into seamless fluid aurora
      const rectW = Math.max(240, canvas.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 480));
      const rectH = Math.max(320, canvas.clientHeight || (typeof window !== 'undefined' ? window.innerHeight : 800));
      const isPortrait = rectH >= rectW;
      const targetW = isPortrait ? 144 : 240;
      const targetH = isPortrait ? 240 : 144;
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const colorBlend = 1 - Math.exp(-dtSec * 3.0);
      for (let i = 0; i < 3; i++) {
        curC1[i] = lerpChannel(curC1[i], targetRgbRef.current.c1[i], colorBlend);
        curC2[i] = lerpChannel(curC2[i], targetRgbRef.current.c2[i], colorBlend);
        curC3[i] = lerpChannel(curC3[i], targetRgbRef.current.c3[i], colorBlend);
      }

      const beat = isPlaying && meshBeatPulse ? vesperAudio.getReactiveBeatLevels(now) : null;
      const hasLiveTap = Boolean(beat && !beat.isPureFallback);

      const sync = tracker.update({
        sample: {
          bass: beat?.bass ?? 0,
          bassPeak: beat?.bassPeak ?? 0,
          vocal: beat?.vocal ?? 0,
          highs: beat?.highs ?? 0,
          left: beat?.left ?? 0,
          right: beat?.right ?? 0,
          isLiveTap: hasLiveTap,
        },
        dtSec,
        nowMs: now,
        sensitivityPct: meshSensitivityPct,
      });

      const audioAdvance = hasLiveTap
        ? 0.24 + sync.bassSustain * 0.38 + sync.vocalBloom * 0.32 + sync.kickPulse * 0.65
        : isPlaying
        ? 0.16
        : 0.035;
      phase += dtSec * speedFactor * audioAdvance;

      const w = canvas.width;
      const h = canvas.height;
      const maxDim = Math.max(w, h);
      ctx.clearRect(0, 0, w, h);

      const combinedFloor = Math.max(sync.bassSustain, sync.vocalBloom, sync.kickPulse * 0.9);
      const basePresence = isPlaying ? (hasLiveTap ? 0.16 + combinedFloor * 0.20 : 0.22) : 0.14;
      const modeMult = isLight ? 0.42 : isAmoled ? 0.24 : 0.28;

      // 1. Base Full-Bleed Diagonal Silk Field (smooth foundation, never dark black holes)
      const diagGrad = ctx.createLinearGradient(0, 0, w, h);
      const baseAlpha = Math.min(0.52, (basePresence + sync.combinedEnergy * 0.14) * modeMult * brightnessScale);
      diagGrad.addColorStop(
        0,
        `rgba(${curC1[0]}, ${curC1[1]}, ${curC1[2]}, ${(baseAlpha * 0.95).toFixed(4)})`
      );
      diagGrad.addColorStop(
        0.5,
        `rgba(${curC3[0]}, ${curC3[1]}, ${curC3[2]}, ${(baseAlpha * 0.56).toFixed(4)})`
      );
      diagGrad.addColorStop(
        1,
        `rgba(${curC2[0]}, ${curC2[1]}, ${curC2[2]}, ${(baseAlpha * 0.90).toFixed(4)})`
      );
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = diagGrad;
      ctx.fillRect(0, 0, w, h);

      ctx.globalCompositeOperation = isLight ? 'source-over' : 'screen';

      // 2. Bass Kick & Sub-Bass Silk Surge (wide elliptical sweep driven directly by kick transients + 808 sustain)
      const bassEnergy = Math.min(1, sync.kickPulse * 0.85 + sync.bassSustain * 0.48);
      const alphaKick = Math.min(
        0.84,
        (basePresence * 0.88 + bassEnergy * (0.40 + sensNorm * 0.38)) * modeMult * brightnessScale
      );
      const kickCx = w * (0.28 + Math.sin(phase * 0.65) * 0.16 - sync.stereoPan * 0.08);
      const kickCy = h * (0.18 + Math.cos(phase * 0.5) * 0.12);
      const kickRx = maxDim * (1.28 + bassEnergy * 0.36);
      const kickRy = maxDim * (0.78 + bassEnergy * 0.24);
      fillEllipticalSilkWave(
        ctx,
        w,
        h,
        kickCx,
        kickCy,
        kickRx,
        kickRy,
        -0.42 + Math.sin(phase * 0.3) * 0.18,
        curC1,
        alphaKick
      );

      // 3. Vocal Formant Silk Curtain (sweeping lower-center aurora blooming brightly on singing passages)
      const vocalEnergy = Math.min(1, sync.vocalBloom * 0.88 + sync.highShimmer * 0.22);
      const alphaVocal = Math.min(
        0.80,
        (basePresence * 0.84 + vocalEnergy * (0.38 + sensNorm * 0.36)) * modeMult * brightnessScale
      );
      const vocCx = w * (0.68 + Math.cos(phase * 0.56) * 0.16 + sync.stereoPan * 0.09);
      const vocCy = h * (0.72 + Math.sin(phase * 0.48) * 0.12);
      const vocRx = maxDim * (1.30 + vocalEnergy * 0.34);
      const vocRy = maxDim * (0.82 + vocalEnergy * 0.26);
      fillEllipticalSilkWave(
        ctx,
        w,
        h,
        vocCx,
        vocCy,
        vocRx,
        vocRy,
        0.38 + Math.cos(phase * 0.28) * 0.16,
        curC2,
        alphaVocal
      );

      // 4. Harmonic Center Ribbon (stitches top & bottom ribbons into one seamless flowing veil)
      const bridgeEnergy = Math.min(1, combinedFloor * 0.72 + sync.highShimmer * 0.28);
      const alphaBridge = Math.min(
        0.64,
        (basePresence * 0.62 + bridgeEnergy * 0.36) * modeMult * brightnessScale
      );
      const brCx = w * (0.50 + Math.sin(phase * 0.42 + 1.1) * 0.18 + sync.stereoPan * 0.08);
      const brCy = h * (0.46 + Math.cos(phase * 0.44 + 0.5) * 0.14);
      const brRx = maxDim * (1.36 + bridgeEnergy * 0.3);
      const brRy = maxDim * (0.74 + bridgeEnergy * 0.22);
      fillEllipticalSilkWave(
        ctx,
        w,
        h,
        brCx,
        brCy,
        brRx,
        brRy,
        Math.sin(phase * 0.22) * 0.32,
        curC3,
        alphaBridge
      );

      ctx.globalCompositeOperation = 'source-over';
      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [
    backgroundStyle,
    isLight,
    isAmoled,
    isPlaying,
    meshBeatPulse,
    meshBrightnessPct,
    meshSensitivityPct,
    meshSyncOffsetMs,
    meshVividColors,
    animationSpeedPct,
    heroAnimations,
  ]);

  if (backgroundStyle === 'wallpaper' && customWallpaperDataUrl) {
    return (
      <div aria-hidden="true" data-vesper-backdrop="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden transition-opacity duration-300">
        <img src={customWallpaperDataUrl} alt="" className="h-full w-full object-cover" />
        <div
          className="absolute inset-0"
          style={{
            backgroundColor: isLight
              ? `rgba(244, 245, 248, ${(wallpaperDimPct / 100).toFixed(2)})`
              : `rgba(7, 8, 12, ${(wallpaperDimPct / 100).toFixed(2)})`,
          }}
        />
      </div>
    );
  }

  if (backgroundStyle === 'mesh-wave') {
    return (
      <div aria-hidden="true" data-vesper-backdrop="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden transition-opacity duration-300">
        <canvas
          ref={canvasRef}
          className="vesper-canvas-mesh h-full w-full block"
          style={{
            filter: isLight
              ? 'blur(48px) saturate(138%) contrast(1.02)'
              : 'blur(56px) saturate(155%) contrast(1.04)',
            transform: 'scale(1.24) translateZ(0)',
          }}
        />
      </div>
    );
  }

  // Clean Ambient Glow — faint atmospheric halo tinted from cover art, keeping dark pages strictly dark-first
  const alphaTop = isLight
    ? isPlaying
      ? '94'
      : '72'
    : isAmoled
    ? isPlaying
      ? '26'
      : '1a'
    : isPlaying
    ? '30'
    : '22';
  const alphaBottom = isLight
    ? isPlaying
      ? '7a'
      : '58'
    : isAmoled
    ? isPlaying
      ? '1e'
      : '14'
    : isPlaying
    ? '26'
    : '1a';
  const alphaMid = isLight ? '52' : isAmoled ? '12' : '18';
  const tailStop = isLight ? '33' : '0c';
  const tailBottomStop = isLight ? '2a' : '0a';

  return (
    <div aria-hidden="true" data-vesper-backdrop="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden transition-opacity duration-300">
      <div
        className="absolute -inset-8 transition-[opacity,transform] duration-700 ease-out"
        style={{
          opacity: isPlaying ? 1 : 0.85,
          transform: isPlaying ? 'scale(1.03) translateZ(0)' : 'scale(1) translateZ(0)',
          background: [
            `radial-gradient(ellipse 90vw 58vh at 18% 14%, ${c1}${alphaTop} 0%, ${c1}${tailStop} 46%, transparent 78%)`,
            `radial-gradient(ellipse 88vw 58vh at 84% 78%, ${c2}${alphaBottom} 0%, ${c2}${tailBottomStop} 46%, transparent 78%)`,
            `radial-gradient(ellipse 78vw 52vh at 50% 48%, ${c3}${alphaMid} 0%, transparent 78%)`,
          ].join(', '),
        }}
      />
    </div>
  );
}
