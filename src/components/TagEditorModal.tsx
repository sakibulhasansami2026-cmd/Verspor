import { useState } from 'react';
import { X } from 'lucide-react';
import type { Track } from '../core/types';

interface TagEditorModalProps {
  track: Track | null;
  accentColor: string;
  accentInkColor: string;
  onClose: () => void;
  onSave: (trackId: string, patch: { title: string; artist: string; album: string; genre: string; year: number }) => void;
}

export function TagEditorModal({ track, accentColor, accentInkColor, onClose, onSave }: TagEditorModalProps) {
  const [title, setTitle] = useState(track?.title ?? '');
  const [artist, setArtist] = useState(track?.artist ?? '');
  const [album, setAlbum] = useState(track?.album ?? '');
  const [genre, setGenre] = useState(track?.genre ?? '');
  const [year, setYear] = useState(String(track?.year ?? 2025));

  if (!track) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !artist.trim()) return;
    onSave(track.id, {
      title: title.trim(),
      artist: artist.trim(),
      album: album.trim() || track.album,
      genre: genre.trim() || track.genre,
      year: Number(year) || track.year,
    });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tag-editor-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 dark:bg-black/65 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md rounded-3xl border border-slate-200 dark:border-white/[0.12] bg-white dark:bg-[#10121a]/95 p-6 backdrop-blur-md shadow-2xl">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-white/[0.08]">
          <div className="min-w-0">
            <h2 id="tag-editor-title" className="font-display text-lg font-semibold text-slate-900 dark:text-zinc-100">
              Edit FLAC Vorbis Tags
            </h2>
            <p className="mt-0.5 truncate font-mono text-xs text-slate-500 dark:text-zinc-400">{track.fileName}</p>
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

        <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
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

          <div>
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

          <div className="grid grid-cols-2 gap-3">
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

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-xl border border-slate-200 dark:border-white/[0.1] px-4 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
            >
              Cancel
            </button>
            <button
              type="submit"
              style={{ backgroundColor: accentColor, color: accentInkColor }}
              className="min-h-[40px] rounded-xl px-5 text-xs font-semibold hover:opacity-90"
            >
              Save Tags
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
