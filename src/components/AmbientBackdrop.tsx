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

  // Music-reactive CSS custom property driver (~30fps throttled, zero React re-renders)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    if (backgroundStyle !== 'mesh-wave' || !isPlaying) {
      el.style.setProperty('--vesper-mesh-energy', '0');
      el.style.setProperty('--vesper-mesh-beat-scale', '1');
      el.style.setProperty('--vesper-mesh-kick-x', '0px');
      el.style.setProperty('--vesper-mesh-kick-y', '0px');
      el.style.setProperty('--vesper-mesh-pulse', isPlaying ? '0.88' : '0.72');
      return;
    }

    let rafId = 0;
    let lastUpdate = 0;
    let smoothed = 0.25;
    let slowAvg = 0.2;

    const tick = (now: number) => {
      if (now - lastUpdate >= 32) {
        lastUpdate = now;
        const { left, right } = vesperAudio.getStereoLevels();
        const peak = Math.max(left, right);
        const rms = Math.min(1, peak * 1.35);
        // Gentle harmonic carrier guarantees smooth motion even during quiet bridges
        const harmonic = 0.22 + 0.14 * Math.sin(now * 0.0028) + 0.09 * Math.cos(now * 0.0046);
        const target = Math.min(1, Math.max(harmonic, rms));

        smoothed = smoothed * 0.62 + target * 0.38;
        slowAvg = slowAvg * 0.9 + smoothed * 0.1;
        const kick = Math.max(0, smoothed - slowAvg);
        const beatEnergy = Math.min(1, smoothed * 0.8 + kick * 1.4);

        const stereoBalance = Math.max(-1, Math.min(1, (right - left) * 2.4));
        const kickX = Math.round((stereoBalance * 24 + Math.sin(now * 0.0032) * (10 + beatEnergy * 18)) * 10) / 10;
        const kickY = Math.round((Math.cos(now * 0.0026) * (10 + beatEnergy * 20) - kick * 24) * 10) / 10;
        const beatScale = 1 + beatEnergy * 0.44;
        const pulseOpacity = Math.min(1, 0.72 + beatEnergy * 0.28);

        el.style.setProperty('--vesper-mesh-energy', beatEnergy.toFixed(3));
        el.style.setProperty('--vesper-mesh-beat-scale', beatScale.toFixed(3));
        el.style.setProperty('--vesper-mesh-kick-x', `${kickX}px`);
        el.style.setProperty('--vesper-mesh-kick-y', `${kickY}px`);
        el.style.setProperty('--vesper-mesh-pulse', pulseOpacity.toFixed(3));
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
        ? 0.82
        : 0.56
      : isAmoled
      ? isPlaying
        ? 0.68
        : 0.38
      : isPlaying
      ? 0.84
      : 0.50;

    const stopCore = isLight ? 'b8' : 'e6';
    const stopMid = isLight ? '68' : '82';
    const stopEdge = isLight ? '24' : '22';

    return (
      <div
        ref={containerRef}
        aria-hidden="true"
        data-mesh-playing={isPlaying ? 'true' : 'false'}
        className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
        style={{
          opacity: orbOpacity,
          filter: isLight ? 'saturate(1.28)' : 'saturate(1.2)',
          background: isLight
            ? `linear-gradient(135deg, ${c1}24 0%, #f5f7fc 48%, ${c2}22 100%)`
            : undefined,
          transition: 'opacity 500ms ease',
        }}
      >
        {/* Orb 1: Primary album color sweeping diagonally across canvas */}
        <div
          className="vesper-mesh-orb vesper-mesh-orb-a"
          style={{
            background: `radial-gradient(circle, ${c1}${stopCore} 0%, ${c1}${stopMid} 38%, ${c1}${stopEdge} 62%, transparent 78%)`,
            animationDuration: `${(6.8 * speedMult).toFixed(1)}s`,
            animationPlayState: isPlaying ? 'running' : 'paused',
          }}
        />
        {/* Orb 2: Secondary album tone sweeping in counter-orbit */}
        <div
          className="vesper-mesh-orb vesper-mesh-orb-b"
          style={{
            background: `radial-gradient(circle, ${c2}${stopCore} 0%, ${c2}${stopMid} 40%, ${c2}${stopEdge} 64%, transparent 78%)`,
            mixBlendMode: isLight ? 'normal' : 'screen',
            animationDuration: `${(8.4 * speedMult).toFixed(1)}s`,
            animationPlayState: isPlaying ? 'running' : 'paused',
          }}
        />
        {/* Orb 3: Tertiary/Accent beat-reactive wave core */}
        <div
          className="vesper-mesh-orb vesper-mesh-orb-c"
          style={{
            background: `radial-gradient(circle, ${c3}${stopCore} 0%, ${cAccent}${stopMid} 42%, ${c3}${stopEdge} 66%, transparent 80%)`,
            mixBlendMode: isLight ? 'normal' : 'screen',
            opacity: 'var(--vesper-mesh-pulse, 1)',
            animationDuration: `${(5.6 * speedMult).toFixed(1)}s`,
            animationPlayState: isPlaying ? 'running' : 'paused',
          }}
        />
        {/* Orb 4: Soft highlight aurora ribbon */}
        <div
          className="vesper-mesh-orb vesper-mesh-orb-d"
          style={{
            background: `radial-gradient(circle, ${cAccent}${stopCore} 0%, ${c1}${stopMid} 44%, transparent 78%)`,
            mixBlendMode: isLight ? 'normal' : 'screen',
            opacity: 'var(--vesper-mesh-pulse, 0.9)',
            animationDuration: `${(9.6 * speedMult).toFixed(1)}s`,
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
