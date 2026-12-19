import { useEffect, useRef } from 'react';
import { liftLightMeshHex, type ArtworkPalette } from '../core/artworkColors';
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
  animationSpeedPct: number;
  heroAnimations?: boolean;
  meshBeatPulse?: boolean;
  meshBrightnessPct?: number;
  meshSensitivityPct?: number;
  meshSyncOffsetMs?: number;
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return [59, 130, 246];
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbaFromTuple([r, g, b]: [number, number, number], alpha: number): string {
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(3)})`;
}

export function AmbientBackdrop({
  backgroundStyle,
  effectiveThemeMode,
  customWallpaperDataUrl,
  wallpaperDimPct,
  accentColor,
  palette,
  isPlaying,
  animationSpeedPct,
  heroAnimations = true,
  meshBeatPulse = true,
  meshBrightnessPct = 100,
  meshSensitivityPct = 55,
  meshSyncOffsetMs = 0,
}: AmbientBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animStateRef = useRef({
    phase: 0.4,
    smoothedBass: 0.14,
    slowBassAvg: 0.12,
    kick: 0,
    vocalGlow: 0.1,
    slowVocalAvg: 0.1,
    stereo: 0,
    lastTickMs: 0,
  });

  const raw1 = palette.primary || accentColor;
  const raw2 = palette.secondary || accentColor;
  const raw3 = palette.tertiary || accentColor;
  const isLight = effectiveThemeMode === 'light';
  const isAmoled = effectiveThemeMode === 'amoled';

  // In Light mode, lift colors cleanly so overlapping radial waves stay luminous & pastel-vivid
  const c1 = isLight ? liftLightMeshHex(raw1) : raw1;
  const c2 = isLight ? liftLightMeshHex(raw2) : raw2;
  const c3 = isLight ? liftLightMeshHex(raw3) : raw3;
  const cAccent = isLight ? liftLightMeshHex(accentColor) : accentColor;

  // GPU-safe Canvas 2D renderer for Live Mesh (works reliably across all Android WebViews without CSS filter:blur clipping)
  useEffect(() => {
    if (backgroundStyle !== 'mesh-wave') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false }) ?? canvas.getContext('2d');
    if (!ctx) return;

    const rgb1 = hexToRgbTuple(c1);
    const rgb2 = hexToRgbTuple(c2);
    const rgb3 = hexToRgbTuple(c3);
    const rgbAcc = hexToRgbTuple(cAccent);

    const syncCanvasDims = () => {
      const vw = Math.max(320, window.innerWidth || 390);
      const vh = Math.max(480, window.innerHeight || 844);
      const baseW = 320;
      const baseH = Math.max(200, Math.min(680, Math.round((baseW * vh) / vw)));
      if (canvas.width !== baseW || canvas.height !== baseH) {
        canvas.width = baseW;
        canvas.height = baseH;
      }
    };
    syncCanvasDims();
    window.addEventListener('resize', syncCanvasDims, { passive: true });

    const drawOrb = (
      cx: number,
      cy: number,
      radius: number,
      rgb: [number, number, number],
      coreAlpha: number,
      midAlpha: number
    ) => {
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(24, radius));
      grad.addColorStop(0, rgbaFromTuple(rgb, coreAlpha));
      grad.addColorStop(0.32, rgbaFromTuple(rgb, coreAlpha * 0.62));
      grad.addColorStop(0.62, rgbaFromTuple(rgb, midAlpha * 0.42));
      grad.addColorStop(0.85, rgbaFromTuple(rgb, midAlpha * 0.11));
      grad.addColorStop(1, rgbaFromTuple(rgb, 0));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    };

    const drawFrame = (now: number) => {
      const state = animStateRef.current;
      const dtSec = state.lastTickMs > 0 ? Math.min(0.1, Math.max(0.004, (now - state.lastTickMs) / 1000)) : 0.032;
      state.lastTickMs = now;

      const userSpeed = Math.max(0.5, Math.min(1.6, (animationSpeedPct || 100) / 100));
      const motionRate = heroAnimations ? (isPlaying ? 0.92 : 0.30) * userSpeed : 0.12;

      const brightnessScale = Math.max(0.2, Math.min(1.6, (meshBrightnessPct ?? 100) / 100));
      const sensNorm = Math.max(0.1, Math.min(1.0, (meshSensitivityPct ?? 55) / 100));
      // Low sensitivity = higher threshold & gentler gain; high sensitivity = punchy & responsive
      const kickThreshold = 0.082 - sensNorm * 0.068; // 0.075 (10%) .. 0.014 (100%)
      const kickGain = 1.65 + sensNorm * 3.15; // 1.96 (10%) .. 4.80 (100%)
      const bodyWeight = 0.14 + sensNorm * 0.28;

      if (isPlaying && meshBeatPulse) {
        const { left, right, bass, bassPeak, vocal, isPureFallback } = vesperAudio.getReactiveBeatLevels(now);
        const bassEnergy = Math.min(1, Math.max(0, bass * 0.58 + bassPeak * 0.42));
        const bassFastAlpha = 1 - Math.exp(-dtSec / 0.032);
        const bassSlowAlpha = 1 - Math.exp(-dtSec / (isPureFallback ? 0.85 : 1.25));
        state.smoothedBass += (bassEnergy - state.smoothedBass) * bassFastAlpha;
        // Initialize slow average cleanly on track start so there's no false opening burst
        if (state.slowBassAvg <= 0.005 && bassEnergy > 0.02) {
          state.slowBassAvg = bassEnergy;
        } else {
          state.slowBassAvg += (bassEnergy - state.slowBassAvg) * bassSlowAlpha;
        }
        // Bass kick transient tuned by sensitivity slider (crisp ~25ms attack, ~220ms release)
        const bassDelta = bassEnergy - state.slowBassAvg;
        const kickTarget = isPureFallback
          ? Math.max(0, Math.min(0.85, bassDelta * (1.25 + sensNorm * 1.35)))
          : Math.max(0, Math.min(1, (bassDelta - kickThreshold) * (kickGain * 1.1)));
        if (kickTarget > state.kick) {
          state.kick += (kickTarget - state.kick) * (1 - Math.exp(-dtSec / 0.025));
        } else {
          state.kick *= Math.exp(-dtSec / 0.22);
        }

        // Smooth vocal glow envelope (300–3,200 Hz) — ~110ms attack, ~320ms release
        const vocalSlowAlpha = 1 - Math.exp(-dtSec / 1.6);
        if (state.slowVocalAvg <= 0.005 && vocal > 0.02) {
          state.slowVocalAvg = vocal;
        } else {
          state.slowVocalAvg += (vocal - state.slowVocalAvg) * vocalSlowAlpha;
        }
        const vocalLift = Math.max(0, vocal - state.slowVocalAvg * 0.45);
        const vocalTarget = isPureFallback
          ? Math.max(0, Math.min(0.65, vocal))
          : Math.max(0, Math.min(1, vocalLift * (1.25 + sensNorm * 0.95)));
        if (vocalTarget > state.vocalGlow) {
          state.vocalGlow += (vocalTarget - state.vocalGlow) * (1 - Math.exp(-dtSec / 0.11));
        } else {
          state.vocalGlow *= Math.exp(-dtSec / 0.32);
        }

        const stereoRaw = Math.max(-1, Math.min(1, (right - left) * (1.6 + sensNorm * 1.3)));
        state.stereo += (stereoRaw - state.stereo) * (1 - Math.exp(-dtSec / 0.16));
      } else if (!meshBeatPulse) {
        const decay = Math.exp(-dtSec / 0.32);
        state.smoothedBass *= decay;
        state.slowBassAvg *= decay;
        state.kick *= decay;
        state.vocalGlow *= decay;
        state.slowVocalAvg *= decay;
        state.stereo *= decay;
      } else {
        const decay = Math.exp(-dtSec / 0.42);
        state.smoothedBass *= decay;
        state.slowBassAvg *= decay;
        state.kick *= decay;
        state.vocalGlow *= decay;
        state.slowVocalAvg *= decay;
        state.stereo *= decay;
      }

      // Separate punchy bass kick pulse from smooth vocal ambient breathing
      const kickPulse = meshBeatPulse
        ? Math.min(1, state.kick * (0.85 + sensNorm * 0.45) + Math.max(0, state.smoothedBass - 0.2) * (bodyWeight * 0.72))
        : 0;
      const vocalWarmth = meshBeatPulse
        ? Math.min(1, state.vocalGlow * (0.68 + sensNorm * 0.36))
        : 0;
      const combinedMotion = Math.min(1, kickPulse * 0.72 + vocalWarmth * 0.35);
      state.phase += dtSec * (0.44 + combinedMotion * 0.46) * motionRate;
      const p = state.phase;

      const w = canvas.width;
      const h = canvas.height;
      const coverDim = Math.max(w * 0.92, h * 0.56);
      const kickOffsetX = state.stereo * w * 0.068;
      const kickOffsetY = -state.kick * h * 0.056;

      // Paint an opaque base canvas fill before blending orbs so Android WebView Skia
      // handles compositing identically to desktop Chromium with zero transparent cutouts.
      ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = isLight ? '#f4f6fb' : isAmoled ? '#020205' : '#0a0d16';
      ctx.fillRect(0, 0, w, h);

      if (isLight) {
        // Soft airy watercolor wash for Daylight clarity: bass kick expands orbs, vocal lifts warmth
        const baseScale = 1 + kickPulse * 0.16;
        const alphaBase = Math.min(
          0.86,
          (isPlaying ? 0.33 + kickPulse * 0.11 + vocalWarmth * 0.12 : 0.28) * brightnessScale
        );

        drawOrb(
          w * (0.24 + 0.20 * Math.sin(p * 0.88)) + kickOffsetX,
          h * (0.22 + 0.16 * Math.cos(p * 0.74)) + kickOffsetY,
          coverDim * 0.84 * baseScale,
          rgb1,
          alphaBase,
          alphaBase * 0.62
        );
        drawOrb(
          w * (0.78 + 0.18 * Math.cos(p * 0.79 + 1.4)) - kickOffsetX,
          h * (0.74 + 0.16 * Math.sin(p * 0.84 + 0.8)) - kickOffsetY,
          coverDim * 0.80 * (1 + kickPulse * 0.19),
          rgb2,
          alphaBase * (0.90 + vocalWarmth * 0.08),
          alphaBase * 0.58
        );
        drawOrb(
          w * (0.50 + 0.22 * Math.sin(p * 1.08 + 2.6)) + kickOffsetX * 0.6,
          h * (0.48 + 0.20 * Math.cos(p * 0.98 + 1.9)) + kickOffsetY * 0.7,
          coverDim * 0.74 * (1 + kickPulse * 0.18 + vocalWarmth * 0.07),
          rgb3,
          alphaBase * (0.74 + vocalWarmth * 0.20),
          alphaBase * 0.54
        );
        drawOrb(
          w * (0.70 + 0.16 * Math.cos(p * 0.64 + 4.1)),
          h * (0.22 + 0.14 * Math.sin(p * 0.72 + 3.1)),
          coverDim * 0.66 * (1 + vocalWarmth * 0.18 + kickPulse * 0.08),
          rgbAcc,
          alphaBase * (0.62 + vocalWarmth * 0.22),
          alphaBase * 0.44
        );
      } else {
        // Dark & AMOLED velvety screen-blended nebula: crisp bass kick punch + smooth vocal glow lift
        const baseIntensity = isAmoled ? (isPlaying ? 0.25 : 0.19) : isPlaying ? 0.33 : 0.25;
        const pulseMult = Math.min(
          0.92,
          (baseIntensity + kickPulse * 0.18 + vocalWarmth * 0.16) * brightnessScale
        );

        ctx.globalCompositeOperation = 'screen';
        drawOrb(
          w * (0.22 + 0.22 * Math.sin(p * 0.86)) + kickOffsetX,
          h * (0.22 + 0.16 * Math.cos(p * 0.74)) + kickOffsetY,
          coverDim * 0.86 * (1 + kickPulse * 0.20),
          rgb1,
          pulseMult * 0.96,
          pulseMult * 0.64
        );
        drawOrb(
          w * (0.78 + 0.20 * Math.cos(p * 0.78 + 1.5)) - kickOffsetX,
          h * (0.76 + 0.16 * Math.sin(p * 0.82 + 0.7)) - kickOffsetY,
          coverDim * 0.82 * (1 + kickPulse * 0.22),
          rgb2,
          pulseMult * (0.88 + vocalWarmth * 0.08),
          pulseMult * 0.58
        );
        drawOrb(
          w * (0.48 + 0.24 * Math.sin(p * 1.12 + 2.5)) + kickOffsetX * 0.65,
          h * (0.48 + 0.20 * Math.cos(p * 0.96 + 1.8)) + kickOffsetY * 0.85,
          coverDim * 0.74 * (1 + kickPulse * 0.18 + vocalWarmth * 0.10),
          rgb3,
          pulseMult * (0.74 + vocalWarmth * 0.24),
          pulseMult * 0.52
        );
        drawOrb(
          w * (0.72 + 0.17 * Math.cos(p * 0.64 + 4.2)),
          h * (0.22 + 0.15 * Math.sin(p * 0.72 + 3.0)),
          coverDim * 0.66 * (1 + vocalWarmth * 0.20 + kickPulse * 0.08),
          rgbAcc,
          pulseMult * (0.62 + vocalWarmth * 0.26),
          pulseMult * 0.44
        );
        ctx.globalCompositeOperation = 'source-over';

        // Soft outer atmospheric vignette so colors melt seamlessly into the dark canvas
        const vig = ctx.createRadialGradient(w * 0.5, h * 0.44, Math.min(w, h) * 0.18, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
        vig.addColorStop(0, 'rgba(6, 8, 14, 0)');
        vig.addColorStop(0.68, isAmoled ? 'rgba(2, 2, 5, 0.28)' : 'rgba(8, 10, 18, 0.22)');
        vig.addColorStop(1, isAmoled ? 'rgba(2, 2, 5, 0.68)' : 'rgba(8, 10, 18, 0.48)');
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, w, h);
      }
    };

    // Draw initial frame synchronously so Live Mesh is immediately visible at t=0
    drawFrame(performance.now());

    let rafId = 0;
    let lastDraw = 0;
    const minFrameMs = isPlaying && meshBeatPulse ? 16 : 32;
    const loop = (now: number) => {
      if (now - lastDraw >= minFrameMs) {
        lastDraw = now;
        drawFrame(now);
      }
      rafId = window.requestAnimationFrame(loop);
    };
    rafId = window.requestAnimationFrame(loop);

    return () => {
      window.removeEventListener('resize', syncCanvasDims);
      window.cancelAnimationFrame(rafId);
    };
  }, [
    backgroundStyle,
    c1,
    c2,
    c3,
    cAccent,
    isLight,
    isAmoled,
    isPlaying,
    animationSpeedPct,
    heroAnimations,
    meshBeatPulse,
    meshBrightnessPct,
    meshSensitivityPct,
    meshSyncOffsetMs,
  ]);

  if (backgroundStyle === 'wallpaper' && customWallpaperDataUrl) {
    return (
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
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
      <div
        aria-hidden="true"
        data-mesh-playing={isPlaying ? 'true' : 'false'}
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
        style={{
          background: isLight
            ? `linear-gradient(135deg, ${c1}38 0%, #f5f7fc 48%, ${c2}34 100%)`
            : undefined,
        }}
      >
        <canvas
          ref={canvasRef}
          className="vesper-canvas-mesh h-full w-full block"
        />
      </div>
    );
  }

  // Default: Ambient Glow — crisp radial atmospheric halo visible in Light, Dark, and AMOLED without fragile CSS blur()
  const alphaTop = isLight
    ? isPlaying
      ? '94'
      : '72'
    : isAmoled
    ? isPlaying
      ? '7c'
      : '56'
    : isPlaying
    ? '90'
    : '68';
  const alphaBottom = isLight
    ? isPlaying
      ? '7a'
      : '58'
    : isAmoled
    ? isPlaying
      ? '62'
      : '44'
    : isPlaying
    ? '74'
    : '54';
  const alphaMid = isLight ? '52' : isAmoled ? '3c' : '48';

  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
      <div
        className="absolute -inset-8 transition-[opacity,transform] duration-700 ease-out"
        style={{
          opacity: isPlaying ? 1 : 0.82,
          transform: isPlaying ? 'scale(1.04) translateZ(0)' : 'scale(1) translateZ(0)',
          background: [
            `radial-gradient(circle 68vw at 18% 16%, ${c1}${alphaTop} 0%, ${c1}33 44%, transparent 74%)`,
            `radial-gradient(circle 64vw at 84% 78%, ${c2}${alphaBottom} 0%, ${c2}2a 44%, transparent 74%)`,
            `radial-gradient(circle 54vw at 50% 48%, ${c3}${alphaMid} 0%, transparent 76%)`,
          ].join(', '),
        }}
      />
    </div>
  );
}
