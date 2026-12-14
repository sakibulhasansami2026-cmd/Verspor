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
}: AmbientBackdropProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Music-reactive CSS custom property driver (~28fps throttled, zero React re-renders)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    if (backgroundStyle !== 'mesh-wave' || !isPlaying) {
      el.style.setProperty('--vesper-mesh-energy', isPlaying ? '0.32' : '0');
      el.style.setProperty('--vesper-mesh-beat-scale', isPlaying ? '1.03' : '1');
      return;
    }

    let rafId = 0;
    let lastUpdate = 0;
    let smoothed = 0.25;

    const tick = (now: number) => {
      if (now - lastUpdate >= 36) {
        lastUpdate = now;
        const { left, right } = vesperAudio.getStereoLevels();
        const rms = Math.min(1, Math.max(left, right) * 1.15);
        // Subtle organic cadence fallback if PCM RMS is momentarily silent or WebAudio isn't active
        const organic = 0.24 + 0.14 * Math.sin(now * 0.0024) + 0.08 * Math.cos(now * 0.0041);
        const target = Math.min(1, Math.max(organic, rms));
        smoothed = smoothed * 0.72 + target * 0.28;

        el.style.setProperty('--vesper-mesh-energy', smoothed.toFixed(3));
        el.style.setProperty('--vesper-mesh-beat-scale', (1 + smoothed * 0.28).toFixed(3));
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [backgroundStyle, isPlaying]);

  if (backgroundStyle === 'wallpaper' && customWallpaperDataUrl) {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      >
        <img
          src={customWallpaperDataUrl}
          alt=""
          className="h-full w-full object-cover"
        />
        <div
          className="absolute inset-0"
          style={{
            backgroundColor:
              effectiveThemeMode === 'light'
                ? `rgba(244, 245, 248, ${(wallpaperDimPct / 100).toFixed(2)})`
                : `rgba(7, 8, 12, ${(wallpaperDimPct / 100).toFixed(2)})`,
          }}
        />
      </div>
    );
  }

  const raw1 = palette.primary || accentColor;
  const raw2 = palette.secondary || accentColor;
  const raw3 = palette.tertiary || accentColor;
  const isLight = effectiveThemeMode === 'light';
  const isAmoled = effectiveThemeMode === 'amoled';

  // In Light mode, lift colors into clean luminous pastels so overlapping gradients never muddy into brown/grey
  const c1 = isLight ? liftLightMeshHex(raw1) : raw1;
  const c2 = isLight ? liftLightMeshHex(raw2) : raw2;
  const c3 = isLight ? liftLightMeshHex(raw3) : raw3;
  const cAccent = isLight ? liftLightMeshHex(accentColor) : accentColor;

  if (backgroundStyle === 'mesh-wave') {
    const speedMult = 100 / Math.max(50, animationSpeedPct || 100);
    const orbOpacity = isLight
      ? isPlaying
        ? 0.72
        : 0.50
      : isAmoled
      ? isPlaying
        ? 0.56
        : 0.34
      : isPlaying
      ? 0.74
      : 0.46;

    const stopCore = isLight ? '92' : 'cc';
    const stopMid = isLight ? '54' : '64';
    const stopEdge = isLight ? '1e' : '1a';

    return (
      <div
        ref={containerRef}
        aria-hidden="true"
        data-mesh-playing={isPlaying ? 'true' : 'false'}
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
        style={{
          opacity: orbOpacity,
          filter: isLight ? 'saturate(1.22)' : 'saturate(1.12)',
          background: isLight
            ? `linear-gradient(135deg, ${c1}1e 0%, #f5f7fc 48%, ${c2}1c 100%)`
            : undefined,
          transition: 'opacity 600ms ease',
        }}
      >
        {/* Orb 1: Primary album color sweeping top-left -> center */}
        <div
          className="vesper-mesh-orb vesper-mesh-orb-a"
          style={{
            background: `radial-gradient(circle, ${c1}${stopCore} 0%, ${c1}${stopMid} 40%, ${c1}${stopEdge} 62%, transparent 78%)`,
            animationDuration: `${(11 * speedMult).toFixed(1)}s`,
            animationPlayState: isPlaying ? 'running' : 'paused',
          }}
        />
        {/* Orb 2: Secondary album tone sweeping bottom-right -> mid */}
        <div
          className="vesper-mesh-orb vesper-mesh-orb-b"
          style={{
            background: `radial-gradient(circle, ${c2}${stopCore} 0%, ${c2}${stopMid} 42%, ${c2}${stopEdge} 64%, transparent 78%)`,
            mixBlendMode: isLight ? 'normal' : 'screen',
            animationDuration: `${(14 * speedMult).toFixed(1)}s`,
            animationPlayState: isPlaying ? 'running' : 'paused',
          }}
        />
        {/* Orb 3: Tertiary/Accent energy orb reactive to audio RMS */}
        <div
          className="vesper-mesh-orb vesper-mesh-orb-c"
          style={{
            background: `radial-gradient(circle, ${c3}${stopCore} 0%, ${cAccent}${stopMid} 44%, ${c3}${stopEdge} 66%, transparent 80%)`,
            mixBlendMode: isLight ? 'normal' : 'screen',
            animationDuration: `${(9.5 * speedMult).toFixed(1)}s`,
            animationPlayState: isPlaying ? 'running' : 'paused',
          }}
        />
        {/* Orb 4: Soft highlight aurora rim */}
        <div
          className="vesper-mesh-orb vesper-mesh-orb-d"
          style={{
            background: `radial-gradient(circle, ${cAccent}${stopCore} 0%, ${c1}${stopMid} 46%, transparent 78%)`,
            mixBlendMode: isLight ? 'normal' : 'screen',
            animationDuration: `${(16 * speedMult).toFixed(1)}s`,
            animationPlayState: isPlaying ? 'running' : 'paused',
          }}
        />
      </div>
    );
  }

  // Default: Ambient Glow — calm, smooth atmospheric halo tinted cleanly by active album art
  const alphaTop = isLight ? (isPlaying ? '70' : '48') : isAmoled ? (isPlaying ? '54' : '34') : isPlaying ? '6e' : '48';
  const alphaBottom = isLight ? (isPlaying ? '58' : '38') : isAmoled ? (isPlaying ? '42' : '28') : isPlaying ? '58' : '38';
  const alphaMid = isLight ? '34' : isAmoled ? '22' : '30';

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      <div
        className="absolute -inset-12 transition-[opacity,transform] duration-700 ease-out"
        style={{
          opacity: isPlaying ? 1 : 0.72,
          transform: isPlaying ? 'scale(1.04)' : 'scale(1)',
          background: `radial-gradient(circle 660px at 18% 16%, ${c1}${alphaTop}, transparent 72%), radial-gradient(circle 600px at 84% 78%, ${c2}${alphaBottom}, transparent 72%), radial-gradient(circle 500px at 50% 48%, ${c3}${alphaMid}, transparent 78%)`,
        }}
      />
    </div>
  );
}
