import { memo, useState } from 'react';
import { Disc3 } from 'lucide-react';

export const V_PLAY_FALLBACK_ART_URL = '/assets/aistudio/Glossy_V_Play_Ribbon_Logo_9d99496d.png';

interface AlbumCoverProps {
  artUrl: string | null;
  title: string;
  dominantColor?: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

export const AlbumCover = memo(function AlbumCover({
  artUrl,
  title,
  dominantColor = '#d97706',
  className = '',
  size = 'md',
}: AlbumCoverProps) {
  const [failedArtUrl, setFailedArtUrl] = useState<string | null>(null);
  const [fallbackFailed, setFallbackFailed] = useState(false);

  const iconSize = size === 'sm' ? 'h-5 w-5' : size === 'lg' ? 'h-14 w-14' : 'h-8 w-8';
  const showFallback = !artUrl || failedArtUrl === artUrl;

  if (showFallback) {
    if (fallbackFailed) {
      return (
        <div
          className={`relative flex items-center justify-center overflow-hidden bg-slate-100 dark:bg-zinc-900 border border-slate-200 dark:border-white/[0.08] ${className}`}
          style={{
            backgroundImage: `radial-gradient(circle at 30% 25%, ${dominantColor}40, rgba(15,17,24,0.88) 78%)`,
          }}
          aria-label={`${title} artwork`}
        >
          <Disc3 className={`${iconSize} text-zinc-200/80`} aria-hidden="true" />
        </div>
      );
    }

    return (
      <div
        className={`relative flex items-center justify-center overflow-hidden bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-white/[0.08] ${className}`}
        style={{
          backgroundImage: `radial-gradient(circle at 30% 25%, ${dominantColor}45, rgba(11,13,20,0.92) 78%)`,
        }}
        aria-label={`${title} artwork`}
      >
        <img
          src={V_PLAY_FALLBACK_ART_URL}
          alt={`${title} default Verspor artwork`}
          draggable={false}
          decoding="async"
          onError={() => setFallbackFailed(true)}
          className="h-[74%] w-[74%] object-contain drop-shadow-[0_6px_14px_rgba(124,58,237,0.35)]"
        />
      </div>
    );
  }

  return (
    <img
      src={artUrl}
      alt={`${title} album art`}
      draggable={false}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailedArtUrl(artUrl)}
      className={`object-cover bg-slate-200 dark:bg-zinc-900 ${className}`}
    />
  );
});
