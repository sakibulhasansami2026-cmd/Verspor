import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Download, Share2, Sparkles, X } from 'lucide-react';
import {
  hasNativePosterBridge,
  saveNativePosterImage,
  shareNativePosterImage,
} from '../core/androidBridge';
import { formatSampleRate, getContrastTextColor, parseLrc } from '../core/libraryEngine';
import type { Track } from '../core/types';
import { V_PLAY_FALLBACK_ART_URL } from './AlbumCover';

export type ShareCardTheme = 'crystal' | 'vinyl' | 'material';
export type ShareCardAspect = 'portrait' | 'square';

interface ShareCardModalProps {
  open: boolean;
  track: Track | null;
  currentTimeSec: number;
  accentColor: string;
  onClose: () => void;
}

function isSameOriginAssetUrl(src: string): boolean {
  if (src.startsWith('data:') || src.startsWith('blob:') || src.startsWith('/')) {
    return true;
  }
  if (typeof window !== 'undefined' && src.startsWith(window.location.origin)) {
    return true;
  }
  return false;
}

function loadImageWithFallback(primaryUrl: string | null): Promise<HTMLImageElement | null> {
  const tryLoad = (src: string): Promise<HTMLImageElement | null> =>
    new Promise((resolve) => {
      const img = new Image();
      let settled = false;
      const done = (result: HTMLImageElement | null) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(result);
      };
      const timer = window.setTimeout(() => done(null), 4000);
      if (!isSameOriginAssetUrl(src)) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => done(img);
      img.onerror = () => done(null);
      img.src = src;
    });

  return (async () => {
    if (primaryUrl) {
      const first = await tryLoad(primaryUrl);
      if (first) return first;
    }
    return tryLoad(V_PLAY_FALLBACK_ART_URL);
  })();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length >= maxLines) break;
    }
  }
  if (lines.length < maxLines) {
    lines.push(current);
  }
  return lines.slice(0, maxLines);
}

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

export function ShareCardModal({
  open,
  track,
  currentTimeSec,
  accentColor,
  onClose,
}: ShareCardModalProps) {
  const [cardTheme, setCardTheme] = useState<ShareCardTheme>('crystal');
  const [aspect, setAspect] = useState<ShareCardAspect>('portrait');
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [customQuote, setCustomQuote] = useState('');
  const [artImage, setArtImage] = useState<HTMLImageElement | null>(null);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const lyricRows = useMemo(() => {
    if (!track) return [];
    const lrc = parseLrc(track.lrcLyrics, track.lyricsOffsetMs ?? 0);
    if (lrc.length > 0) return lrc.map((l) => l.text);
    if (track.plainLyrics?.trim()) {
      return track.plainLyrics
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
    }
    return [];
  }, [track]);

  useEffect(() => {
    if (!open || !track) return;
    let active = true;
    void loadImageWithFallback(track.artUrl).then((img) => {
      if (active) setArtImage(img);
    });

    if (lyricRows.length > 0) {
      const parsed = parseLrc(track.lrcLyrics, track.lyricsOffsetMs ?? 0);
      let startIdx = 0;
      if (parsed.length > 0) {
        const hit = parsed.findIndex((l, i) => {
          const next = parsed[i + 1];
          return l.timeSec <= currentTimeSec && (!next || next.timeSec > currentTimeSec);
        });
        if (hit >= 0) startIdx = hit;
      }
      const nextSel = [startIdx];
      if (startIdx + 1 < lyricRows.length) nextSel.push(startIdx + 1);
      setSelectedIndices(nextSel);
      setCustomQuote('');
    } else {
      setSelectedIndices([]);
      setCustomQuote(`${track.title} — ${track.artist}`);
    }
    setShareFeedback(null);
    setShareError(null);
    return () => {
      active = false;
    };
  }, [open, track, lyricRows.length]);

  const quoteLines = useMemo(() => {
    if (lyricRows.length > 0 && selectedIndices.length > 0) {
      return [...selectedIndices]
        .sort((a, b) => a - b)
        .map((idx) => lyricRows[idx])
        .filter(Boolean);
    }
    return customQuote
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  }, [lyricRows, selectedIndices, customQuote]);

  const renderPoster = useCallback(
    (skipArtwork = false) => {
      const canvas = canvasRef.current;
      if (!canvas || !track) return;
      const width = 1080;
      const height = aspect === 'portrait' ? 1350 : 1080;
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dom = track.dominantColor || accentColor || '#3b82f6';

      // Backdrop
      if (cardTheme === 'crystal') {
        const grad = ctx.createLinearGradient(0, 0, width, height);
        grad.addColorStop(0, '#090b12');
        grad.addColorStop(0.55, '#121827');
        grad.addColorStop(1, '#07090f');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);

        const glow = ctx.createRadialGradient(width * 0.25, height * 0.2, 40, width * 0.35, height * 0.25, 680);
        glow.addColorStop(0, `${dom}88`);
        glow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, width, height);
      } else if (cardTheme === 'vinyl') {
        ctx.fillStyle = '#09090b';
        ctx.fillRect(0, 0, width, height);
        const glow = ctx.createRadialGradient(width * 0.72, height * 0.24, 30, width * 0.72, height * 0.24, 540);
        glow.addColorStop(0, `${dom}55`);
        glow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, width, height);
      } else {
        const grad = ctx.createLinearGradient(0, 0, 0, height);
        grad.addColorStop(0, '#f8fafc');
        grad.addColorStop(1, '#e2e8f0');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);

        const tint = ctx.createRadialGradient(width * 0.8, height * 0.12, 20, width * 0.78, height * 0.18, 620);
        tint.addColorStop(0, `${dom}38`);
        tint.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = tint;
        ctx.fillRect(0, 0, width, height);
      }

      const isLight = cardTheme === 'material';
      const textPrimary = isLight ? '#0f172a' : '#ffffff';
      const textSecondary = isLight ? '#475569' : 'rgba(255,255,255,0.72)';

      // Outer glass/tonal frame
      const pad = 72;
      drawRoundedRect(ctx, pad, pad, width - pad * 2, height - pad * 2, 48);
      ctx.fillStyle = isLight ? 'rgba(255,255,255,0.78)' : 'rgba(255,255,255,0.06)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = isLight ? 'rgba(15,23,42,0.1)' : 'rgba(255,255,255,0.16)';
      ctx.stroke();

      // Header row: Artwork + Track Meta
      const artSize = aspect === 'portrait' ? 240 : 200;
      const artX = pad + 48;
      const artY = pad + 48;

      if (cardTheme === 'vinyl') {
        const discCx = artX + artSize * 0.92;
        const discCy = artY + artSize / 2;
        const discR = artSize * 0.48;
        ctx.beginPath();
        ctx.arc(discCx, discCy, discR, 0, Math.PI * 2);
        ctx.fillStyle = '#18181b';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(discCx, discCy, discR * 0.34, 0, Math.PI * 2);
        ctx.fillStyle = dom;
        ctx.fill();
      }

      ctx.save();
      drawRoundedRect(ctx, artX, artY, artSize, artSize, 28);
      ctx.clip();
      if (artImage && !skipArtwork) {
        const scale = Math.max(artSize / artImage.width, artSize / artImage.height);
        const dw = artImage.width * scale;
        const dh = artImage.height * scale;
        ctx.drawImage(artImage, artX + (artSize - dw) / 2, artY + (artSize - dh) / 2, dw, dh);
      } else {
        const fallbackGrad = ctx.createLinearGradient(artX, artY, artX + artSize, artY + artSize);
        fallbackGrad.addColorStop(0, dom);
        fallbackGrad.addColorStop(1, '#1e1b4b');
        ctx.fillStyle = fallbackGrad;
        ctx.fillRect(artX, artY, artSize, artSize);
      }
      ctx.restore();

      const metaX = artX + artSize + (cardTheme === 'vinyl' ? 76 : 40);
      const metaMaxW = width - pad - 48 - metaX;
      ctx.textBaseline = 'top';
      ctx.fillStyle = textPrimary;
      ctx.font = '700 40px "Space Grotesk", "Inter", system-ui, sans-serif';
      const titleLines = wrapTextLines(ctx, track.title, metaMaxW, 2);
      titleLines.forEach((line, idx) => {
        ctx.fillText(line, metaX, artY + 18 + idx * 48);
      });

      ctx.fillStyle = textSecondary;
      ctx.font = '500 28px "Inter", system-ui, sans-serif';
      const artistY = artY + 26 + titleLines.length * 48;
      const artistLines = wrapTextLines(ctx, track.artist, metaMaxW, 1);
      ctx.fillText(artistLines[0] ?? track.artist, metaX, artistY);

      ctx.fillStyle = dom;
      ctx.font = '600 22px "Inter", system-ui, sans-serif';
      const albumLines = wrapTextLines(ctx, track.album || 'Lossless Master', metaMaxW, 1);
      ctx.fillText(albumLines[0] ?? '', metaX, artistY + 42);

      // Lyrics quote block
      const quoteTop = artY + artSize + (aspect === 'portrait' ? 84 : 58);
      const quoteBottomLimit = height - pad - 140;
      const quoteMaxW = width - (pad + 56) * 2;
      const quoteX = pad + 56;

      ctx.fillStyle = dom;
      ctx.font = '700 72px Georgia, serif';
      ctx.fillText('“', quoteX, quoteTop - 32);

      ctx.fillStyle = textPrimary;
      const fontSize = aspect === 'portrait' ? 44 : 38;
      const lineHeight = Math.round(fontSize * 1.42);
      ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", "Inter", system-ui, sans-serif`;

      let cursorY = quoteTop + 36;
      const displayLines = quoteLines.length > 0 ? quoteLines : [track.title];
      for (const q of displayLines) {
        const wrapped = wrapTextLines(ctx, q, quoteMaxW, 3);
        for (const wl of wrapped) {
          if (cursorY + lineHeight > quoteBottomLimit) break;
          ctx.fillText(wl, quoteX, cursorY);
          cursorY += lineHeight;
        }
        cursorY += 12;
        if (cursorY > quoteBottomLimit) break;
      }

      // Bottom Spec & Branding Footer
      const footerY = height - pad - 92;
      ctx.strokeStyle = isLight ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(pad + 48, footerY - 24);
      ctx.lineTo(width - pad - 48, footerY - 24);
      ctx.stroke();

      const specText = `${track.codec} · ${
        track.bitDepth === 1 ? '1-bit DSD' : `${track.bitDepth}-bit`
      } / ${formatSampleRate(track.sampleRateHz)}`;
      ctx.fillStyle = textSecondary;
      ctx.font = '600 22px "JetBrains Mono", monospace';
      ctx.fillText(specText, pad + 48, footerY);

      ctx.textAlign = 'right';
      ctx.fillStyle = dom;
      ctx.font = '700 24px "Space Grotesk", "Inter", system-ui, sans-serif';
      ctx.fillText('VERSPOR HI-FI', width - pad - 48, footerY);
      ctx.textAlign = 'left';
    },
    [track, aspect, cardTheme, accentColor, artImage, quoteLines]
  );

  useEffect(() => {
    if (open) {
      renderPoster();
    }
  }, [open, renderPoster]);

  if (!open || !track) return null;

  const toggleLineSelection = (idx: number) => {
    setSelectedIndices((prev) => {
      if (prev.includes(idx)) {
        return prev.length > 1 ? prev.filter((x) => x !== idx) : prev;
      }
      if (prev.length >= 4) {
        return [...prev.slice(1), idx];
      }
      return [...prev, idx];
    });
  };

  const getSafePosterFileName = () => {
    const clean = track.title.replace(/[^\w\-]+/g, '_').replace(/^_+|_+$/g, '');
    return `${clean || 'verspor_lyric'}_verspor_card.png`;
  };

  const exportCanvasDataUrl = (): string | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    try {
      renderPoster(false);
      return canvas.toDataURL('image/png');
    } catch {
      try {
        renderPoster(true);
        return canvas.toDataURL('image/png');
      } catch {
        return null;
      }
    }
  };

  const handleDownloadPng = () => {
    setShareError(null);
    const dataUrl = exportCanvasDataUrl();
    if (!dataUrl) {
      setShareError('Could not render poster image.');
      return;
    }
    const fileName = getSafePosterFileName();

    if (hasNativePosterBridge()) {
      const nativeRes = saveNativePosterImage(dataUrl, fileName);
      if (nativeRes?.ok) {
        setShareFeedback(`Saved to Gallery (${nativeRes.location || 'Pictures/Verspor'}).`);
        return;
      }
      setShareFeedback(null);
      setShareError(nativeRes?.error || 'Could not save poster to phone gallery.');
      return;
    }

    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setShareFeedback('Poster PNG downloaded.');
  };

  const handleNativeShare = async () => {
    setShareError(null);
    const dataUrl = exportCanvasDataUrl();
    if (!dataUrl) {
      setShareError('Could not render poster image.');
      return;
    }
    const fileName = getSafePosterFileName();
    const shareTitle = `${track.title} — ${track.artist}`;
    const shareText = quoteLines.join(' / ');

    if (hasNativePosterBridge()) {
      const shared = shareNativePosterImage({
        base64Png: dataUrl,
        fileName,
        title: shareTitle,
        text: shareText,
      });
      if (shared) {
        setShareFeedback('Android share sheet opened.');
        return;
      }
      // Fall back to gallery save inside APK if share chooser cannot open
      handleDownloadPng();
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob(async (blob) => {
      if (!blob) {
        handleDownloadPng();
        return;
      }
      const file = new File([blob], fileName, { type: 'image/png' });
      const nav = navigator as Navigator & {
        canShare?: (data: ShareData) => boolean;
      };
      if (typeof nav.share === 'function' && (!nav.canShare || nav.canShare({ files: [file] }))) {
        try {
          await nav.share({
            files: [file],
            title: shareTitle,
            text: shareText,
          });
          setShareFeedback('Shared poster card.');
          return;
        } catch {
          // User cancelled or share unsupported; fall back to download
        }
      }
      handleDownloadPng();
    }, 'image/png');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Create poster card for ${track.title}`}
      className="fixed inset-0 z-[70] flex items-center justify-center p-2 sm:p-5 bg-slate-900/35 dark:bg-black/75 backdrop-blur-md"
    >
      <div className="flex w-full max-w-4xl max-h-[94vh] flex-col overflow-hidden rounded-3xl border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 shadow-2xl">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-white/[0.08] px-4 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles className="h-4 w-4 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
            <h3 className="truncate font-display text-base font-bold">Lyric &amp; Track Poster Card</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share card builder"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.06]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Content Split */}
        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left Canvas Preview */}
          <div className="lg:col-span-6 flex flex-col items-center justify-center rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-slate-100 dark:bg-black/40 p-3">
            <canvas
              ref={canvasRef}
              className="w-full max-w-[340px] rounded-2xl shadow-xl border border-white/10"
            />
          </div>

          {/* Right Controls */}
          <div className="lg:col-span-6 flex flex-col gap-4">
            {/* Theme & Aspect */}
            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                Card Style &amp; Format
              </div>
              <div className="grid grid-cols-3 gap-2">
                {([
                  { id: 'crystal', label: 'Crystal Glass' },
                  { id: 'vinyl', label: 'Midnight Vinyl' },
                  { id: 'material', label: 'Material Tonal' },
                ] as const).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setCardTheme(t.id)}
                    className={`min-h-[44px] rounded-xl border px-2 text-xs font-semibold transition-colors ${
                      cardTheme === t.id
                        ? 'border-transparent'
                        : 'border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.04]'
                    }`}
                    style={
                      cardTheme === t.id
                        ? { backgroundColor: accentColor, color: getContrastTextColor(accentColor) }
                        : undefined
                    }
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setAspect('portrait')}
                  className={`min-h-[40px] rounded-xl border text-xs font-medium ${
                    aspect === 'portrait'
                      ? 'border-blue-500 bg-blue-500/10 text-blue-600 dark:text-blue-300'
                      : 'border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.04]'
                  }`}
                >
                  Portrait (4:5)
                </button>
                <button
                  type="button"
                  onClick={() => setAspect('square')}
                  className={`min-h-[40px] rounded-xl border text-xs font-medium ${
                    aspect === 'square'
                      ? 'border-blue-500 bg-blue-500/10 text-blue-600 dark:text-blue-300'
                      : 'border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.04]'
                  }`}
                >
                  Square (1:1)
                </button>
              </div>
            </div>

            {/* Lyric Selector or Custom Quote */}
            <div className="space-y-2 flex-1 flex flex-col min-h-0">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                  {lyricRows.length > 0 ? 'Pick 1–4 Lyric Lines' : 'Custom Quote'}
                </span>
                {lyricRows.length > 0 && (
                  <span className="text-slate-400 dark:text-zinc-500 tabular-nums">
                    {selectedIndices.length}/4 selected
                  </span>
                )}
              </div>

              {lyricRows.length > 0 ? (
                <div className="max-h-56 overflow-y-auto space-y-1 rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-black/25 p-2">
                  {lyricRows.map((line, idx) => {
                    const selected = selectedIndices.includes(idx);
                    return (
                      <button
                        key={`${idx}-${line.slice(0, 12)}`}
                        type="button"
                        onClick={() => toggleLineSelection(idx)}
                        className={`flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs transition-colors ${
                          selected
                            ? 'bg-blue-500/15 text-slate-900 dark:text-white font-semibold'
                            : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-200/60 dark:hover:bg-white/[0.05]'
                        }`}
                      >
                        <span
                          className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                            selected ? 'border-transparent text-white' : 'border-slate-300 dark:border-white/20'
                          }`}
                          style={selected ? { backgroundColor: accentColor } : undefined}
                        >
                          {selected && <Check className="h-3 w-3" aria-hidden="true" />}
                        </span>
                        <span className="flex-1">{line}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <textarea
                  value={customQuote}
                  onChange={(e) => setCustomQuote(e.target.value)}
                  rows={4}
                  placeholder="Write a favorite line or listening note..."
                  className="w-full rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-black/30 p-3 text-sm focus:outline-none"
                />
              )}
            </div>

            {shareFeedback && (
              <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">{shareFeedback}</p>
            )}
            {shareError && (
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{shareError}</p>
            )}

            {/* Export Buttons */}
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={handleDownloadPng}
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-white/[0.12] bg-slate-100 dark:bg-white/[0.08] text-xs font-semibold hover:bg-slate-200 dark:hover:bg-white/[0.14]"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Save PNG
              </button>
              <button
                type="button"
                onClick={() => void handleNativeShare()}
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl text-xs font-semibold shadow-lg"
                style={{ backgroundColor: accentColor, color: getContrastTextColor(accentColor) }}
              >
                <Share2 className="h-4 w-4" aria-hidden="true" />
                Share Card
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
