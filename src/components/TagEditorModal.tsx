import { useRef, useState } from 'react';
import { Check, Disc3, FileCheck2, FileText, ImagePlus, Loader2, Sparkles, Upload, X } from 'lucide-react';
import { fetchAlbumCoverUrl, fetchArtistPortraitUrl } from '../core/coverArtService';
import { fetchOnlineLyrics } from '../core/lyricsOnline';
import { readLyricsTextFromFile } from '../core/tagParser';
import { isPermanentFileEmbedSupported } from '../core/tagWriter';
import type { Track } from '../core/types';

export interface TagEditorSavePayload {
  title: string;
  artist: string;
  album: string;
  genre: string;
  year: number;
  lyrics?: string;
  artFile?: File | null;
  artRemoteUrl?: string | null;
  embedInFile: boolean;
}

interface TagEditorModalProps {
  track: Track | null;
  accentColor: string;
  accentInkColor: string;
  onClose: () => void;
  onSave: (trackId: string, payload: TagEditorSavePayload) => Promise<void> | void;
}

export function TagEditorModal({
  track,
  accentColor,
  accentInkColor,
  onClose,
  onSave,
}: TagEditorModalProps) {
  const [title, setTitle] = useState(track?.title ?? '');
  const [artist, setArtist] = useState(track?.artist ?? '');
  const [album, setAlbum] = useState(track?.album ?? '');
  const [genre, setGenre] = useState(track?.genre ?? '');
  const [year, setYear] = useState(String(track?.year ?? 2025));
  const [lyrics, setLyrics] = useState(
    () => (track?.lrcLyrics?.trim() ? track.lrcLyrics : track?.plainLyrics) ?? ''
  );
  const [artPreviewUrl, setArtPreviewUrl] = useState<string | null>(track?.artUrl ?? null);
  const [selectedArtFile, setSelectedArtFile] = useState<File | null>(null);
  const [remoteArtUrl, setRemoteArtUrl] = useState<string | null>(null);

  const canEmbedFile = isPermanentFileEmbedSupported(track?.fileName || track?.codec);
  const [embedInFile, setEmbedInFile] = useState(canEmbedFile);
  const [fetchingArt, setFetchingArt] = useState(false);
  const [fetchingLyrics, setFetchingLyrics] = useState(false);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const lrcInputRef = useRef<HTMLInputElement | null>(null);
  const previewBlobUrlRef = useRef<string | null>(null);

  if (!track) return null;

  const handleChooseImage = (file: File | undefined) => {
    if (!file) return;
    if (previewBlobUrlRef.current) {
      URL.revokeObjectURL(previewBlobUrlRef.current);
      previewBlobUrlRef.current = null;
    }
    const nextUrl = URL.createObjectURL(file);
    previewBlobUrlRef.current = nextUrl;
    setSelectedArtFile(file);
    setRemoteArtUrl(null);
    setArtPreviewUrl(nextUrl);
    setStatusMsg(`Selected "${file.name}" — ready to embed permanently.`);
  };

  const handleImportLrcFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await readLyricsTextFromFile(file);
      if (!text) {
        setStatusMsg(`"${file.name}" was empty.`);
        return;
      }
      setLyrics(text);
      const isSynced = /\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/.test(text);
      setStatusMsg(
        `Loaded "${file.name}" (${isSynced ? 'synced LRC' : 'plain text'}) — save to embed permanently.`
      );
    } catch {
      setStatusMsg(`Could not read "${file.name}".`);
    }
  };

  const handleFetchCover = async () => {
    setFetchingArt(true);
    setStatusMsg(null);
    try {
      let url = await fetchAlbumCoverUrl(artist || track.artist, album || track.album);
      if (!url && (artist || track.artist)) {
        url = await fetchArtistPortraitUrl(artist || track.artist);
      }
      if (url) {
        setSelectedArtFile(null);
        setRemoteArtUrl(url);
        setArtPreviewUrl(url);
        setStatusMsg('Fetched cover art — save to embed inside file.');
      } else {
        setStatusMsg('No online cover matched yet. Choose an image from device storage instead.');
      }
    } catch {
      setStatusMsg('Cover lookup failed. Check connection or choose a local image.');
    } finally {
      setFetchingArt(false);
    }
  };

  const handleFetchLyrics = async () => {
    setFetchingLyrics(true);
    setStatusMsg(null);
    try {
      const res = await fetchOnlineLyrics({
        ...track,
        title: title.trim() || track.title,
        artist: artist.trim() || track.artist,
        album: album.trim() || track.album,
      });
      const resolved = res.syncedLyrics || res.plainLyrics;
      if (resolved) {
        setLyrics(resolved);
        setStatusMsg(
          res.syncedLyrics
            ? `Fetched synced LRC lyrics (${res.provider || 'LRCLIB'}).`
            : `Fetched plain lyrics (${res.provider || 'Online'}).`
        );
      } else {
        setStatusMsg('No lyrics found online for this track.');
      }
    } catch {
      setStatusMsg('Lyrics lookup failed.');
    } finally {
      setFetchingLyrics(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !artist.trim() || saving) return;
    setSaving(true);
    setStatusMsg(embedInFile ? 'Embedding tags cleanly without touching audio...' : null);
    try {
      await onSave(track.id, {
        title: title.trim(),
        artist: artist.trim(),
        album: album.trim() || track.album,
        genre: genre.trim() || track.genre,
        year: Number(year) || track.year,
        lyrics: lyrics.trim() ? lyrics.trim() : undefined,
        artFile: selectedArtFile,
        artRemoteUrl: remoteArtUrl,
        embedInFile: canEmbedFile && embedInFile,
      });
      onClose();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to save metadata.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tag-editor-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 dark:bg-black/70 p-3 sm:p-4 backdrop-blur-sm"
    >
      <div className="flex w-full max-w-lg max-h-[92vh] flex-col overflow-hidden rounded-3xl border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#10121a]/95 backdrop-blur-md shadow-2xl">
        <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-slate-200 dark:border-white/[0.08]">
          <div className="min-w-0">
            <h2 id="tag-editor-title" className="font-display text-lg font-semibold text-slate-900 dark:text-zinc-100">
              Tags, Lyrics &amp; Album Art Editor
            </h2>
            <p className="mt-0.5 truncate font-mono text-xs text-slate-500 dark:text-zinc-400">
              {track.fileName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tag editor"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* Album Art Picker & Auto-Fetch */}
          <div className="flex items-center gap-3.5 rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/75 dark:bg-white/[0.03] p-3">
            <div className="relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-slate-200 dark:bg-zinc-900">
              {artPreviewUrl ? (
                <img src={artPreviewUrl} alt={album || track.album} className="h-full w-full object-cover" />
              ) : (
                <div className="flex flex-col items-center gap-1 text-slate-400 dark:text-zinc-500">
                  <Disc3 className="h-6 w-6" aria-hidden="true" />
                  <span className="text-[10px] font-medium">No Art</span>
                </div>
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-2">
              <div className="text-xs font-semibold text-slate-800 dark:text-zinc-200">
                {artPreviewUrl ? 'Album Cover Artwork' : 'Missing Album Art'}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={fetchingArt || saving}
                  onClick={() => void handleFetchCover()}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-white/[0.06] px-3 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.1] disabled:opacity-50"
                >
                  {fetchingArt ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <ImagePlus className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                  )}
                  <span>{fetchingArt ? 'Searching...' : 'Find Cover'}</span>
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => imageInputRef.current?.click()}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-white/[0.06] px-3 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.1]"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Pick Image</span>
                </button>
              </div>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*,.jpg,.jpeg,.png,.webp"
                className="sr-only"
                onChange={(e) => {
                  const file = e.currentTarget.files?.[0];
                  e.currentTarget.value = '';
                  handleChooseImage(file);
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="tag-title" className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1">
                Title
              </label>
              <input
                id="tag-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-black/30 px-3 text-sm text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-amber-400/40"
              />
            </div>

            <div>
              <label htmlFor="tag-artist" className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1">
                Artist
              </label>
              <input
                id="tag-artist"
                type="text"
                required
                value={artist}
                onChange={(e) => setArtist(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-black/30 px-3 text-sm text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-amber-400/40"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-1">
              <label htmlFor="tag-album" className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1">
                Album
              </label>
              <input
                id="tag-album"
                type="text"
                value={album}
                onChange={(e) => setAlbum(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-black/30 px-3 text-sm text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-amber-400/40"
              />
            </div>
            <div>
              <label htmlFor="tag-genre" className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1">
                Genre
              </label>
              <input
                id="tag-genre"
                type="text"
                value={genre}
                onChange={(e) => setGenre(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-black/30 px-3 text-sm text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-amber-400/40"
              />
            </div>
            <div>
              <label htmlFor="tag-year" className="block text-xs font-medium text-slate-700 dark:text-zinc-300 mb-1">
                Year
              </label>
              <input
                id="tag-year"
                type="number"
                value={year}
                onChange={(e) => setYear(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-black/30 px-3 font-mono text-sm text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-amber-400/40"
              />
            </div>
          </div>

          {/* Embedded Synced / Plain Lyrics */}
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <label htmlFor="tag-lyrics" className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                Lyrics (Synced LRC or Plain)
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => lrcInputRef.current?.click()}
                  className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-slate-200 dark:border-white/[0.12] bg-slate-100 dark:bg-white/[0.06] px-2.5 text-[11px] font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-200 dark:hover:bg-white/[0.1] disabled:opacity-50"
                >
                  <FileText className="h-3 w-3" style={{ color: accentColor }} aria-hidden="true" />
                  <span>Import .LRC</span>
                </button>
                <input
                  ref={lrcInputRef}
                  type="file"
                  accept=".lrc,.txt,text/plain,application/octet-stream,*/*"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.currentTarget.files?.[0];
                    e.currentTarget.value = '';
                    void handleImportLrcFile(file);
                  }}
                />
                <button
                  type="button"
                  disabled={fetchingLyrics || saving}
                  onClick={() => void handleFetchLyrics()}
                  className="inline-flex min-h-[28px] items-center gap-1 rounded-lg border border-slate-200 dark:border-white/[0.12] bg-slate-100 dark:bg-white/[0.06] px-2.5 text-[11px] font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-200 dark:hover:bg-white/[0.1] disabled:opacity-50"
                >
                  {fetchingLyrics ? (
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles className="h-3 w-3" style={{ color: accentColor }} aria-hidden="true" />
                  )}
                  <span>{fetchingLyrics ? 'Fetching...' : 'Auto-Fetch Lyrics'}</span>
                </button>
              </div>
            </div>
            <textarea
              id="tag-lyrics"
              rows={4}
              value={lyrics}
              onChange={(e) => setLyrics(e.target.value)}
              placeholder="[00:12.40] Paste LRC timestamps or plain lyrics to embed into file..."
              className="w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-black/30 p-3 font-mono text-xs leading-relaxed text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-amber-400/40"
            />
          </div>

          {/* Permanent Audio File Write Toggle */}
          <div className="rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-white/[0.03] px-3.5 py-2.5">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                disabled={!canEmbedFile || saving}
                checked={canEmbedFile && embedInFile}
                onChange={(e) => setEmbedInFile(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded accent-emerald-500"
              />
              <span className="min-w-0 text-xs">
                <span className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-zinc-100">
                  <FileCheck2 className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                  Embed permanently into {track.codec} file
                </span>
                <span className="mt-0.5 block text-[11px] text-slate-500 dark:text-zinc-400">
                  {canEmbedFile
                    ? 'Writes tags, lyrics & cover art directly inside the original .flac / .mp3 / .m4a file without re-encoding audio.'
                    : `Direct binary file writing supports FLAC, MP3, and M4A/ALAC. Changes to ${track.codec} will save inside your Verspor library.`}
                </span>
              </span>
            </label>
          </div>

          {statusMsg && (
            <div className="rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-100/80 dark:bg-white/[0.04] px-3 py-2 text-xs text-slate-700 dark:text-zinc-300">
              {statusMsg}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="min-h-[42px] rounded-xl border border-slate-200 dark:border-white/[0.1] px-4 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/[0.06] disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              style={{ backgroundColor: accentColor, color: accentInkColor }}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-5 text-xs font-semibold hover:opacity-90 disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {saving
                  ? 'Writing File...'
                  : canEmbedFile && embedInFile
                  ? 'Save & Embed in File'
                  : 'Save Tags'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
