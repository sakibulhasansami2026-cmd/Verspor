import type { Track } from '../core/types';

export interface MediaSessionHandlers {
  onPlay: () => void;
  onPause: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeekTo: (sec: number) => void;
  onSeekBy: (deltaSec: number) => void;
}

const fallbackArtCache = new Map<string, string>();

function getFallbackArtworkUrl(title: string, colorHex: string): string {
  const key = `${title}::${colorHex}`;
  const cached = fallbackArtCache.get(key);
  if (cached) return cached;

  const letter = (title.trim().charAt(0) || 'V').toUpperCase().replace(/[^A-Z0-9]/g, 'V');

  // Android SystemUI MediaStyle notifications & lock screen widgets require raster PNG/JPEG (not SVG)
  if (typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 512;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const grad = ctx.createLinearGradient(0, 0, 512, 512);
        grad.addColorStop(0, colorHex || '#f59e0b');
        grad.addColorStop(1, '#0b0d14');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, 512, 512);

        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(256, 256, 150, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 170px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(letter, 256, 270);

        const pngUrl = canvas.toDataURL('image/png');
        if (pngUrl.startsWith('data:image/png')) {
          fallbackArtCache.set(key, pngUrl);
          return pngUrl;
        }
      }
    } catch {
      // Fall through to SVG fallback
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${colorHex}"/><stop offset="100%" stop-color="#0b0d14"/>
    </linearGradient></defs>
    <rect width="512" height="512" rx="48" fill="url(#g)"/>
    <circle cx="256" cy="256" r="150" fill="none" stroke="rgba(255,255,255,0.22)" stroke-width="6"/>
    <text x="256" y="292" text-anchor="middle" fill="white" font-family="sans-serif" font-size="170" font-weight="700">${letter}</text>
  </svg>`;
  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  fallbackArtCache.set(key, url);
  return url;
}

export const V_PLAY_MEDIA_ARTWORK_PATH = '/assets/aistudio/Glossy_V_Play_Ribbon_Logo_9d99496d.png';

export function resolveAbsoluteArtworkUrl(track: Track): string {
  if (track.artUrl) {
    if (track.artUrl.startsWith('blob:') || track.artUrl.startsWith('data:') || track.artUrl.startsWith('http')) {
      return track.artUrl;
    }
    if (typeof window !== 'undefined') {
      try {
        return new URL(track.artUrl, window.location.origin).href;
      } catch {
        // Fallback below
      }
    }
  }
  if (typeof window !== 'undefined') {
    try {
      return new URL(V_PLAY_MEDIA_ARTWORK_PATH, window.location.origin).href;
    } catch {
      // Fall through to canvas/SVG fallback
    }
  }
  return getFallbackArtworkUrl(track.album || track.title, track.dominantColor || '#f59e0b');
}

export function isMediaSessionSupported(): boolean {
  return typeof navigator !== 'undefined' && 'mediaSession' in navigator;
}

export function registerMediaSessionHandlers(handlers: MediaSessionHandlers): () => void {
  if (!isMediaSessionSupported()) return () => {};
  const ms = navigator.mediaSession;

  const safeSet = (action: MediaSessionAction, fn: MediaSessionActionHandler | null) => {
    try {
      ms.setActionHandler(action, fn);
    } catch {
      // Action not supported on this browser
    }
  };

  safeSet('play', () => handlers.onPlay());
  safeSet('pause', () => handlers.onPause());
  safeSet('previoustrack', () => handlers.onPrev());
  safeSet('nexttrack', () => handlers.onNext());
  safeSet('seekto', (details) => {
    if (typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
      handlers.onSeekTo(Math.max(0, details.seekTime));
    }
  });
  safeSet('seekbackward', (details) => {
    handlers.onSeekBy(-(details.seekOffset || 10));
  });
  safeSet('seekforward', (details) => {
    handlers.onSeekBy(details.seekOffset || 10);
  });
  safeSet('stop', () => handlers.onPause());

  return () => {
    safeSet('play', null);
    safeSet('pause', null);
    safeSet('previoustrack', null);
    safeSet('nexttrack', null);
    safeSet('seekto', null);
    safeSet('seekbackward', null);
    safeSet('seekforward', null);
    safeSet('stop', null);
  };
}

export function syncMediaSessionMetadata(track: Track | null, isPlaying: boolean): void {
  if (!isMediaSessionSupported()) return;
  const ms = navigator.mediaSession;

  if (!track) {
    ms.metadata = null;
    ms.playbackState = 'none';
    return;
  }

  ms.playbackState = isPlaying ? 'playing' : 'paused';

  if (typeof MediaMetadata !== 'undefined') {
    const artSrc = resolveAbsoluteArtworkUrl(track);
    const inferredType = artSrc.startsWith('data:image/jpeg') || /\.jpe?g(\?|$)/i.test(artSrc)
      ? 'image/jpeg'
      : artSrc.startsWith('data:image/webp') || /\.webp(\?|$)/i.test(artSrc)
      ? 'image/webp'
      : artSrc.startsWith('data:image/svg+xml')
      ? 'image/svg+xml'
      : artSrc.startsWith('data:image/png') || /\.png(\?|$)/i.test(artSrc)
      ? 'image/png'
      : undefined;

    ms.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: `${track.album} · ${track.codec}`,
      artwork: [
        { src: artSrc, sizes: '96x96', ...(inferredType ? { type: inferredType } : {}) },
        { src: artSrc, sizes: '192x192', ...(inferredType ? { type: inferredType } : {}) },
        { src: artSrc, sizes: '512x512', ...(inferredType ? { type: inferredType } : {}) },
      ],
    });
  }
}

export function syncMediaSessionPosition(
  durationSec: number,
  positionSec: number,
  playbackRate = 1
): void {
  if (!isMediaSessionSupported()) return;
  const ms = navigator.mediaSession;
  if (typeof ms.setPositionState !== 'function') return;
  const safeDuration = Math.max(0.1, Number.isFinite(durationSec) ? durationSec : 1);
  const safePosition = Math.min(safeDuration, Math.max(0, Number.isFinite(positionSec) ? positionSec : 0));
  const safeRate = Math.max(0.25, Math.min(4, Number.isFinite(playbackRate) ? playbackRate : 1));
  try {
    ms.setPositionState({
      duration: safeDuration,
      playbackRate: safeRate,
      position: safePosition,
    });
  } catch {
    // Ignore position sync errors in unsupported WebViews
  }
}
