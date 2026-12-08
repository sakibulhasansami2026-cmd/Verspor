import { useState } from 'react';
import { Disc3 } from 'lucide-react';

interface AlbumCoverProps {
  artUrl: string | null;
  title: string;
  dominantColor?: string;
  className?: string;
  size?: 'sm' | 'md' | 'lg';
}

export function AlbumCover({
  artUrl,
  title,
  dominantColor = '#d97706',
  className = '',
  size = 'md',
}: AlbumCoverProps) {
  const [failed, setFailed] = useState(false);

  const iconSize = size === 'sm' ? 'h-5 w-5' : size === 'lg' ? 'h-14 w-14' : 'h-8 w-8';

  if (!artUrl || failed) {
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
    <img
      src={artUrl}
      alt={`${title} album art`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover bg-slate-200 dark:bg-zinc-900 ${className}`}
    />
  );
}
