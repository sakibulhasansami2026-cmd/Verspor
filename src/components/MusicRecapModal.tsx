import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Share2, Sparkles, X } from 'lucide-react';
import {
  hasNativePosterBridge,
  saveNativePosterImage,
  shareNativePosterImage,
} from '../core/androidBridge';
import { computeListeningStats, getContrastTextColor } from '../core/libraryEngine';
import type { Track } from '../core/types';

interface MusicRecapModalProps {
  open: boolean;
  tracks: Track[];
  accentColor: string;
  onClose: () => void;
}

type RecapTheme = 'aurora' | 'midnight' | 'solar';

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 2 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
}

export function MusicRecapModal({
  open,
  tracks,
  accentColor,
  onClose,
}: MusicRecapModalProps) {
  const [theme, setTheme] = useState<RecapTheme>('aurora');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const stats = useMemo(() => computeListeningStats(tracks), [tracks]);
  const topThree = useMemo(
    () =>
      [...tracks]
        .sort((a, b) => b.playCount - a.playCount || b.sampleRateHz - a.sampleRateHz)
        .slice(0, 3),
    [tracks]
  );

  const renderPoster = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const width = 1080;
    const height = 1600;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dom = stats.topTrack?.dominantColor || accentColor || '#3b82f6';
    const isLight = theme === 'solar';

    if (theme === 'aurora') {
      const grad = ctx.createLinearGradient(0, 0, width, height);
      grad.addColorStop(0, '#070b18');
      grad.addColorStop(0.5, '#0f172a');
      grad.addColorStop(1, '#04060d');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      const g1 = ctx.createRadialGradient(220, 260, 40, 240, 280, 620);
      g1.addColorStop(0, `${dom}88`);
      g1.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, width, height);

      const g2 = ctx.createRadialGradient(900, 1280, 40, 900, 1280, 600);
      g2.addColorStop(0, 'rgba(139, 92, 246, 0.35)');
      g2.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, width, height);
    } else if (theme === 'midnight') {
      ctx.fillStyle = '#050507';
      ctx.fillRect(0, 0, width, height);
      const glow = ctx.createRadialGradient(width * 0.5, 220, 20, width * 0.5, 220, 620);
      glow.addColorStop(0, `${dom}44`);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);
    } else {
      const grad = ctx.createLinearGradient(0, 0, width, height);
      grad.addColorStop(0, '#f8fafc');
      grad.addColorStop(1, '#e2e8f0');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
      const tint = ctx.createRadialGradient(width * 0.82, 260, 20, width * 0.8, 280, 620);
      tint.addColorStop(0, `${dom}40`);
      tint.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, width, height);
    }

    const textPrimary = isLight ? '#0f172a' : '#ffffff';
    const textMuted = isLight ? '#475569' : 'rgba(255,255,255,0.68)';
    const cardBg = isLight ? 'rgba(255,255,255,0.78)' : 'rgba(255,255,255,0.06)';
    const cardBorder = isLight ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.14)';

    const pad = 72;
    drawRoundedRect(ctx, pad, pad, width - pad * 2, height - pad * 2, 48);
    ctx.fillStyle = cardBg;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = cardBorder;
    ctx.stroke();

    // Header
    ctx.textBaseline = 'top';
    ctx.fillStyle = dom;
    ctx.font = '700 28px "Space Grotesk", "Inter", system-ui, sans-serif';
    ctx.fillText('2026 AUDIO RECAP', pad + 56, pad + 60);

    ctx.fillStyle = textPrimary;
    ctx.font = '800 66px "Space Grotesk", "Inter", system-ui, sans-serif';
    ctx.fillText('My Lossless Year', pad + 56, pad + 108);

    // Big Hero Minutes Metric
    drawRoundedRect(ctx, pad + 56, pad + 220, width - (pad + 56) * 2, 220, 32);
    ctx.fillStyle = isLight ? 'rgba(15,23,42,0.05)' : 'rgba(255,255,255,0.05)';
    ctx.fill();
    ctx.strokeStyle = cardBorder;
    ctx.stroke();

    ctx.fillStyle = textMuted;
    ctx.font = '600 24px "Inter", system-ui, sans-serif';
    ctx.fillText('TOTAL LISTENING TIME', pad + 92, pad + 256);

    ctx.fillStyle = dom;
    ctx.font = '800 84px "JetBrains Mono", monospace';
    ctx.fillText(`${stats.totalMinutes.toLocaleString()} min`, pad + 92, pad + 300);

    // 3 Stat Tiles
    const tileY = pad + 476;
    const tileGap = 24;
    const tileW = (width - (pad + 56) * 2 - tileGap * 2) / 3;
    const tiles = [
      { label: 'TOTAL PLAYS', value: `${stats.totalPlays}` },
      { label: 'LOSSLESS RATIO', value: `${stats.flacRatioPct}%` },
      { label: 'HI-RES MASTERS', value: `${stats.hiResCount}` },
    ];
    tiles.forEach((tile, idx) => {
      const tx = pad + 56 + idx * (tileW + tileGap);
      drawRoundedRect(ctx, tx, tileY, tileW, 165, 28);
      ctx.fillStyle = isLight ? 'rgba(15,23,42,0.04)' : 'rgba(255,255,255,0.04)';
      ctx.fill();
      ctx.strokeStyle = cardBorder;
      ctx.stroke();

      ctx.fillStyle = textMuted;
      ctx.font = '600 18px "Inter", system-ui, sans-serif';
      ctx.fillText(tile.label, tx + 24, tileY + 28);

      ctx.fillStyle = textPrimary;
      ctx.font = '700 46px "JetBrains Mono", monospace';
      ctx.fillText(tile.value, tx + 24, tileY + 76);
    });

    // Top Artist & Genre Spotlight
    const spotY = tileY + 205;
    drawRoundedRect(ctx, pad + 56, spotY, width - (pad + 56) * 2, 180, 32);
    ctx.fillStyle = isLight ? 'rgba(15,23,42,0.04)' : 'rgba(255,255,255,0.05)';
    ctx.fill();
    ctx.strokeStyle = cardBorder;
    ctx.stroke();

    ctx.fillStyle = textMuted;
    ctx.font = '600 22px "Inter", system-ui, sans-serif';
    ctx.fillText('TOP ARTIST & SIGNATURE GENRE', pad + 92, spotY + 28);

    ctx.fillStyle = textPrimary;
    ctx.font = '700 44px "Space Grotesk", "Inter", system-ui, sans-serif';
    ctx.fillText(
      fitText(ctx, stats.topArtist?.name || 'Local Audiophile Library', width - (pad + 92) * 2),
      pad + 92,
      spotY + 68
    );

    ctx.fillStyle = dom;
    ctx.font = '600 24px "Inter", system-ui, sans-serif';
    ctx.fillText(
      `${stats.topArtist ? `${stats.topArtist.plays} plays` : `${tracks.length} tracks`} · ${
        stats.topGenre ?? 'Lossless Master'
      }`,
      pad + 92,
      spotY + 126
    );

    // Top 3 Rotation Tracks
    const listY = spotY + 225;
    ctx.fillStyle = textMuted;
    ctx.font = '700 22px "Inter", system-ui, sans-serif';
    ctx.fillText('TOP ROTATION TRACKS', pad + 56, listY);

    topThree.forEach((trk, idx) => {
      const rowY = listY + 48 + idx * 124;
      drawRoundedRect(ctx, pad + 56, rowY, width - (pad + 56) * 2, 104, 24);
      ctx.fillStyle = isLight ? 'rgba(15,23,42,0.04)' : 'rgba(255,255,255,0.04)';
      ctx.fill();

      ctx.fillStyle = dom;
      ctx.font = '700 32px "JetBrains Mono", monospace';
      ctx.fillText(`0${idx + 1}`, pad + 88, rowY + 34);

      ctx.fillStyle = textPrimary;
      ctx.font = '700 30px "Inter", system-ui, sans-serif';
      ctx.fillText(fitText(ctx, trk.title, 620), pad + 168, rowY + 22);

      ctx.fillStyle = textMuted;
      ctx.font = '500 22px "Inter", system-ui, sans-serif';
      ctx.fillText(fitText(ctx, `${trk.artist} · ${trk.playCount} plays`, 620), pad + 168, rowY + 60);
    });

    // Footer
    const footerY = height - pad - 88;
    ctx.fillStyle = textMuted;
    ctx.font = '600 22px "JetBrains Mono", monospace';
    ctx.fillText(`${tracks.length} LOCAL TRACKS INDEXED`, pad + 56, footerY);

    ctx.textAlign = 'right';
    ctx.fillStyle = dom;
    ctx.font = '700 26px "Space Grotesk", "Inter", system-ui, sans-serif';
    ctx.fillText('VERSPOR HI-FI', width - pad - 56, footerY);
    ctx.textAlign = 'left';
  }, [stats, topThree, tracks.length, accentColor, theme]);

  useEffect(() => {
    if (open) {
      setFeedback(null);
      setErrorMsg(null);
      renderPoster();
    }
  }, [open, renderPoster]);

  if (!open) return null;

  const getDataUrl = (): string | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    try {
      renderPoster();
      return canvas.toDataURL('image/png');
    } catch {
      return null;
    }
  };

  const handleSave = () => {
    setErrorMsg(null);
    const dataUrl = getDataUrl();
    if (!dataUrl) {
      setErrorMsg('Unable to generate recap poster image.');
      return;
    }
    const fileName = 'verspor_2026_audio_recap.png';
    if (hasNativePosterBridge()) {
      const res = saveNativePosterImage(dataUrl, fileName);
      if (res?.ok) {
        setFeedback(`Saved to Gallery (${res.location || 'Pictures/Verspor'}).`);
      } else {
        setErrorMsg(res?.error || 'Could not save recap poster.');
      }
      return;
    }
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setFeedback('Recap card PNG downloaded.');
  };

  const handleShare = async () => {
    setErrorMsg(null);
    const dataUrl = getDataUrl();
    if (!dataUrl) {
      setErrorMsg('Unable to render recap poster image.');
      return;
    }
    const fileName = 'verspor_2026_audio_recap.png';
    const title = 'My 2026 Verspor Hi-Fi Recap';
    const text = `${stats.totalMinutes} min listened · ${stats.flacRatioPct}% lossless ratio`;

    if (hasNativePosterBridge()) {
      const ok = shareNativePosterImage({ base64Png: dataUrl, fileName, title, text });
      if (ok) {
        setFeedback('Share sheet opened.');
        return;
      }
      handleSave();
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob(async (blob) => {
      if (!blob) {
        handleSave();
        return;
      }
      const file = new File([blob], fileName, { type: 'image/png' });
      const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
      if (typeof nav.share === 'function' && (!nav.canShare || nav.canShare({ files: [file] }))) {
        try {
          await nav.share({ files: [file], title, text });
          setFeedback('Recap card shared.');
          return;
        } catch {
          // User cancelled share; ignore
          return;
        }
      }
      handleSave();
    }, 'image/png');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="2026 Audio Recap Card"
      className="fixed inset-0 z-[75] flex items-center justify-center p-2 sm:p-5 bg-slate-900/45 dark:bg-black/80 backdrop-blur-md"
    >
      <div className="flex w-full max-w-3xl max-h-[94vh] flex-col overflow-hidden rounded-3xl border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-white/[0.08] px-4 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="h-4 w-4 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
            <h3 className="truncate font-display text-base font-bold">2026 Audio Recap Poster</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close recap card builder"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.06]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 md:grid-cols-12 gap-5">
          <div className="md:col-span-6 flex items-center justify-center rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-slate-100 dark:bg-black/40 p-3">
            <canvas
              ref={canvasRef}
              className="w-full max-w-[300px] rounded-2xl shadow-xl border border-white/10"
            />
          </div>

          <div className="md:col-span-6 flex flex-col justify-between gap-4">
            <div className="space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                Poster Theme
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'aurora', label: 'Aurora' },
                    { id: 'midnight', label: 'Midnight' },
                    { id: 'solar', label: 'Paper Light' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTheme(item.id)}
                    className={`min-h-[44px] rounded-xl border text-xs font-semibold transition-colors ${
                      theme === item.id
                        ? 'border-transparent'
                        : 'border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.04]'
                    }`}
                    style={
                      theme === item.id
                        ? { backgroundColor: accentColor, color: getContrastTextColor(accentColor) }
                        : undefined
                    }
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-slate-500 dark:text-zinc-400 leading-relaxed">
                Share your local listening milestones—lossless ratio, Hi-Res track library size, and your top rotation tracks without sending any personal data online.
              </p>
            </div>

            <div className="space-y-2.5">
              {feedback && (
                <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{feedback}</p>
              )}
              {errorMsg && (
                <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{errorMsg}</p>
              )}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleSave}
                  className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-white/[0.12] bg-slate-100 dark:bg-white/[0.08] text-xs font-semibold hover:bg-slate-200 dark:hover:bg-white/[0.14]"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>Save PNG</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleShare()}
                  className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl text-xs font-semibold shadow-lg"
                  style={{ backgroundColor: accentColor, color: getContrastTextColor(accentColor) }}
                >
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                  <span>Share Recap</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
