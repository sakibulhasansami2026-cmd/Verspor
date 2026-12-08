import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Download,
  FileAudio,
  Folder,
  FolderSearch,
  FolderSync,
  ListPlus,
  MoreVertical,
  Pencil,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  buildNestedFolderTree,
  collectSubtreeTracks,
  exportToM3u,
  findDuplicateTracks,
  formatDuration,
  formatSampleRate,
  formatTrackSpec,
  getBreadcrumbsForPath,
  getFolderNodeAtPath,
  getSmartPlaylistTracks,
  parseCueSheet,
  parseM3uPaths,
  searchTracks,
  type SmartPlaylistId,
} from '../core/libraryEngine';
import type { CodecFilter, CueChapter, LibraryTab, SortField, Track } from '../core/types';
import { AlbumCover } from './AlbumCover';

interface LibraryViewProps {
  tracks: Track[];
  allRawTrackCount: number;
  excludedCount: number;
  activeTrackId: string | null;
  isPlaying: boolean;
  isScanning: boolean;
  storagePermissionGranted: boolean;
  accentColor: string;
  accentInkColor: string;
  activeTab: LibraryTab;
  currentFolderPath: string;
  onChangeTab: (tab: LibraryTab) => void;
  onChangeFolderPath: (path: string) => void;
  onPlayTrack: (track: Track, contextQueue?: Track[]) => void;
  onPlayFolder: (folderTracks: Track[], autoNextFolder: boolean) => void;
  onAddToQueueNext: (track: Track) => void;
  onEditTags: (track: Track) => void;
  onGrantAndAutoScan: () => void;
  onScanLocalFolder: () => void;
  onRescanLibrary: () => void;
  onImportM3u: (name: string, trackIds: string[]) => void;
  onImportCueChapters: (albumTitle: string, chapters: CueChapter[]) => void;
  onNavigateSettings: () => void;
  customPlaylists: { id: string; name: string; trackIds: string[] }[];
}

const LIBRARY_TABS: { id: LibraryTab; label: string }[] = [
  { id: 'songs', label: 'All Songs' },
  { id: 'folders', label: 'Folders' },
  { id: 'albums', label: 'Albums' },
  { id: 'artists', label: 'Artists' },
  { id: 'playlists', label: 'Playlists' },
];

const CODEC_FILTERS: { id: CodecFilter; label: string }[] = [
  { id: 'all', label: 'All Formats' },
  { id: 'flac', label: 'FLAC' },
  { id: 'hires', label: 'Hi-Res 24-bit+' },
  { id: 'dsd', label: 'DSD' },
];

const SMART_PLAYLIST_DEFS: { id: SmartPlaylistId; title: string; subtitle: string }[] = [
  { id: 'hires-flac', title: 'Hi-Res 24-bit & DSD Masters', subtitle: 'Bit-perfect studio sources' },
  { id: 'most-played', title: 'Most Played', subtitle: 'Your highest rotation FLAC tracks' },
  { id: 'recently-added', title: 'Recently Added', subtitle: 'Latest MediaStore & SD card scans' },
  { id: 'never-played', title: 'Never Played', subtitle: 'Unheard lossless discoveries' },
];

export function LibraryView({
  tracks,
  allRawTrackCount,
  excludedCount,
  activeTrackId,
  isPlaying,
  isScanning,
  storagePermissionGranted,
  accentColor,
  accentInkColor,
  activeTab,
  currentFolderPath,
  onChangeTab,
  onChangeFolderPath,
  onPlayTrack,
  onPlayFolder,
  onAddToQueueNext,
  onEditTags,
  onGrantAndAutoScan,
  onScanLocalFolder,
  onRescanLibrary,
  onImportM3u,
  onImportCueChapters,
  onNavigateSettings,
  customPlaylists,
}: LibraryViewProps) {
  const [codecFilter, setCodecFilter] = useState<CodecFilter>('all');
  const [sortBy, setSortBy] = useState<SortField>('title');
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedAlbum, setSelectedAlbum] = useState<string | null>(null);
  const [selectedArtist, setSelectedArtist] = useState<string | null>(null);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>('hires-flac');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const filteredSongs = useMemo(
    () => searchTracks(tracks, '', codecFilter, sortBy),
    [tracks, codecFilter, sortBy]
  );

  const nestedFolderRoot = useMemo(() => buildNestedFolderTree(tracks), [tracks]);
  const activeFolderNode = useMemo(
    () => getFolderNodeAtPath(nestedFolderRoot, currentFolderPath),
    [nestedFolderRoot, currentFolderPath]
  );
  const breadcrumbs = useMemo(
    () => getBreadcrumbsForPath(activeFolderNode.path),
    [activeFolderNode.path]
  );
  const subtreeTracks = useMemo(
    () => collectSubtreeTracks(activeFolderNode),
    [activeFolderNode]
  );

  const albums = useMemo(() => {
    const map = new Map<
      string,
      { album: string; artist: string; year: number; artUrl: string | null; dominantColor: string; tracks: Track[] }
    >();
    for (const t of tracks) {
      const entry = map.get(t.album);
      if (entry) {
        entry.tracks.push(t);
      } else {
        map.set(t.album, {
          album: t.album,
          artist: t.albumArtist,
          year: t.year,
          artUrl: t.artUrl,
          dominantColor: t.dominantColor,
          tracks: [t],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.album.localeCompare(b.album));
  }, [tracks]);

  const artists = useMemo(() => {
    const map = new Map<string, { artist: string; tracks: Track[]; albums: Set<string> }>();
    for (const t of tracks) {
      const entry = map.get(t.artist);
      if (entry) {
        entry.tracks.push(t);
        entry.albums.add(t.album);
      } else {
        map.set(t.artist, { artist: t.artist, tracks: [t], albums: new Set([t.album]) });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.artist.localeCompare(b.artist));
  }, [tracks]);

  const duplicates = useMemo(() => findDuplicateTracks(tracks), [tracks]);

  const activePlaylistTracks = useMemo(() => {
    const smart = SMART_PLAYLIST_DEFS.find((p) => p.id === selectedPlaylistId);
    if (smart) {
      return getSmartPlaylistTracks(tracks, smart.id);
    }
    const custom = customPlaylists.find((p) => p.id === selectedPlaylistId);
    if (custom) {
      return custom.trackIds
        .map((id) => tracks.find((t) => t.id === id))
        .filter((t): t is Track => Boolean(t));
    }
    return [];
  }, [tracks, customPlaylists, selectedPlaylistId]);

  const handleExportM3u = () => {
    const label =
      SMART_PLAYLIST_DEFS.find((p) => p.id === selectedPlaylistId)?.title ||
      customPlaylists.find((p) => p.id === selectedPlaylistId)?.name ||
      'Vesper Playlist';
    const content = exportToM3u(label, activePlaylistTracks);
    const blob = new Blob([content], { type: 'audio/x-mpegurl' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.m3u`;
    a.click();
    URL.revokeObjectURL(url);
    setStatusMessage(`Exported ${activePlaylistTracks.length} tracks to M3U.`);
  };

  const handleM3uFileUpload = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const paths = parseM3uPaths(text);
    const matchedIds = tracks
      .filter((t) =>
        paths.some((p) => p.endsWith(t.fileName) || `${t.folderPath}/${t.fileName}` === p)
      )
      .map((t) => t.id);
    const cleanName = file.name.replace(/\.m3u8?$/i, '');
    onImportM3u(cleanName, matchedIds);
    setStatusMessage(`Imported "${cleanName}" (${matchedIds.length} matched tracks).`);
  };

  const handleCueUpload = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const parsed = parseCueSheet(text);
    if (parsed.chapters.length > 0) {
      onImportCueChapters(parsed.albumTitle, parsed.chapters);
      setStatusMessage(`Loaded ${parsed.chapters.length} CUE chapters for "${parsed.albumTitle}".`);
    } else {
      setStatusMessage('No valid TRACK / INDEX 01 entries found in CUE file.');
    }
    setMenuOpen(false);
  };

  if (!storagePermissionGranted) {
    return (
      <section className="mx-auto max-w-2xl py-12 px-4 text-center">
        <div className="rounded-3xl border border-slate-200 dark:border-white/[0.08] bg-white/85 dark:bg-white/[0.04] p-8 backdrop-blur-md space-y-5">
          <ShieldAlert className="mx-auto h-12 w-12" style={{ color: accentColor }} aria-hidden="true" />
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-zinc-50">
            Storage Permission & Auto-Scan
          </h1>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-zinc-300">
            Allow audio storage permission (<span className="font-mono">READ_MEDIA_AUDIO</span>) so Vesper automatically scans your music folders, extracts embedded tags/lyrics/art, and loads songs directly on your device.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onGrantAndAutoScan}
              style={{ backgroundColor: accentColor, color: accentInkColor }}
              className="min-h-[44px] rounded-xl px-6 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90"
            >
              Allow Access & Scan Music Folder
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-5">
      {/* Clean Library Header with Quick Scan + Overflow ⋮ Tools Menu */}
      <div className="relative flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-2xl md:text-3xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
            Library
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
            <span className="font-mono tabular-nums">{tracks.length}</span> of {allRawTrackCount} tracks
            {excludedCount > 0 && (
              <>
                <span aria-hidden="true" className="mx-1.5">·</span>
                <button
                  type="button"
                  onClick={onNavigateSettings}
                  className="underline decoration-slate-400/50 underline-offset-4 hover:text-slate-900 dark:hover:text-zinc-100"
                >
                  {excludedCount} filtered out
                </button>
              </>
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isScanning}
            onClick={onScanLocalFolder}
            style={{ backgroundColor: accentColor, color: accentInkColor }}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-2xl px-3.5 text-xs font-semibold hover:opacity-90 disabled:opacity-60"
          >
            {isScanning ? (
              <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <FolderSearch className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{isScanning ? 'Scanning...' : 'Scan Folder'}</span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              aria-expanded={menuOpen}
              aria-label="More library tools"
              className="flex h-11 w-11 items-center justify-center rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-white/80 dark:bg-white/[0.05] text-slate-700 dark:text-zinc-200 hover:bg-white dark:hover:bg-white/[0.1]"
            >
              <MoreVertical className="h-5 w-5" aria-hidden="true" />
            </button>

            {menuOpen && (
              <div
                role="menu"
                aria-label="Library overflow tools"
                className="absolute right-0 top-13 z-40 w-72 rounded-2xl border border-slate-200 dark:border-white/[0.12] bg-white/95 dark:bg-[#141722]/95 p-4 backdrop-blur-md shadow-2xl space-y-4"
              >
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onScanLocalFolder();
                    }}
                    className="flex w-full min-h-[40px] items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
                  >
                    <FolderSearch className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                    <span>Scan Local Folder (Zero Upload)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onRescanLibrary();
                      setStatusMessage('MediaStore folder rescan triggered.');
                    }}
                    className="flex w-full min-h-[40px] items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
                  >
                    <RefreshCw className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                    <span>Rescan Saved Folder</span>
                  </button>

                  <label className="flex w-full min-h-[40px] cursor-pointer items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.08]">
                    <FileAudio className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                    <span>Import .CUE Sheet Chapters</span>
                    <input
                      type="file"
                      accept=".cue,.txt"
                      className="sr-only"
                      onChange={(e) => void handleCueUpload(e.target.files?.[0])}
                    />
                  </label>
                </div>

                <div className="border-t border-slate-200 dark:border-white/[0.08] pt-3 space-y-2">
                  <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                    Format Filter
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {CODEC_FILTERS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setCodecFilter(f.id)}
                        style={
                          codecFilter === f.id
                            ? { backgroundColor: accentColor, color: accentInkColor }
                            : undefined
                        }
                        className={`min-h-[32px] rounded-lg px-2.5 text-xs font-medium transition-colors ${
                          codecFilter === f.id
                            ? ''
                            : 'bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-zinc-300'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="border-t border-slate-200 dark:border-white/[0.08] pt-3 space-y-1.5">
                  <label
                    htmlFor="overflow-sort-select"
                    className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400"
                  >
                    Sort Tracks
                  </label>
                  <select
                    id="overflow-sort-select"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortField)}
                    className="h-9 w-full rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-zinc-900 px-2.5 text-xs text-slate-900 dark:text-zinc-100"
                  >
                    <option value="title">Title</option>
                    <option value="artist">Artist</option>
                    <option value="sampleRate">Highest Sample Rate</option>
                    <option value="addedAt">Recently Added</option>
                  </select>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {statusMessage && (
        <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white/80 dark:bg-white/[0.04] px-4 py-2.5 text-xs text-slate-700 dark:text-zinc-300">
          {statusMessage}
        </div>
      )}

      {/* Primary Library Sub-Tabs */}
      <div
        role="tablist"
        aria-label="Library view mode"
        className="flex flex-nowrap overflow-x-auto no-scrollbar items-center gap-1 rounded-xl border border-slate-200/80 dark:border-white/[0.06] bg-white/70 dark:bg-white/[0.03] p-1 w-fit max-w-full"
      >
        {LIBRARY_TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChangeTab(tab.id)}
              className={`min-h-[38px] rounded-lg px-3.5 py-1.5 text-xs md:text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: ALL SONGS */}
      {activeTab === 'songs' && (
        <TrackListTable
          tracks={filteredSongs}
          activeTrackId={activeTrackId}
          isPlaying={isPlaying}
          accentColor={accentColor}
          onPlayTrack={(t) => onPlayTrack(t, filteredSongs)}
          onAddToQueueNext={onAddToQueueNext}
          onEditTags={onEditTags}
          emptyMessage="No tracks match your current filter."
        />
      )}

      {/* TAB 2: TRUE HIERARCHICAL NESTED FOLDERS */}
      {activeTab === 'folders' && (
        <div className="space-y-4">
          {/* Breadcrumb & Active Folder Controls */}
          <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white/85 dark:bg-[#11131b]/90 p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                {activeFolderNode.parentPath !== null && (
                  <button
                    type="button"
                    onClick={() => onChangeFolderPath(activeFolderNode.parentPath ?? '/')}
                    aria-label="Go up one folder"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.06] text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.1]"
                  >
                    <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}

                <nav aria-label="Folder breadcrumbs" className="flex min-w-0 flex-wrap items-center gap-1 text-xs">
                  {breadcrumbs.map((crumb, idx) => {
                    const isLast = idx === breadcrumbs.length - 1;
                    return (
                      <div key={crumb.path} className="flex items-center gap-1 min-w-0">
                        {idx > 0 && (
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                        )}
                        <button
                          type="button"
                          onClick={() => onChangeFolderPath(crumb.path)}
                          style={isLast ? { color: accentColor } : undefined}
                          className={`min-h-[32px] rounded-lg px-2 py-1 truncate max-w-[160px] ${
                            isLast
                              ? 'font-semibold bg-slate-100 dark:bg-white/[0.08]'
                              : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]'
                          }`}
                        >
                          {crumb.name}
                        </button>
                      </div>
                    );
                  })}
                </nav>
              </div>

              {/* Play Folder Buttons */}
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {activeFolderNode.directTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onPlayFolder(activeFolderNode.directTracks, true)}
                    style={{ backgroundColor: accentColor, color: accentInkColor }}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold whitespace-nowrap hover:opacity-90"
                  >
                    <FolderSync className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Play Folder (Auto-Next)</span>
                  </button>
                )}

                {activeFolderNode.directTracks.length === 0 && subtreeTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onPlayFolder(subtreeTracks, true)}
                    style={{ backgroundColor: accentColor, color: accentInkColor }}
                    className="inline-flex min-h-[40px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold whitespace-nowrap hover:opacity-90"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span>Play All Inside ({subtreeTracks.length})</span>
                  </button>
                )}
              </div>
            </div>

            <div className="text-xs text-slate-500 dark:text-zinc-400 font-mono truncate">
              {activeFolderNode.path} · {activeFolderNode.subfolders.length} subfolders ·{' '}
              {activeFolderNode.directTracks.length} direct tracks ({activeFolderNode.totalTrackCount} total)
            </div>
          </div>

          {/* Subfolders List */}
          {activeFolderNode.subfolders.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white/85 dark:bg-[#11131b]/90 divide-y divide-slate-200/70 dark:divide-white/[0.06]">
              {activeFolderNode.subfolders.map((sub) => {
                const subTracks = collectSubtreeTracks(sub);
                return (
                  <div
                    key={sub.path}
                    className="flex items-center justify-between gap-2 px-3 sm:px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-white/[0.04] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onChangeFolderPath(sub.path)}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left min-h-[44px]"
                    >
                      <Folder className="h-5 w-5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-slate-900 dark:text-zinc-100">
                          {sub.name}
                        </div>
                        <div className="truncate font-mono text-xs text-slate-500 dark:text-zinc-400">
                          {sub.subfolders.length > 0 ? `${sub.subfolders.length} subfolders · ` : ''}
                          {sub.totalTrackCount} {sub.totalTrackCount === 1 ? 'song' : 'songs'}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {subTracks.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            onPlayFolder(sub.directTracks.length > 0 ? sub.directTracks : subTracks, true)
                          }
                          aria-label={`Play folder ${sub.name}`}
                          title="Play folder & auto-next"
                          className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-100 dark:bg-white/[0.05] text-slate-700 dark:text-zinc-200 hover:bg-slate-200 dark:hover:bg-white/[0.12]"
                        >
                          <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onChangeFolderPath(sub.path)}
                        aria-label={`Open folder ${sub.name}`}
                        className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-400 dark:text-zinc-400"
                      >
                        <ChevronRight className="h-5 w-5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Direct Tracks Inside Active Folder */}
          {activeFolderNode.directTracks.length > 0 ? (
            <TrackListTable
              tracks={activeFolderNode.directTracks}
              activeTrackId={activeTrackId}
              isPlaying={isPlaying}
              accentColor={accentColor}
              onPlayTrack={(t) => {
                onPlayFolder(activeFolderNode.directTracks, true);
                onPlayTrack(t, activeFolderNode.directTracks);
              }}
              onAddToQueueNext={onAddToQueueNext}
              onEditTags={onEditTags}
              emptyMessage=""
            />
          ) : (
            activeFolderNode.subfolders.length === 0 && (
              <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white/80 dark:bg-[#11131b]/90 p-10 text-center text-sm text-slate-500 dark:text-zinc-400">
                This folder has no audio files matching your include/exclude rules.
              </div>
            )
          )}
        </div>
      )}

      {/* TAB 3: ALBUMS */}
      {activeTab === 'albums' && (
        <div className="space-y-6">
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {albums.map((alb) => {
              const first = alb.tracks[0];
              const isOpen = selectedAlbum === alb.album;
              return (
                <div
                  key={alb.album}
                  className={`rounded-2xl border transition-colors p-4 ${
                    isOpen
                      ? 'border-slate-400 dark:border-white/30 bg-white dark:bg-white/[0.08]'
                      : 'border-slate-200 dark:border-white/[0.08] bg-white/80 dark:bg-white/[0.04] hover:bg-white dark:hover:bg-white/[0.06]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedAlbum(isOpen ? null : alb.album)}
                    className="w-full text-left"
                  >
                    <AlbumCover
                      artUrl={alb.artUrl}
                      title={alb.album}
                      dominantColor={alb.dominantColor}
                      className="aspect-square w-full rounded-xl"
                    />
                    <div className="mt-3">
                      <div className="truncate font-display text-base font-semibold text-slate-900 dark:text-zinc-100">
                        {alb.album}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-zinc-400">
                        {alb.artist} · {alb.year} · {alb.tracks.length} tracks
                      </div>
                      <div className="mt-1 truncate font-mono text-xs tabular-nums text-slate-400 dark:text-zinc-500">
                        {first.codec} · {first.bitDepth}bit / {formatSampleRate(first.sampleRateHz)}
                      </div>
                    </div>
                  </button>
                  <div className="mt-3 flex items-center justify-end border-t border-slate-200/70 dark:border-white/[0.06] pt-3">
                    <button
                      type="button"
                      onClick={() => onPlayTrack(alb.tracks[0], alb.tracks)}
                      aria-label={`Play album ${alb.album}`}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-slate-900 text-white dark:bg-white/[0.08] dark:text-zinc-100 px-3 py-1.5 text-xs font-medium hover:opacity-90"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      <span>Play Album</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {selectedAlbum && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-zinc-100">
                  {selectedAlbum}
                </h2>
                <button
                  type="button"
                  onClick={() => setSelectedAlbum(null)}
                  className="text-xs text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200"
                >
                  Close album tracks
                </button>
              </div>
              <TrackListTable
                tracks={albums.find((a) => a.album === selectedAlbum)?.tracks ?? []}
                activeTrackId={activeTrackId}
                isPlaying={isPlaying}
                accentColor={accentColor}
                onPlayTrack={(t) =>
                  onPlayTrack(t, albums.find((a) => a.album === selectedAlbum)?.tracks ?? [])
                }
                onAddToQueueNext={onAddToQueueNext}
                onEditTags={onEditTags}
                emptyMessage=""
              />
            </div>
          )}
        </div>
      )}

      {/* TAB 4: ARTISTS */}
      {activeTab === 'artists' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-4 rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white/80 dark:bg-[#11131b]/90 p-4 divide-y divide-slate-200/70 dark:divide-white/[0.06]">
            {artists.map((ar) => {
              const active = (selectedArtist ?? artists[0]?.artist) === ar.artist;
              return (
                <button
                  key={ar.artist}
                  type="button"
                  onClick={() => setSelectedArtist(ar.artist)}
                  className={`flex w-full min-h-[52px] items-center justify-between px-3 py-2.5 text-left rounded-xl transition-colors ${
                    active
                      ? 'bg-slate-100 dark:bg-white/[0.08] text-slate-900 dark:text-zinc-50'
                      : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{ar.artist}</div>
                    <div className="text-xs text-slate-400 dark:text-zinc-500">
                      {ar.albums.size} {ar.albums.size === 1 ? 'album' : 'albums'} · {ar.tracks.length} tracks
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400 dark:text-zinc-500 shrink-0" aria-hidden="true" />
                </button>
              );
            })}
          </div>

          <div className="min-w-0 lg:col-span-8">
            <TrackListTable
              tracks={artists.find((a) => a.artist === (selectedArtist ?? artists[0]?.artist))?.tracks ?? []}
              activeTrackId={activeTrackId}
              isPlaying={isPlaying}
              accentColor={accentColor}
              onPlayTrack={(t) =>
                onPlayTrack(
                  t,
                  artists.find((a) => a.artist === (selectedArtist ?? artists[0]?.artist))?.tracks ?? []
                )
              }
              onAddToQueueNext={onAddToQueueNext}
              onEditTags={onEditTags}
              emptyMessage="Select an artist to view their lossless catalog."
            />
          </div>
        </div>
      )}

      {/* TAB 5: PLAYLISTS, M3U & DUPLICATE FINDER */}
      {activeTab === 'playlists' && (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-4 space-y-4">
            <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white/80 dark:bg-[#11131b]/90 p-4 space-y-2">
              <div className="px-2 pb-1 text-xs font-medium text-slate-500 dark:text-zinc-400">
                Smart & Saved Playlists
              </div>
              {SMART_PLAYLIST_DEFS.map((sp) => (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => setSelectedPlaylistId(sp.id)}
                  className={`flex w-full min-h-[50px] items-center justify-between rounded-xl px-3 py-2 text-left transition-colors ${
                    selectedPlaylistId === sp.id
                      ? 'bg-slate-100 dark:bg-white/[0.09] text-slate-900 dark:text-zinc-50'
                      : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2 text-sm font-medium">
                      <Sparkles className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                      <span>{sp.title}</span>
                    </div>
                    <div className="text-xs text-slate-400 dark:text-zinc-500">{sp.subtitle}</div>
                  </div>
                </button>
              ))}

              {customPlaylists.map((cp) => (
                <button
                  key={cp.id}
                  type="button"
                  onClick={() => setSelectedPlaylistId(cp.id)}
                  className={`flex w-full min-h-[48px] items-center justify-between rounded-xl px-3 py-2 text-left transition-colors ${
                    selectedPlaylistId === cp.id
                      ? 'bg-slate-100 dark:bg-white/[0.09] text-slate-900 dark:text-zinc-50'
                      : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="text-sm font-medium">{cp.name}</div>
                  <span className="font-mono text-xs tabular-nums text-slate-400 dark:text-zinc-400">
                    {cp.trackIds.length}
                  </span>
                </button>
              ))}
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white/80 dark:bg-[#11131b]/90 p-4 space-y-3">
              <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">M3U Playlist Tools</div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleExportM3u}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.05] px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.1]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Export M3U</span>
                </button>

                <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.05] px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.1]">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Import M3U</span>
                  <input
                    type="file"
                    accept=".m3u,.m3u8"
                    className="sr-only"
                    onChange={(e) => void handleM3uFileUpload(e.target.files?.[0])}
                  />
                </label>
              </div>
            </div>

            {duplicates.length > 0 && (
              <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white/80 dark:bg-[#11131b]/90 p-4 space-y-2">
                <div className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                  Duplicate Finder ({duplicates.length} group)
                </div>
                {duplicates.map((group) => (
                  <div key={group.key} className="space-y-1 border-t border-slate-200/70 dark:border-white/[0.06] pt-2">
                    {group.tracks.map((dt) => (
                      <div key={dt.id} className="flex items-center justify-between text-xs">
                        <span className="truncate text-slate-700 dark:text-zinc-300">{dt.fileName}</span>
                        <span className="font-mono text-slate-500 dark:text-zinc-400 shrink-0 ml-2">
                          {dt.codec} · {dt.bitrateKbps} kbps
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="min-w-0 lg:col-span-8">
            <TrackListTable
              tracks={activePlaylistTracks}
              activeTrackId={activeTrackId}
              isPlaying={isPlaying}
              accentColor={accentColor}
              onPlayTrack={(t) => onPlayTrack(t, activePlaylistTracks)}
              onAddToQueueNext={onAddToQueueNext}
              onEditTags={onEditTags}
              emptyMessage="No tracks in this playlist yet."
            />
          </div>
        </div>
      )}
    </section>
  );
}

interface TrackListTableProps {
  tracks: Track[];
  activeTrackId: string | null;
  isPlaying: boolean;
  accentColor: string;
  onPlayTrack: (track: Track) => void;
  onAddToQueueNext: (track: Track) => void;
  onEditTags: (track: Track) => void;
  emptyMessage: string;
}

function TrackListTable({
  tracks,
  activeTrackId,
  isPlaying,
  accentColor,
  onPlayTrack,
  onAddToQueueNext,
  onEditTags,
  emptyMessage,
}: TrackListTableProps) {
  if (tracks.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white/80 dark:bg-[#11131b]/90 p-10 text-center text-sm text-slate-500 dark:text-zinc-400">
        {emptyMessage}
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-white/[0.08] bg-white/85 dark:bg-[#11131b]/90 divide-y divide-slate-200/70 dark:divide-white/[0.06]">
      {tracks.map((track) => {
        const isCurrent = track.id === activeTrackId;
        return (
          <div
            key={track.id}
            className={`group flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-4 py-3 transition-colors ${
              isCurrent
                ? 'bg-slate-100/90 dark:bg-white/[0.07]'
                : 'hover:bg-slate-50 dark:hover:bg-white/[0.04]'
            }`}
          >
            <button
              type="button"
              onClick={() => onPlayTrack(track)}
              aria-label={`Play ${track.title} by ${track.artist}`}
              className="flex min-w-0 flex-1 items-center gap-3.5 text-left"
            >
              <AlbumCover
                artUrl={track.artUrl}
                title={track.album}
                dominantColor={track.dominantColor}
                size="sm"
                className="h-11 w-11 shrink-0 rounded-lg"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span
                    className="truncate text-sm font-medium text-slate-900 dark:text-zinc-100"
                    style={isCurrent ? { color: accentColor } : undefined}
                  >
                    {track.title}
                  </span>
                  {isCurrent && isPlaying && (
                    <span className="hidden sm:inline font-mono text-[11px] shrink-0" style={{ color: accentColor }}>
                      Playing
                    </span>
                  )}
                </div>
                <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-zinc-400">
                  {isCurrent && isPlaying && (
                    <span className="sm:hidden font-mono font-semibold mr-1.5" style={{ color: accentColor }}>
                      ▶ Playing ·
                    </span>
                  )}
                  {track.artist} · {track.album}
                </div>
              </div>
            </button>

            <div className="flex items-center gap-3 sm:gap-4 ml-auto">
              <div className="hidden md:block text-right font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                {formatTrackSpec(track)}
              </div>
              <div className="font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400 w-10 text-right shrink-0">
                {formatDuration(track.durationSec)}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onAddToQueueNext(track)}
                  aria-label={`Play next: ${track.title}`}
                  title="Play Next"
                  className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-white/[0.08] hover:text-slate-900 dark:hover:text-zinc-100 transition-colors"
                >
                  <ListPlus className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onEditTags(track)}
                  aria-label={`Edit tags for ${track.title}`}
                  title="Edit Audio Tags"
                  className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-white/[0.08] hover:text-slate-900 dark:hover:text-zinc-100 transition-colors"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
