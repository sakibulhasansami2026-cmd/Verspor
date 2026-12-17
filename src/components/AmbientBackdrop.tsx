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
}: AmbientBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animStateRef = useRef({
    phase: 0.4,
    smoothed: 0.16,
    slowAvg: 0.15,
    kick: 0,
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
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const rgb1 = hexToRgbTuple(c1);
    const rgb2 = hexToRgbTuple(c2);
    const rgb3 = hexToRgbTuple(c3);
    const rgbAcc = hexToRgbTuple(cAccent);

    const syncCanvasDims = () => {
      const vw = Math.max(320, window.innerWidth || 390);
      const vh = Math.max(480, window.innerHeight || 844);
      const baseW = 240;
      const baseH = Math.max(180, Math.min(440, Math.round((baseW * vh) / vw)));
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
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(16, radius));
      grad.addColorStop(0, rgbaFromTuple(rgb, coreAlpha));
      grad.addColorStop(0.45, rgbaFromTuple(rgb, midAlpha));
      grad.addColorStop(0.82, rgbaFromTuple(rgb, midAlpha * 0.22));
      grad.addColorStop(1, rgbaFromTuple(rgb, 0));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    };

    const drawFrame = (now: number) => {
      const state = animStateRef.current;
      const dtSec = state.lastTickMs > 0 ? Math.min(0.12, (now - state.lastTickMs) / 1000) : 0.032;
      state.lastTickMs = now;

      const userSpeed = Math.max(0.5, Math.min(1.6, (animationSpeedPct || 100) / 100));
      const motionRate = heroAnimations ? (isPlaying ? 1.0 : 0.34) * userSpeed : 0.14;

      if (isPlaying && meshBeatPulse) {
        const { left, right } = vesperAudio.getReactiveBeatLevels(now);
        const peak = Math.max(left, right);
        const harmonic = 0.26 + 0.14 * Math.sin(now * 0.0026) + 0.08 * Math.cos(now * 0.0044);
        const target = Math.min(1, Math.max(harmonic, peak * 1.15));
        state.smoothed = state.smoothed * 0.64 + target * 0.36;
        state.slowAvg = state.slowAvg * 0.9 + state.smoothed * 0.1;
        state.kick = Math.max(0, state.smoothed - state.slowAvg);
        const stereoTarget = Math.max(-1, Math.min(1, (right - left) * 2.2));
        state.stereo = state.stereo * 0.72 + stereoTarget * 0.28;
      } else if (!meshBeatPulse) {
        state.smoothed = 0;
        state.slowAvg = 0;
        state.kick = 0;
        state.stereo = 0;
      } else {
        const idleBreath = 0.14 + 0.06 * Math.sin(now * 0.0014);
        state.smoothed = state.smoothed * 0.9 + idleBreath * 0.1;
        state.kick = state.kick * 0.85;
        state.stereo = state.stereo * 0.85;
      }

      const beat = meshBeatPulse ? Math.min(1, state.smoothed * 0.78 + state.kick * 1.55) : 0;
      state.phase += dtSec * (0.58 + beat * 0.72) * motionRate;
      const p = state.phase;

      const w = canvas.width;
      const h = canvas.height;
      const minDim = Math.min(w, h);
      const kickOffsetX = state.stereo * w * 0.09;
      const kickOffsetY = -state.kick * h * 0.08;

      ctx.clearRect(0, 0, w, h);

      if (isLight) {
        // Luminous watercolor mesh wash for Daylight clarity (no 'screen' washout on bright paper)
        ctx.globalCompositeOperation = 'source-over';
        const baseScale = 1 + beat * 0.24;
        const alphaBoost = isPlaying ? 0.66 + beat * 0.22 : 0.56;

        drawOrb(
          w * (0.24 + 0.22 * Math.sin(p * 0.92)) + kickOffsetX,
          h * (0.22 + 0.18 * Math.cos(p * 0.78)) + kickOffsetY,
          minDim * 0.92 * baseScale,
          rgb1,
          alphaBoost,
          alphaBoost * 0.56
        );
        drawOrb(
          w * (0.78 + 0.20 * Math.cos(p * 0.81 + 1.4)) - kickOffsetX,
          h * (0.74 + 0.18 * Math.sin(p * 0.88 + 0.8)) - kickOffsetY,
          minDim * 0.88 * (1 + beat * 0.28),
          rgb2,
          alphaBoost * 0.94,
          alphaBoost * 0.52
        );
        drawOrb(
          w * (0.52 + 0.25 * Math.sin(p * 1.15 + 2.6)) + kickOffsetX * 0.6,
          h * (0.48 + 0.22 * Math.cos(p * 1.05 + 1.9)) + kickOffsetY * 0.8,
          minDim * 0.78 * (1 + beat * 0.34),
          rgb3,
          alphaBoost * 0.82,
          alphaBoost * 0.44
        );
        drawOrb(
          w * (0.72 + 0.18 * Math.cos(p * 0.66 + 4.1)),
          h * (0.20 + 0.16 * Math.sin(p * 0.74 + 3.1)),
          minDim * 0.72 * (1 + beat * 0.24),
          rgbAcc,
          alphaBoost * 0.68,
          alphaBoost * 0.34
        );
      } else {
        // Dark & AMOLED rich screen-blended nebula waves
        const baseIntensity = isAmoled ? (isPlaying ? 0.62 : 0.42) : isPlaying ? 0.76 : 0.50;
        const pulseMult = Math.min(1, baseIntensity + beat * 0.26);

        ctx.globalCompositeOperation = 'source-over';
        drawOrb(
          w * (0.22 + 0.24 * Math.sin(p * 0.92)) + kickOffsetX,
          h * (0.22 + 0.18 * Math.cos(p * 0.78)) + kickOffsetY,
          minDim * 0.96 * (1 + beat * 0.28),
          rgb1,
          pulseMult * 0.92,
          pulseMult * 0.48
        );

        ctx.globalCompositeOperation = 'screen';
        drawOrb(
          w * (0.78 + 0.22 * Math.cos(p * 0.82 + 1.5)) - kickOffsetX,
          h * (0.76 + 0.18 * Math.sin(p * 0.88 + 0.7)) - kickOffsetY,
          minDim * 0.92 * (1 + beat * 0.32),
          rgb2,
          pulseMult * 0.88,
          pulseMult * 0.45
        );
        drawOrb(
          w * (0.48 + 0.26 * Math.sin(p * 1.18 + 2.5)) + kickOffsetX * 0.7,
          h * (0.48 + 0.24 * Math.cos(p * 1.02 + 1.8)) + kickOffsetY,
          minDim * 0.82 * (1 + beat * 0.38),
          rgb3,
          pulseMult * 0.84,
          pulseMult * 0.42
        );
        drawOrb(
          w * (0.74 + 0.19 * Math.cos(p * 0.68 + 4.2)),
          h * (0.22 + 0.17 * Math.sin(p * 0.76 + 3.0)),
          minDim * 0.76 * (1 + beat * 0.26),
          rgbAcc,
          pulseMult * 0.72,
          pulseMult * 0.34
        );
      }
    };

    // Draw initial frame synchronously so Live Mesh is immediately visible at t=0
    drawFrame(performance.now());

    let rafId = 0;
    let lastDraw = 0;
    const loop = (now: number) => {
      if (now - lastDraw >= 32) {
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
  }, [backgroundStyle, c1, c2, c3, cAccent, isLight, isAmoled, isPlaying, animationSpeedPct, heroAnimations, meshBeatPulse]);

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
