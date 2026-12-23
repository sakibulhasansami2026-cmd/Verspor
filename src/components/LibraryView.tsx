import { memo, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownUp,
  ArrowLeft,
  BookmarkPlus,
  ChevronRight,
  Disc3,
  Download,
  EyeOff,
  FileAudio,
  FileText,
  FlaskConical,
  Folder,
  FolderSearch,
  FolderSync,
  Guitar,
  ImagePlus,
  LayoutGrid,
  List,
  ListMusic,
  ListPlus,
  Mic2,
  MoreVertical,
  Music,
  Pencil,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Scissors,
  Search,
  ShieldAlert,
  Shuffle,
  Sparkles,
  Trash2,
  Check,
  Upload,
  X,
} from 'lucide-react';
import {
  buildGenreGroups,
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
  pickBestDuplicateKeeper,
  searchTracks,
  type SmartPlaylistId,
} from '../core/libraryEngine';
import { hasNativeTextDownloadBridge, saveNativeTextFile } from '../core/androidBridge';
import type { AppStyle, CodecFilter, CueChapter, FolderAudioPreset, LibraryTab, PlayHistoryEntry, SortField, Track } from '../core/types';
import { readLyricsTextFromFile } from '../core/tagParser';
import { AlbumCover } from './AlbumCover';
import { ListeningStatsView } from './ListeningStatsView';
import { StoryRecapModal } from './StoryRecapModal';

interface LibraryViewProps {
  tracks: Track[];
  appStyle: AppStyle;
  allRawTrackCount: number;
  localTrackCount: number;
  excludedCount: number;
  activeTrackId: string | null;
  isPlaying: boolean;
  isScanning: boolean;
  storagePermissionGranted: boolean;
  scanStatusNotice: string | null;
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
  onImportLrc?: (trackId: string, lrcText: string) => void;
  onGrantAndAutoScan: () => void;
  onScanLocalFolder: () => void;
  onPickAudioFiles: () => void;
  onRescanLibrary: () => void;
  onImportM3u: (name: string, trackIds: string[]) => void;
  onImportCueChapters: (albumTitle: string, chapters: CueChapter[]) => void;
  onNavigateSettings: () => void;
  onNavigateSearch: () => void;
  customPlaylists: { id: string; name: string; trackIds: string[] }[];
  onCreatePlaylist?: (name: string, trackIds: string[]) => void;
  onDeletePlaylist?: (id: string) => void;
  onUpdatePlaylistTracks?: (id: string, trackIds: string[]) => void;
  onOpenBatchTagFix?: () => void;
  savedFolderPresets?: Record<string, FolderAudioPreset>;
  onSaveFolderPreset?: (folderPath: string) => void;
  onClearFolderPreset?: (folderPath: string) => void;
  onOpenDrScanner?: (tracksToScan: Track[], scopeTitle: string) => void;
  onOpenBatchEnrich?: () => void;
  onOpenAbxTest?: () => void;
  onCutRingtone?: (track: Track) => void;
  onStartRadio?: (track: Track) => void;
  onHideTracks?: (trackIds: string[]) => void;
  playHistoryEntries?: PlayHistoryEntry[];
}

const HUB_MENU_ITEMS: { id: Exclude<LibraryTab, 'hub'>; label: string; icon: typeof ListMusic }[] = [
  { id: 'playlists', label: 'Playlists', icon: ListMusic },
  { id: 'artists', label: 'Artists', icon: Mic2 },
  { id: 'albums', label: 'Albums', icon: Disc3 },
  { id: 'songs', label: 'Songs', icon: Music },
  { id: 'genres', label: 'Genres', icon: Guitar },
  { id: 'folders', label: 'Folders', icon: Folder },
];

const MATERIAL_TAB_ORDER: { id: Exclude<LibraryTab, 'hub'>; label: string }[] = [
  { id: 'songs', label: 'Songs' },
  { id: 'albums', label: 'Albums' },
  { id: 'artists', label: 'Artists' },
  { id: 'genres', label: 'Genres' },
  { id: 'folders', label: 'Folders' },
  { id: 'playlists', label: 'Playlists' },
];

const CODEC_FILTERS: { id: CodecFilter; label: string }[] = [
  { id: 'all', label: 'All Formats' },
  { id: 'flac', label: 'FLAC' },
  { id: 'hires', label: 'Hi-Res 24-bit+' },
  { id: 'dsd', label: 'DSD' },
  { id: 'mp3', label: 'MP3' },
  { id: 'opus', label: 'OPUS' },
  { id: 'aac', label: 'AAC / M4A' },
  { id: 'alac', label: 'ALAC' },
  { id: 'wav', label: 'WAV' },
];

const SORT_LABELS: Record<SortField, string> = {
  addedAt: 'Latest',
  title: 'Title',
  artist: 'Artist',
  sampleRate: 'Sample Rate',
};

const SMART_PLAYLIST_DEFS: { id: SmartPlaylistId; title: string; subtitle: string }[] = [
  { id: 'hires-flac', title: 'Hi-Res 24-bit & DSD Masters', subtitle: 'Bit-perfect studio sources' },
  { id: 'most-played', title: 'Most Played', subtitle: 'Your highest rotation FLAC tracks' },
  { id: 'recently-added', title: 'Recently Added', subtitle: 'Latest MediaStore & SD card scans' },
  { id: 'never-played', title: 'Never Played', subtitle: 'Unheard lossless discoveries' },
];

export const LibraryView = memo(function LibraryView({
  tracks,
  appStyle,
  allRawTrackCount,
  localTrackCount,
  excludedCount,
  activeTrackId,
  isPlaying,
  isScanning,
  storagePermissionGranted,
  scanStatusNotice,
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
  onImportLrc,
  onGrantAndAutoScan,
  onScanLocalFolder,
  onPickAudioFiles,
  onRescanLibrary,
  onImportM3u,
  onImportCueChapters,
  onNavigateSettings,
  onNavigateSearch,
  customPlaylists,
  onCreatePlaylist,
  onDeletePlaylist,
  onUpdatePlaylistTracks,
  onOpenBatchTagFix,
  savedFolderPresets = {},
  onSaveFolderPreset,
  onClearFolderPreset,
  onOpenDrScanner,
  onOpenBatchEnrich,
  onOpenAbxTest,
  onCutRingtone,
  onStartRadio,
  onHideTracks,
  playHistoryEntries = [],
}: LibraryViewProps) {
  const isMaterial = appStyle === 'material';
  const effectiveTab: LibraryTab = isMaterial && activeTab === 'hub' ? 'songs' : activeTab;

  const [codecFilter, setCodecFilter] = useState<CodecFilter>('all');
  const [sortBy, setSortBy] = useState<SortField>('addedAt');
  const [inlineQuery, setInlineQuery] = useState('');
  const [materialSongLayout, setMaterialSongLayout] = useState<'grid' | 'list'>('grid');
  const [menuOpen, setMenuOpen] = useState(false);
  const [showRewindView, setShowRewindView] = useState(false);
  const [storyRecapOpen, setStoryRecapOpen] = useState(false);
  const [selectedAlbum, setSelectedAlbum] = useState<string | null>(null);
  const [selectedArtist, setSelectedArtist] = useState<string | null>(null);
  const [selectedGenre, setSelectedGenre] = useState<string | null>(null);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>('hires-flac');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isCreatePlaylistOpen, setIsCreatePlaylistOpen] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [newPlaylistSelectedTrackIds, setNewPlaylistSelectedTrackIds] = useState<string[]>([]);
  const [playlistSearchQuery, setPlaylistSearchQuery] = useState('');
  const [trackToAddToPlaylist, setTrackToAddToPlaylist] = useState<Track | null>(null);
  const [duplicateCleanerOpen, setDuplicateCleanerOpen] = useState(false);

  const filteredSongs = useMemo(
    () => searchTracks(tracks, isMaterial ? inlineQuery : '', codecFilter, sortBy),
    [tracks, isMaterial, inlineQuery, codecFilter, sortBy]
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
      { album: string; artist: string; year: number; addedAt: number; artUrl: string | null; dominantColor: string; tracks: Track[] }
    >();
    for (const t of tracks) {
      const entry = map.get(t.album);
      if (entry) {
        entry.tracks.push(t);
        entry.addedAt = Math.max(entry.addedAt, t.addedAt);
      } else {
        map.set(t.album, {
          album: t.album,
          artist: t.albumArtist,
          year: t.year,
          addedAt: t.addedAt,
          artUrl: t.artUrl,
          dominantColor: t.dominantColor,
          tracks: [t],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.album.localeCompare(b.album));
  }, [tracks]);

  const recentAlbums = useMemo(
    () => [...albums].sort((a, b) => b.addedAt - a.addedAt),
    [albums]
  );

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

  const genreGroups = useMemo(() => buildGenreGroups(tracks), [tracks]);
  const duplicates = useMemo(() => findDuplicateTracks(tracks), [tracks]);
  const redundantDuplicateIds = useMemo(() => {
    const ids: string[] = [];
    for (const group of duplicates) {
      const { redundant } = pickBestDuplicateKeeper(group);
      for (const item of redundant) {
        ids.push(item.id);
      }
    }
    return ids;
  }, [duplicates]);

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

  const selectedPlaylistTitle = useMemo(() => {
    const smart = SMART_PLAYLIST_DEFS.find((p) => p.id === selectedPlaylistId);
    if (smart) return smart.title;
    const custom = customPlaylists.find((p) => p.id === selectedPlaylistId);
    return custom?.name ?? 'Playlist';
  }, [selectedPlaylistId, customPlaylists]);

  const handleExportM3u = () => {
    const label =
      SMART_PLAYLIST_DEFS.find((p) => p.id === selectedPlaylistId)?.title ||
      customPlaylists.find((p) => p.id === selectedPlaylistId)?.name ||
      'Verspor Playlist';
    const content = exportToM3u(label, activePlaylistTracks);
    const fileName = `${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.m3u`;

    if (hasNativeTextDownloadBridge()) {
      const res = saveNativeTextFile({
        content,
        fileName,
        subFolder: 'Playlists',
        mimeType: 'audio/x-mpegurl',
      });
      if (res?.ok) {
        setStatusMessage(`Exported ${activePlaylistTracks.length} tracks to ${res.location || fileName}.`);
      } else {
        setStatusMessage(res?.error || 'Could not export playlist file.');
      }
      return;
    }

    const blob = new Blob([content], { type: 'audio/x-mpegurl' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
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

  if (showRewindView) {
    return (
      <ListeningStatsView
        tracks={tracks}
        accentColor={accentColor}
        accentInkColor={accentInkColor}
        onPlayTrack={onPlayTrack}
        onBack={() => setShowRewindView(false)}
      />
    );
  }

  if (tracks.length === 0 && localTrackCount === 0) {
    return (
      <section className="mx-auto max-w-2xl py-10 px-4 text-center">
        <div
          className={`${
            isMaterial ? 'vesper-glass rounded-3xl' : 'vesper-ios-group rounded-[26px]'
          } p-7 sm:p-8 space-y-5`}
        >
          <ShieldAlert className="mx-auto h-12 w-12" style={{ color: accentColor }} aria-hidden="true" />
          <h1 className="font-display text-2xl font-semibold text-slate-900 dark:text-zinc-50">
            {storagePermissionGranted ? 'No Local Music Found Yet' : 'Load Your Device Music'}
          </h1>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-zinc-300">
            Grant audio storage access once so Verspor indexes all your device folders, album art, and synced lyrics automatically.
          </p>
          {scanStatusNotice && (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-slate-700 dark:text-amber-200 text-left">
              {scanStatusNotice}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={onGrantAndAutoScan}
              style={
                isMaterial
                  ? { backgroundColor: accentColor, color: accentInkColor }
                  : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
              }
              className={
                isMaterial
                  ? 'min-h-[44px] rounded-full px-5 py-2.5 text-sm font-semibold transition-opacity hover:opacity-90'
                  : 'vesper-liquid-btn-accent min-h-[44px] rounded-full px-5 py-2.5 text-sm font-semibold'
              }
            >
              Allow & Auto-Scan Storage
            </button>
            <button
              type="button"
              onClick={onPickAudioFiles}
              className={
                isMaterial
                  ? 'min-h-[44px] rounded-full border border-slate-200 dark:border-white/[0.12] bg-white/80 dark:bg-white/[0.06] px-5 py-2.5 text-sm font-semibold text-slate-800 dark:text-zinc-100 hover:bg-white dark:hover:bg-white/[0.1]'
                  : 'vesper-liquid-btn min-h-[44px] rounded-full px-5 py-2.5 text-sm font-semibold text-slate-800 dark:text-zinc-100'
              }
            >
              Select Audio Files
            </button>
          </div>
        </div>
      </section>
    );
  }

  const activeCategoryLabel = HUB_MENU_ITEMS.find((m) => m.id === effectiveTab)?.label ?? 'Library';

  const cycleSortField = () => {
    const order: SortField[] = ['addedAt', 'title', 'artist', 'sampleRate'];
    const next = order[(order.indexOf(sortBy) + 1) % order.length];
    setSortBy(next);
  };

  const playlistTotalCount = SMART_PLAYLIST_DEFS.length + customPlaylists.length;

  return (
    <section className="space-y-5">
      {/* Header & Tabs: Material You vs Verspor Glass Hub */}
      {isMaterial ? (
        <div className="space-y-4">
          {/* Material Library Header */}
          <div className="flex items-center justify-between gap-3 pt-1">
            <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
              Library
            </h1>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={isScanning}
                onClick={onScanLocalFolder}
                aria-label="Scan local music folder"
                title="Scan Music Folder"
                className="flex h-10 w-10 items-center justify-center rounded-full text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-white/[0.08]"
              >
                {isScanning ? (
                  <RefreshCw className="h-5 w-5 animate-spin" aria-hidden="true" />
                ) : (
                  <Folder className="h-5 w-5" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                disabled={isScanning}
                onClick={onPickAudioFiles}
                aria-label="Add audio files"
                title="Select Audio Files"
                className="flex h-10 w-10 items-center justify-center rounded-full text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-white/[0.08]"
              >
                <FileAudio className="h-5 w-5" aria-hidden="true" />
              </button>

              <div className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((o) => !o)}
                  aria-expanded={menuOpen}
                  aria-label="More library tools"
                  className="flex h-10 w-10 items-center justify-center rounded-full text-slate-600 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.08]"
                >
                  <MoreVertical className="h-5 w-5" aria-hidden="true" />
                </button>
                {menuOpen && (
                  <div
                    role="menu"
                    aria-label="Library overflow tools"
                    className="vesper-glass absolute right-0 top-12 z-40 w-64 rounded-2xl p-3 space-y-1.5 shadow-xl"
                  >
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

                    {onOpenBatchTagFix && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onOpenBatchTagFix();
                        }}
                        className="flex w-full min-h-[40px] items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
                      >
                        <Sparkles className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                        <span>Batch Clean Tags</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onNavigateSettings();
                      }}
                      className="flex w-full min-h-[40px] items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
                    >
                      <Folder className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                      <span>Folder Visibility & Filters</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Inline Pill Search Bar */}
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-zinc-400"
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search your library"
              value={inlineQuery}
              onChange={(e) => {
                setInlineQuery(e.target.value);
                if (effectiveTab !== 'songs') onChangeTab('songs');
              }}
              placeholder="Search your library"
              className="h-12 w-full rounded-full pl-11 pr-11 text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-500 dark:placeholder:text-zinc-400 border border-[var(--mat-border)] focus:outline-2"
              style={{ backgroundColor: 'var(--mat-card)' }}
            />
            {inlineQuery && (
              <button
                type="button"
                aria-label="Clear library search"
                onClick={() => setInlineQuery('')}
                className="absolute right-3 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Horizontal Underline Category Tabs */}
          <nav
            aria-label="Library categories"
            className="flex items-center gap-5 overflow-x-auto no-scrollbar border-b border-[var(--mat-border)]"
          >
            {MATERIAL_TAB_ORDER.map((tab) => {
              const active = effectiveTab === tab.id;
              const badgeCount =
                tab.id === 'songs'
                  ? tracks.length
                  : tab.id === 'albums'
                  ? albums.length
                  : tab.id === 'playlists'
                  ? playlistTotalCount
                  : null;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onChangeTab(tab.id)}
                  style={active ? { color: accentColor } : undefined}
                  className={`relative pb-3 text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'font-semibold'
                      : 'text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100'
                  }`}
                >
                  <span>
                    {tab.label}
                    {badgeCount !== null ? ` ${badgeCount}` : ''}
                  </span>
                  {active && (
                    <span
                      aria-hidden="true"
                      style={{ backgroundColor: accentColor }}
                      className="absolute inset-x-0 bottom-0 h-[3px] rounded-t-full"
                    />
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      ) : effectiveTab === 'hub' ? (
        <div className="space-y-3">
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={isScanning}
              onClick={onScanLocalFolder}
              aria-label="Scan local music folder"
              title="Scan Music Folder"
              className="vesper-liquid-btn flex h-10 w-10 items-center justify-center rounded-full"
              style={{ color: accentColor }}
            >
              {isScanning ? (
                <RefreshCw className="h-5 w-5 animate-spin" aria-hidden="true" />
              ) : (
                <FolderSearch className="h-5 w-5" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={onNavigateSearch}
              aria-label="Search library"
              title="Search Library"
              className="vesper-liquid-btn flex h-10 w-10 items-center justify-center rounded-full"
              style={{ color: accentColor }}
            >
              <Search className="h-5 w-5" aria-hidden="true" />
            </button>

            <button
              type="button"
              disabled={isScanning}
              onClick={onPickAudioFiles}
              aria-label="Add audio files"
              title="Select Audio Files"
              className="vesper-liquid-btn flex h-10 w-10 items-center justify-center rounded-full"
              style={{ color: accentColor }}
            >
              <FileAudio className="h-5 w-5" aria-hidden="true" />
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                aria-expanded={menuOpen}
                aria-label="More library tools"
                className="vesper-liquid-btn flex h-10 w-10 items-center justify-center rounded-full text-slate-700 dark:text-white"
              >
                <MoreVertical className="h-5 w-5" aria-hidden="true" />
              </button>

              {menuOpen && (
                <div
                  role="menu"
                  aria-label="Library overflow tools"
                  className="vesper-glass absolute right-0 top-12 z-40 w-64 rounded-2xl p-3 space-y-1.5"
                >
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

                  {onOpenBatchTagFix && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenBatchTagFix();
                      }}
                      className="flex w-full min-h-[40px] items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
                    >
                      <Sparkles className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                      <span>Batch Clean Tags</span>
                    </button>
                  )}

                  {onOpenBatchEnrich && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenBatchEnrich();
                      }}
                      className="flex w-full min-h-[40px] items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
                    >
                      <ImagePlus className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                      <span>Fetch Missing Art &amp; Lyrics</span>
                    </button>
                  )}

                  {onOpenDrScanner && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenDrScanner(tracks, 'Full Library');
                      }}
                      className="flex w-full min-h-[40px] items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
                    >
                      <Activity className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                      <span>Scan Library DR &amp; ReplayGain</span>
                    </button>
                  )}

                  {onOpenAbxTest && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenAbxTest();
                      }}
                      className="flex w-full min-h-[40px] items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
                    >
                      <FlaskConical className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                      <span>ABX Lossless Blind Test</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onNavigateSettings();
                    }}
                    className="flex w-full min-h-[40px] items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
                  >
                    <Folder className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                    <span>Folder Visibility & Filters</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
              Library
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              <span className="font-mono tabular-nums">{tracks.length}</span> of {allRawTrackCount} tracks
              {excludedCount > 0 && (
                <>
                  <span aria-hidden="true" className="mx-1.5">·</span>
                  <button
                    type="button"
                    onClick={onNavigateSettings}
                    className="underline decoration-slate-400/50 underline-offset-4 hover:text-slate-900 dark:hover:text-zinc-100"
                  >
                    {excludedCount} hidden
                  </button>
                </>
              )}
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => onChangeTab('hub')}
                aria-label="Back to Library hub"
                style={{ color: accentColor }}
                className="vesper-liquid-btn inline-flex h-10 items-center gap-1 rounded-full pr-3.5 pl-2.5 text-sm font-medium"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Library</span>
              </button>
              <h1 className="font-display text-2xl md:text-3xl font-bold tracking-tight text-slate-900 dark:text-zinc-50 truncate">
                {activeCategoryLabel}
              </h1>
            </div>

            <div className="vesper-ios-segmented flex flex-nowrap overflow-x-auto no-scrollbar items-center gap-1 rounded-full border border-slate-200/80 dark:border-white/[0.08] p-1 max-w-full">
              {HUB_MENU_ITEMS.map((item) => {
                const active = effectiveTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onChangeTab(item.id)}
                    style={active ? { color: accentColor } : undefined}
                    className={`min-h-[34px] rounded-full px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-all ${
                      active
                        ? 'vesper-ios-segmented-active font-semibold'
                        : 'text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {(statusMessage || scanStatusNotice) && (
        <div className="vesper-glass rounded-2xl px-4 py-2.5 text-xs text-slate-700 dark:text-zinc-200">
          {statusMessage || scanStatusNotice}
        </div>
      )}

      {/* MORNYE HUB VIEW */}
      {!isMaterial && effectiveTab === 'hub' && (
        <div className="space-y-6">
          <div className="vesper-ios-group overflow-hidden rounded-[26px] divide-y divide-slate-200/70 dark:divide-white/[0.07]">
            {HUB_MENU_ITEMS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeTab(item.id)}
                  className="relative z-[2] flex w-full min-h-[58px] items-center justify-between gap-3 px-4 py-3 text-left hover:bg-white/[0.04] active:bg-white/[0.07] transition-colors"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ring-1 ring-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]"
                      style={{ backgroundColor: `${accentColor}24`, color: accentColor }}
                    >
                      <Icon className="h-[19px] w-[19px]" aria-hidden="true" />
                    </span>
                    <span className="font-display text-[17px] font-medium text-slate-900 dark:text-white">
                      {item.label}
                    </span>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400 dark:text-zinc-400 shrink-0" aria-hidden="true" />
                </button>
              );
            })}
          </div>

          <div
            className="relative overflow-hidden rounded-3xl p-5 sm:p-6 text-slate-950 shadow-lg"
            style={{
              background: 'linear-gradient(135deg, #2b82f6 0%, #8ebeff 52%, #ded0f8 100%)',
            }}
          >
            <div className="flex items-center justify-between gap-4">
              <button
                type="button"
                onClick={() => setStoryRecapOpen(true)}
                className="min-w-0 flex-1 text-left space-y-1.5"
              >
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-950/85">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Year-end Rewind</span>
                </div>
                <div className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-950">
                  Your 2026 in Music
                </div>
                <div className="text-xs sm:text-sm text-slate-900/75 max-w-md">
                  Your top artists, lossless masters and moments of the year
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  const topMix = [...tracks].sort((a, b) => b.playCount - a.playCount);
                  if (topMix.length > 0) {
                    onPlayTrack(topMix[0], topMix);
                  } else {
                    setShowRewindView(true);
                  }
                }}
                aria-label="Play Your 2026 in Music mix"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-black text-white shadow-lg transition-transform hover:scale-105"
              >
                <Play className="h-5 w-5 fill-current ml-0.5" style={{ color: accentColor }} aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="space-y-3.5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-zinc-50">
                Recently Added
              </h2>
              <button
                type="button"
                onClick={() => onChangeTab('albums')}
                className="text-xs font-medium"
                style={{ color: accentColor }}
              >
                View all
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
              {recentAlbums.slice(0, 6).map((alb) => (
                <button
                  key={alb.album}
                  type="button"
                  onClick={() => onPlayTrack(alb.tracks[0], alb.tracks)}
                  className="vesper-glass group text-left rounded-2xl p-2.5 transition-transform hover:-translate-y-0.5"
                >
                  <AlbumCover
                    artUrl={alb.artUrl}
                    title={alb.album}
                    dominantColor={alb.dominantColor}
                    className="aspect-square w-full rounded-xl"
                  />
                  <div className="mt-2.5 truncate font-display text-sm font-semibold text-slate-900 dark:text-zinc-100">
                    {alb.album}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-zinc-400">
                    {alb.artist}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SUB-VIEW 1: SONGS */}
      {effectiveTab === 'songs' && (
        isMaterial ? (
          <div className="space-y-4">
            {/* Material Rewind Banner */}
            {!inlineQuery && (
              <div
                className="relative overflow-hidden rounded-3xl p-5 flex items-center justify-between gap-4 shadow-sm"
                style={{
                  background: `linear-gradient(125deg, ${accentColor} 0%, #c7d2fe 100%)`,
                  color: '#0f172a',
                }}
              >
                <button
                  type="button"
                  onClick={() => setStoryRecapOpen(true)}
                  className="min-w-0 flex-1 text-left space-y-1"
                >
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900/80">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Year-end Rewind</span>
                  </div>
                  <div className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-950">
                    Your 2026 in Music
                  </div>
                  <div className="text-xs text-slate-800/85">
                    Top artists, tracks & lossless stats
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const topMix = [...tracks].sort((a, b) => b.playCount - a.playCount);
                    if (topMix.length > 0) onPlayTrack(topMix[0], topMix);
                  }}
                  aria-label="Play Your 2026 in Music mix"
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-slate-950 text-white shadow-md hover:scale-105 transition-transform"
                >
                  <Play className="h-5 w-5 fill-current ml-0.5" style={{ color: accentColor }} aria-hidden="true" />
                </button>
              </div>
            )}

            {/* Material Songs Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 py-1">
              <div className="text-sm font-medium text-slate-600 dark:text-zinc-300 tabular-nums">
                {filteredSongs.length} {filteredSongs.length === 1 ? 'track' : 'tracks'}
              </div>
              <div className="flex items-center gap-2 sm:gap-3">
                <button
                  type="button"
                  aria-label="Shuffle all songs"
                  onClick={() => {
                    if (filteredSongs.length > 0) {
                      const shuffled = [...filteredSongs].sort(() => Math.random() - 0.5);
                      onPlayTrack(shuffled[0], shuffled);
                    }
                  }}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-slate-600 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.08]"
                >
                  <Shuffle className="h-4 w-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={cycleSortField}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-white/[0.08]"
                >
                  <ArrowDownUp className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{SORT_LABELS[sortBy]}</span>
                </button>

                {duplicates.length > 0 && onHideTracks && (
                  <button
                    type="button"
                    onClick={() => setDuplicateCleanerOpen(true)}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-3 text-xs font-semibold text-amber-700 dark:text-amber-300 hover:bg-amber-500/20"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Duplicates ({duplicates.length})</span>
                  </button>
                )}

                <select
                  aria-label="Filter audio format"
                  value={codecFilter}
                  onChange={(e) => setCodecFilter(e.target.value as CodecFilter)}
                  className="min-h-[44px] rounded-full border border-[var(--mat-border)] bg-white/90 dark:bg-zinc-900 px-3.5 text-xs font-medium text-slate-900 dark:text-zinc-100"
                >
                  {CODEC_FILTERS.map((f) => (
                    <option key={f.id} value={f.id}>
                      Format: {f.label}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setMaterialSongLayout((l) => (l === 'grid' ? 'list' : 'grid'))}
                  aria-label={materialSongLayout === 'grid' ? 'Switch to list view' : 'Switch to grid view'}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-slate-700 dark:text-zinc-200 hover:bg-slate-200/70 dark:hover:bg-white/[0.08]"
                >
                  {materialSongLayout === 'grid' ? (
                    <List className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            {materialSongLayout === 'grid' ? (
              filteredSongs.length === 0 ? (
                <div
                  className="rounded-[24px] border border-[var(--mat-border)] p-10 text-center text-sm text-slate-500 dark:text-zinc-400"
                  style={{ backgroundColor: 'var(--mat-card)' }}
                >
                  No tracks match your current filter.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
                  {filteredSongs.map((track) => {
                    const isCurrent = track.id === activeTrackId;
                    return (
                      <div
                        key={track.id}
                        style={{ backgroundColor: 'var(--mat-card)' }}
                        className="group space-y-2.5 min-w-0 rounded-[24px] border border-[var(--mat-border)] p-2.5 transition-colors hover:bg-[var(--mat-card-alt)]"
                      >
                        <div className="relative aspect-square overflow-hidden rounded-2xl">
                          <button
                            type="button"
                            onClick={() => onPlayTrack(track, filteredSongs)}
                            aria-label={`Play ${track.title} by ${track.artist}`}
                            className="h-full w-full block text-left"
                          >
                            <AlbumCover
                              artUrl={track.artUrl}
                              title={track.album}
                              dominantColor={track.dominantColor}
                              size="md"
                              className="h-full w-full rounded-none"
                            />
                          </button>

                          <button
                            type="button"
                            onClick={() => onAddToQueueNext(track)}
                            aria-label={`Queue ${track.title} next`}
                            className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/80"
                          >
                            <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>

                          <button
                            type="button"
                            onClick={() => onPlayTrack(track, filteredSongs)}
                            aria-label={`Play ${track.title}`}
                            style={{ backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }}
                            className={`absolute bottom-2 right-2 flex h-10 w-10 items-center justify-center shadow-lg transition-transform hover:scale-105 active:scale-95 ${
                              isCurrent && isPlaying ? 'rounded-full' : 'rounded-[14px]'
                            }`}
                          >
                            <Play className="h-4 w-4 fill-current ml-0.5" aria-hidden="true" />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => onPlayTrack(track, filteredSongs)}
                          className="block w-full text-left min-w-0 px-0.5"
                        >
                          <div
                            className="truncate text-sm font-semibold text-slate-900 dark:text-zinc-100"
                            style={isCurrent ? { color: accentColor } : undefined}
                          >
                            {track.title}
                          </div>
                          <div className="truncate text-xs text-slate-500 dark:text-zinc-400">
                            {track.artist} · {track.album}
                          </div>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )
            ) : (
              <TrackListTable
                tracks={filteredSongs}
                activeTrackId={activeTrackId}
                isPlaying={isPlaying}
                accentColor={accentColor}
                isMaterial={isMaterial}
                onPlayTrack={(t) => onPlayTrack(t, filteredSongs)}
                onAddToQueueNext={onAddToQueueNext}
                onEditTags={onEditTags}
                onImportLrc={onImportLrc}
                onStatusNotice={setStatusMessage}
                onAddToPlaylist={(t) => setTrackToAddToPlaylist(t)}
                onCutRingtone={onCutRingtone}
                onStartRadio={onStartRadio}
                onHideTrack={onHideTracks ? (t) => onHideTracks([t.id]) : undefined}
                emptyMessage="No tracks match your current filter."
              />
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter audio format"
                  value={codecFilter}
                  onChange={(e) => setCodecFilter(e.target.value as CodecFilter)}
                  className="vesper-glass-input min-h-[44px] rounded-full px-3.5 text-xs font-medium text-slate-900 dark:text-zinc-100"
                >
                  {CODEC_FILTERS.map((f) => (
                    <option key={f.id} value={f.id}>
                      Format: {f.label}
                    </option>
                  ))}
                </select>

                {duplicates.length > 0 && onHideTracks && (
                  <button
                    type="button"
                    onClick={() => setDuplicateCleanerOpen(true)}
                    className="vesper-liquid-pill inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold text-amber-700 dark:text-amber-300"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Clean {duplicates.length} Duplicates</span>
                  </button>
                )}
              </div>

              <select
                aria-label="Sort songs"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortField)}
                className="vesper-glass-input min-h-[44px] rounded-full px-3.5 text-xs font-medium text-slate-900 dark:text-zinc-100"
              >
                <option value="title">Sort: Title</option>
                <option value="artist">Sort: Artist</option>
                <option value="sampleRate">Sort: Highest Sample Rate</option>
                <option value="addedAt">Sort: Recently Added</option>
              </select>
            </div>

            <TrackListTable
              tracks={filteredSongs}
              activeTrackId={activeTrackId}
              isPlaying={isPlaying}
              accentColor={accentColor}
              isMaterial={isMaterial}
              onPlayTrack={(t) => onPlayTrack(t, filteredSongs)}
              onAddToQueueNext={onAddToQueueNext}
              onEditTags={onEditTags}
              onImportLrc={onImportLrc}
              onStatusNotice={setStatusMessage}
              onAddToPlaylist={(t) => setTrackToAddToPlaylist(t)}
              onCutRingtone={onCutRingtone}
              onStartRadio={onStartRadio}
              onHideTrack={onHideTracks ? (t) => onHideTracks([t.id]) : undefined}
              emptyMessage="No tracks match your current filter."
            />
          </div>
        )
      )}

      {/* SUB-VIEW 2: TRUE HIERARCHICAL NESTED FOLDERS */}
      {effectiveTab === 'folders' && (
        <div className="space-y-4">
          <div
            className={`${
              isMaterial ? 'vesper-glass rounded-2xl' : 'vesper-ios-group rounded-[26px]'
            } p-4 space-y-3`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                {activeFolderNode.parentPath !== null && (
                  <button
                    type="button"
                    onClick={() => onChangeFolderPath(activeFolderNode.parentPath ?? '/')}
                    aria-label="Go up one folder"
                    className={
                      isMaterial
                        ? 'flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.06] text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.1]'
                        : 'vesper-liquid-btn flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-slate-700 dark:text-zinc-100'
                    }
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
                          className={`min-h-[32px] rounded-full px-2.5 py-1 truncate max-w-[160px] ${
                            isLast
                              ? isMaterial
                                ? 'font-semibold bg-slate-100 dark:bg-white/[0.08]'
                                : 'vesper-liquid-pill font-semibold'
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

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {activeFolderNode.directTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onPlayFolder(activeFolderNode.directTracks, true)}
                    style={
                      isMaterial
                        ? { backgroundColor: accentColor, color: accentInkColor }
                        : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                    }
                    className={
                      isMaterial
                        ? 'inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold whitespace-nowrap hover:opacity-90'
                        : 'vesper-liquid-btn-accent inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold whitespace-nowrap'
                    }
                  >
                    <FolderSync className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Play Folder (Auto-Next)</span>
                  </button>
                )}

                {activeFolderNode.directTracks.length === 0 && subtreeTracks.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onPlayFolder(subtreeTracks, true)}
                    style={
                      isMaterial
                        ? { backgroundColor: accentColor, color: accentInkColor }
                        : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                    }
                    className={
                      isMaterial
                        ? 'inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold whitespace-nowrap hover:opacity-90'
                        : 'vesper-liquid-btn-accent inline-flex min-h-[40px] items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold whitespace-nowrap'
                    }
                  >
                    <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    <span>Play All Inside ({subtreeTracks.length})</span>
                  </button>
                )}

                {subtreeTracks.length > 0 && onOpenDrScanner && (
                  <button
                    type="button"
                    onClick={() => onOpenDrScanner(subtreeTracks, activeFolderNode.name || activeFolderNode.path)}
                    className={
                      isMaterial
                        ? 'inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-slate-200 dark:border-white/[0.12] bg-white/75 dark:bg-white/[0.06] px-3.5 text-xs font-semibold text-slate-800 dark:text-zinc-100 hover:opacity-90'
                        : 'vesper-liquid-btn inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold text-slate-800 dark:text-zinc-100'
                    }
                  >
                    <Activity className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                    <span>Scan DR</span>
                  </button>
                )}

                {activeFolderNode.path !== '/' && onSaveFolderPreset && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSaveFolderPreset(activeFolderNode.path)}
                      className={
                        isMaterial
                          ? 'inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-slate-200 dark:border-white/[0.12] bg-white/75 dark:bg-white/[0.06] px-3.5 text-xs font-semibold text-slate-800 dark:text-zinc-100 hover:opacity-90'
                          : 'vesper-liquid-btn inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold text-slate-800 dark:text-zinc-100'
                      }
                    >
                      <BookmarkPlus className="h-3.5 w-3.5" style={{ color: accentColor }} aria-hidden="true" />
                      <span>{savedFolderPresets[activeFolderNode.path] ? 'Update Folder EQ' : 'Save Folder EQ'}</span>
                    </button>
                    {savedFolderPresets[activeFolderNode.path] && onClearFolderPreset && (
                      <button
                        type="button"
                        onClick={() => onClearFolderPreset(activeFolderNode.path)}
                        title="Clear saved folder EQ preset"
                        className={
                          isMaterial
                            ? 'flex h-10 w-10 items-center justify-center rounded-full border border-rose-500/30 bg-rose-500/10 text-rose-500'
                            : 'vesper-liquid-btn flex h-10 w-10 items-center justify-center rounded-full text-rose-500'
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>

            {(() => {
              const drTracks = subtreeTracks.filter((t) => typeof t.drScore === 'number' && t.drScore > 0);
              const avgDr =
                drTracks.length > 0
                  ? Math.round(drTracks.reduce((sum, t) => sum + (t.drScore ?? 0), 0) / drTracks.length)
                  : null;
              return (
                <div className="text-xs text-slate-500 dark:text-zinc-400 font-mono truncate">
                  {activeFolderNode.path} · {activeFolderNode.subfolders.length} subfolders ·{' '}
                  {activeFolderNode.directTracks.length} direct tracks ({activeFolderNode.totalTrackCount} total)
                  {avgDr !== null ? ` · Avg DR${avgDr}` : ''}
                  {savedFolderPresets[activeFolderNode.path] ? ' · Auto-EQ Active' : ''}
                </div>
              );
            })()}
          </div>

          {activeFolderNode.subfolders.length > 0 && (
            <div
              className={
                isMaterial
                  ? 'vesper-glass overflow-hidden rounded-2xl divide-y divide-slate-200/70 dark:divide-white/[0.06]'
                  : 'vesper-ios-group overflow-hidden rounded-[26px] divide-y divide-black/[0.06] dark:divide-white/[0.07]'
              }
            >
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
                          className={
                            isMaterial
                              ? 'flex h-10 w-10 items-center justify-center rounded-full border border-slate-200 dark:border-white/[0.08] bg-slate-100 dark:bg-white/[0.05] text-slate-700 dark:text-zinc-200 hover:bg-slate-200 dark:hover:bg-white/[0.12]'
                              : 'vesper-liquid-btn flex h-10 w-10 items-center justify-center rounded-full text-slate-700 dark:text-zinc-100'
                          }
                        >
                          <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onChangeFolderPath(sub.path)}
                        aria-label={`Open folder ${sub.name}`}
                        className="flex h-10 w-10 items-center justify-center rounded-full text-slate-400 dark:text-zinc-400"
                      >
                        <ChevronRight className="h-5 w-5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {activeFolderNode.directTracks.length > 0 ? (
            <TrackListTable
              tracks={activeFolderNode.directTracks}
              activeTrackId={activeTrackId}
              isPlaying={isPlaying}
              accentColor={accentColor}
              isMaterial={isMaterial}
              onPlayTrack={(t) => {
                onPlayFolder(activeFolderNode.directTracks, true);
                onPlayTrack(t, activeFolderNode.directTracks);
              }}
              onAddToQueueNext={onAddToQueueNext}
              onEditTags={onEditTags}
              onImportLrc={onImportLrc}
              onStatusNotice={setStatusMessage}
              onAddToPlaylist={(t) => setTrackToAddToPlaylist(t)}
              onCutRingtone={onCutRingtone}
              onStartRadio={onStartRadio}
              onHideTrack={onHideTracks ? (t) => onHideTracks([t.id]) : undefined}
              emptyMessage=""
            />
          ) : (
            activeFolderNode.subfolders.length === 0 && (
              <div
                className={`${
                  isMaterial ? 'vesper-glass rounded-2xl' : 'vesper-ios-group rounded-[26px]'
                } p-10 text-center text-sm text-slate-500 dark:text-zinc-400`}
              >
                This folder has no audio files matching your include/exclude rules.
              </div>
            )
          )}
        </div>
      )}

      {/* SUB-VIEW 3: GENRES */}
      {effectiveTab === 'genres' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div
            className={
              isMaterial
                ? 'vesper-glass min-w-0 lg:col-span-4 rounded-2xl p-3 divide-y divide-slate-200/70 dark:divide-white/[0.06]'
                : 'vesper-ios-group min-w-0 lg:col-span-4 rounded-[26px] p-2.5 divide-y divide-black/[0.06] dark:divide-white/[0.07]'
            }
          >
            {genreGroups.map((g) => {
              const active = (selectedGenre ?? genreGroups[0]?.genre) === g.genre;
              return (
                <button
                  key={g.genre}
                  type="button"
                  onClick={() => setSelectedGenre(g.genre)}
                  className={`flex w-full min-h-[52px] items-center justify-between px-3 py-2.5 text-left rounded-xl transition-colors ${
                    active
                      ? isMaterial
                        ? 'bg-slate-100 dark:bg-white/[0.09] text-slate-900 dark:text-zinc-50'
                        : 'vesper-glass-inset text-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{g.genre}</div>
                    <div className="text-xs text-slate-400 dark:text-zinc-500 tabular-nums">
                      {g.tracks.length} {g.tracks.length === 1 ? 'track' : 'tracks'}
                      {g.hiResCount > 0 ? ` · ${g.hiResCount} Hi-Res` : ''}
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
                </button>
              );
            })}
          </div>

          <div className="min-w-0 lg:col-span-8">
            <TrackListTable
              tracks={genreGroups.find((g) => g.genre === (selectedGenre ?? genreGroups[0]?.genre))?.tracks ?? []}
              activeTrackId={activeTrackId}
              isPlaying={isPlaying}
              accentColor={accentColor}
              isMaterial={isMaterial}
              onPlayTrack={(t) =>
                onPlayTrack(
                  t,
                  genreGroups.find((g) => g.genre === (selectedGenre ?? genreGroups[0]?.genre))?.tracks ?? []
                )
              }
              onAddToQueueNext={onAddToQueueNext}
              onEditTags={onEditTags}
              onImportLrc={onImportLrc}
              onStatusNotice={setStatusMessage}
              onAddToPlaylist={(t) => setTrackToAddToPlaylist(t)}
              onCutRingtone={onCutRingtone}
              onStartRadio={onStartRadio}
              onHideTrack={onHideTracks ? (t) => onHideTracks([t.id]) : undefined}
              emptyMessage="Select a genre to browse its tracks."
            />
          </div>
        </div>
      )}

      {/* SUB-VIEW 4: ALBUMS (Dedicated Drill-Down or 2×2 Grid) */}
      {effectiveTab === 'albums' && selectedAlbum && (() => {
        const activeAlbumObj = albums.find((a) => a.album === selectedAlbum);
        if (!activeAlbumObj) return null;
        const first = activeAlbumObj.tracks[0];
        return (
          <div className="space-y-4 animate-in fade-in duration-200">
            <button
              type="button"
              onClick={() => setSelectedAlbum(null)}
              className={
                isMaterial
                  ? 'inline-flex min-h-[44px] items-center gap-2 rounded-xl px-3 text-sm font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors'
                  : 'vesper-liquid-btn inline-flex min-h-[42px] items-center gap-2 rounded-full px-4 text-sm font-semibold text-slate-700 dark:text-zinc-100'
              }
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back to Albums</span>
            </button>

            <div
              className={`${
                isMaterial ? 'vesper-glass rounded-2xl' : 'vesper-ios-group rounded-[26px]'
              } p-4 sm:p-6 flex flex-col sm:flex-row items-center sm:items-start gap-4 sm:gap-6`}
            >
              <div className="relative aspect-square w-36 sm:w-44 shrink-0 overflow-hidden rounded-xl shadow-xl">
                <AlbumCover
                  artUrl={activeAlbumObj.artUrl}
                  title={activeAlbumObj.album}
                  dominantColor={activeAlbumObj.dominantColor}
                  size="lg"
                  className="h-full w-full rounded-none"
                />
              </div>
              <div className="flex-1 min-w-0 text-center sm:text-left space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
                  Album Master
                </div>
                <h2 className="font-display text-xl sm:text-2xl md:text-3xl font-bold text-slate-900 dark:text-zinc-50 truncate">
                  {activeAlbumObj.album}
                </h2>
                <div className="text-sm sm:text-base font-medium text-slate-700 dark:text-zinc-200">
                  {activeAlbumObj.artist}
                </div>
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-xs text-slate-500 dark:text-zinc-400 font-mono">
                  <span>{activeAlbumObj.year || 'Audiophile Master'}</span>
                  <span>·</span>
                  <span>{activeAlbumObj.tracks.length} tracks</span>
                  <span>·</span>
                  <span>{first.codec} {first.bitDepth}bit/{formatSampleRate(first.sampleRateHz)}</span>
                </div>
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => onPlayTrack(activeAlbumObj.tracks[0], activeAlbumObj.tracks)}
                    style={
                      isMaterial
                        ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                        : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                    }
                    className={
                      isMaterial
                        ? 'inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 text-sm font-semibold shadow-md hover:opacity-90 active:scale-95 transition-transform'
                        : 'vesper-liquid-btn-accent inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 text-sm font-semibold'
                    }
                  >
                    <Play className="h-4 w-4 fill-current ml-0.5" aria-hidden="true" />
                    <span>Play Album</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const shuffled = [...activeAlbumObj.tracks].sort(() => Math.random() - 0.5);
                      onPlayTrack(shuffled[0], shuffled);
                    }}
                    className={
                      isMaterial
                        ? 'inline-flex min-h-[44px] items-center gap-2 rounded-full border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.05] px-4 text-sm font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.1] transition-colors'
                        : 'vesper-liquid-btn inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-sm font-medium text-slate-800 dark:text-zinc-100'
                    }
                  >
                    <Shuffle className="h-4 w-4" aria-hidden="true" />
                    <span>Shuffle</span>
                  </button>
                </div>
              </div>
            </div>

            <TrackListTable
              tracks={activeAlbumObj.tracks}
              activeTrackId={activeTrackId}
              isPlaying={isPlaying}
              accentColor={accentColor}
              isMaterial={isMaterial}
              onPlayTrack={(t) => onPlayTrack(t, activeAlbumObj.tracks)}
              onAddToQueueNext={onAddToQueueNext}
              onEditTags={onEditTags}
              onImportLrc={onImportLrc}
              onStatusNotice={setStatusMessage}
              onAddToPlaylist={(t) => setTrackToAddToPlaylist(t)}
              onCutRingtone={onCutRingtone}
              onStartRadio={onStartRadio}
              onHideTrack={onHideTracks ? (t) => onHideTracks([t.id]) : undefined}
              emptyMessage="No tracks in this album."
            />
          </div>
        );
      })()}

      {effectiveTab === 'albums' && !selectedAlbum && (
        <div className="space-y-4">
          <div
            data-testid="albums-grid"
            data-album-grid-cols="2"
            className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4"
          >
            {albums.map((alb) => (
              <div
                key={alb.album}
                className={`${
                  isMaterial ? 'vesper-glass rounded-2xl' : 'vesper-ios-group rounded-[22px]'
                } group relative flex flex-col p-2.5 sm:p-3 transition-transform hover:-translate-y-0.5`}
              >
                <div className="relative aspect-square w-full overflow-hidden rounded-xl">
                  <button
                    type="button"
                    onClick={() => setSelectedAlbum(alb.album)}
                    aria-label={`View album ${alb.album} by ${alb.artist}`}
                    className="block h-full w-full text-left focus-visible:outline-2"
                  >
                    <AlbumCover
                      artUrl={alb.artUrl}
                      title={alb.album}
                      dominantColor={alb.dominantColor}
                      size="md"
                      className="h-full w-full rounded-none"
                    />
                  </button>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onPlayTrack(alb.tracks[0], alb.tracks);
                    }}
                    style={
                      isMaterial
                        ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                        : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                    }
                    aria-label={`Play album ${alb.album}`}
                    className={
                      isMaterial
                        ? 'absolute bottom-2 right-2 flex h-9 w-9 items-center justify-center rounded-full shadow-md transition-transform hover:scale-105 active:scale-95'
                        : 'vesper-liquid-btn-accent absolute bottom-2 right-2 flex h-9 w-9 items-center justify-center rounded-full shadow-md'
                    }
                  >
                    <Play className="h-4 w-4 fill-current ml-0.5" aria-hidden="true" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedAlbum(alb.album)}
                  className="mt-2.5 w-full text-left min-w-0 px-0.5"
                >
                  <div className="truncate font-display text-xs sm:text-sm font-semibold leading-tight text-slate-900 dark:text-zinc-100">
                    {alb.album}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] sm:text-xs text-slate-500 dark:text-zinc-400">
                    {alb.artist}
                  </div>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUB-VIEW 5: ARTISTS (Dedicated Drill-Down or Catalog List) */}
      {effectiveTab === 'artists' && selectedArtist && (() => {
        const activeArtistObj = artists.find((a) => a.artist === selectedArtist);
        if (!activeArtistObj) return null;
        return (
          <div className="space-y-4 animate-in fade-in duration-200">
            <button
              type="button"
              onClick={() => setSelectedArtist(null)}
              className={
                isMaterial
                  ? 'inline-flex min-h-[44px] items-center gap-2 rounded-xl px-3 text-sm font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors'
                  : 'vesper-liquid-btn inline-flex min-h-[42px] items-center gap-2 rounded-full px-4 text-sm font-semibold text-slate-700 dark:text-zinc-100'
              }
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back to Artists</span>
            </button>

            <div
              className={`${
                isMaterial ? 'vesper-glass rounded-2xl' : 'vesper-ios-group rounded-[26px]'
              } p-4 sm:p-6 flex flex-col sm:flex-row items-center sm:items-start gap-4 sm:gap-6`}
            >
              <div className="flex h-28 w-28 sm:h-36 sm:w-36 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500/20 via-purple-500/20 to-pink-500/20 shadow-xl overflow-hidden border border-white/10">
                <Mic2 className="h-12 w-12 text-slate-500 dark:text-zinc-300" aria-hidden="true" />
              </div>
              <div className="flex-1 min-w-0 text-center sm:text-left space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
                  Artist Catalog
                </div>
                <h2 className="font-display text-xl sm:text-2xl md:text-3xl font-bold text-slate-900 dark:text-zinc-50 truncate">
                  {activeArtistObj.artist}
                </h2>
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-xs text-slate-500 dark:text-zinc-400 font-mono">
                  <span>{activeArtistObj.albums.size} {activeArtistObj.albums.size === 1 ? 'album' : 'albums'}</span>
                  <span>·</span>
                  <span>{activeArtistObj.tracks.length} lossless tracks</span>
                </div>
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => onPlayTrack(activeArtistObj.tracks[0], activeArtistObj.tracks)}
                    style={
                      isMaterial
                        ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                        : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                    }
                    className={
                      isMaterial
                        ? 'inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 text-sm font-semibold shadow-md hover:opacity-90 active:scale-95 transition-transform'
                        : 'vesper-liquid-btn-accent inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 text-sm font-semibold'
                    }
                  >
                    <Play className="h-4 w-4 fill-current ml-0.5" aria-hidden="true" />
                    <span>Play Artist</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const shuffled = [...activeArtistObj.tracks].sort(() => Math.random() - 0.5);
                      onPlayTrack(shuffled[0], shuffled);
                    }}
                    className={
                      isMaterial
                        ? 'inline-flex min-h-[44px] items-center gap-2 rounded-full border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.05] px-4 text-sm font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.1] transition-colors'
                        : 'vesper-liquid-btn inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-sm font-medium text-slate-800 dark:text-zinc-100'
                    }
                  >
                    <Shuffle className="h-4 w-4" aria-hidden="true" />
                    <span>Shuffle</span>
                  </button>
                </div>
              </div>
            </div>

            <TrackListTable
              tracks={activeArtistObj.tracks}
              activeTrackId={activeTrackId}
              isPlaying={isPlaying}
              accentColor={accentColor}
              isMaterial={isMaterial}
              onPlayTrack={(t) => onPlayTrack(t, activeArtistObj.tracks)}
              onAddToQueueNext={onAddToQueueNext}
              onEditTags={onEditTags}
              onImportLrc={onImportLrc}
              onStatusNotice={setStatusMessage}
              onAddToPlaylist={(t) => setTrackToAddToPlaylist(t)}
              onCutRingtone={onCutRingtone}
              onStartRadio={onStartRadio}
              onHideTrack={onHideTracks ? (t) => onHideTracks([t.id]) : undefined}
              emptyMessage="No tracks found for this artist."
            />
          </div>
        );
      })()}

      {effectiveTab === 'artists' && !selectedArtist && (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
          {artists.map((ar) => (
            <button
              key={ar.artist}
              type="button"
              onClick={() => setSelectedArtist(ar.artist)}
              className={`${
                isMaterial ? 'vesper-glass rounded-2xl' : 'vesper-ios-group rounded-[22px]'
              } flex min-h-[58px] items-center justify-between p-3.5 text-left hover:scale-[1.01] transition-all`}
            >
              <div className="min-w-0 pr-2">
                <div className="truncate text-sm font-semibold text-slate-900 dark:text-zinc-100">{ar.artist}</div>
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  {ar.albums.size} {ar.albums.size === 1 ? 'album' : 'albums'} · {ar.tracks.length} tracks
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}

      {/* SUB-VIEW 6: PLAYLISTS, M3U & DUPLICATE FINDER */}
      {effectiveTab === 'playlists' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="min-w-0 lg:col-span-4 space-y-4">
            <div
              className={`${
                isMaterial ? 'vesper-glass rounded-2xl' : 'vesper-ios-group rounded-[26px]'
              } p-4 space-y-3`}
            >
              <div className="flex items-center justify-between pb-2 border-b border-slate-200/60 dark:border-white/[0.07]">
                <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                  Playlists
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setNewPlaylistName('');
                    setNewPlaylistSelectedTrackIds([]);
                    setPlaylistSearchQuery('');
                    setIsCreatePlaylistOpen(true);
                  }}
                  style={
                    isMaterial
                      ? { backgroundColor: accentColor, color: accentInkColor }
                      : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                  }
                  className={
                    isMaterial
                      ? 'inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold shadow hover:opacity-90 active:scale-95 transition-transform'
                      : 'vesper-liquid-btn-accent inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold shadow'
                  }
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>New Playlist</span>
                </button>
              </div>

              <div className="space-y-1">
                {SMART_PLAYLIST_DEFS.map((sp) => (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => setSelectedPlaylistId(sp.id)}
                    className={`flex w-full min-h-[50px] items-center justify-between rounded-xl px-3 py-2 text-left transition-colors ${
                      selectedPlaylistId === sp.id
                        ? isMaterial
                          ? 'bg-slate-100 dark:bg-white/[0.09] text-slate-900 dark:text-zinc-50'
                          : 'vesper-glass-inset text-slate-900 dark:text-white'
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
                  <div
                    key={cp.id}
                    className={`flex w-full min-h-[48px] items-center justify-between rounded-xl px-3 py-1.5 transition-colors ${
                      selectedPlaylistId === cp.id
                        ? isMaterial
                          ? 'bg-slate-100 dark:bg-white/[0.09] text-slate-900 dark:text-zinc-50'
                          : 'vesper-glass-inset text-slate-900 dark:text-white'
                        : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedPlaylistId(cp.id)}
                      className="flex-1 min-w-0 text-left py-1"
                    >
                      <div className="text-sm font-medium truncate">{cp.name}</div>
                      <div className="text-xs text-slate-400 dark:text-zinc-500 font-mono">
                        {cp.trackIds.length} {cp.trackIds.length === 1 ? 'track' : 'tracks'}
                      </div>
                    </button>
                    {onDeletePlaylist && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeletePlaylist(cp.id);
                          if (selectedPlaylistId === cp.id) {
                            setSelectedPlaylistId('hires-flac');
                          }
                        }}
                        aria-label={`Delete ${cp.name}`}
                        title="Delete playlist"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-500/10 transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div
              className={`${
                isMaterial ? 'vesper-glass rounded-2xl' : 'vesper-ios-group rounded-[26px]'
              } p-4 space-y-3`}
            >
              <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">M3U Playlist Tools</div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleExportM3u}
                  className={
                    isMaterial
                      ? 'inline-flex min-h-[40px] items-center gap-2 rounded-full border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.05] px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.1]'
                      : 'vesper-liquid-btn inline-flex min-h-[40px] items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-zinc-100'
                  }
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Export M3U</span>
                </button>

                <label
                  className={
                    isMaterial
                      ? 'inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-full border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.05] px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.1]'
                      : 'vesper-liquid-btn inline-flex min-h-[40px] cursor-pointer items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-zinc-100'
                  }
                >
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
              <div
                className={`${
                  isMaterial ? 'vesper-glass rounded-2xl' : 'vesper-ios-group rounded-[26px]'
                } p-4 space-y-2.5`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                    Duplicate Finder ({duplicates.length} groups)
                  </div>
                  {onHideTracks && (
                    <button
                      type="button"
                      onClick={() => setDuplicateCleanerOpen(true)}
                      style={{ color: accentColor }}
                      className="text-xs font-semibold hover:underline"
                    >
                      Clean All
                    </button>
                  )}
                </div>
                {duplicates.map((group) => (
                  <div key={group.key} className="space-y-1 border-t border-slate-200/70 dark:border-white/[0.07] pt-2">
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

          <div className="min-w-0 lg:col-span-8 space-y-3">
            <div
              className={`${
                isMaterial ? 'vesper-glass rounded-2xl' : 'vesper-ios-group rounded-[26px]'
              } p-4 flex flex-wrap items-center justify-between gap-3`}
            >
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-bold truncate text-slate-900 dark:text-zinc-100">
                  {selectedPlaylistTitle}
                </h2>
                <div className="text-xs text-slate-500 dark:text-zinc-400 font-mono">
                  {activePlaylistTracks.length} tracks
                </div>
              </div>
              <div className="flex items-center gap-2">
                {activePlaylistTracks.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => onPlayTrack(activePlaylistTracks[0], activePlaylistTracks)}
                      style={
                        isMaterial
                          ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                          : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                      }
                      className={
                        isMaterial
                          ? 'inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold shadow hover:opacity-90 active:scale-95 transition-transform'
                          : 'vesper-liquid-btn-accent inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold shadow'
                      }
                    >
                      <Play className="h-3.5 w-3.5 fill-current ml-0.5" aria-hidden="true" />
                      <span>Play All</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const shuffled = [...activePlaylistTracks].sort(() => Math.random() - 0.5);
                        onPlayTrack(shuffled[0], shuffled);
                      }}
                      className={
                        isMaterial
                          ? 'inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-white/[0.05] px-3.5 text-xs font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.1] transition-colors'
                          : 'vesper-liquid-btn inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-3.5 text-xs font-medium text-slate-800 dark:text-zinc-100'
                      }
                    >
                      <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Shuffle</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            <TrackListTable
              tracks={activePlaylistTracks}
              activeTrackId={activeTrackId}
              isPlaying={isPlaying}
              accentColor={accentColor}
              isMaterial={isMaterial}
              onPlayTrack={(t) => onPlayTrack(t, activePlaylistTracks)}
              onAddToQueueNext={onAddToQueueNext}
              onEditTags={onEditTags}
              onImportLrc={onImportLrc}
              onStatusNotice={setStatusMessage}
              onAddToPlaylist={(t) => setTrackToAddToPlaylist(t)}
              onCutRingtone={onCutRingtone}
              onStartRadio={onStartRadio}
              onHideTrack={onHideTracks ? (t) => onHideTracks([t.id]) : undefined}
              emptyMessage="No tracks in this playlist yet."
            />
          </div>
        </div>
      )}

      {/* CREATE PLAYLIST MODAL */}
      {isCreatePlaylistOpen && (
        <div className="vesper-glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="vesper-glass vesper-glass-modal w-full max-w-md max-h-[85vh] flex flex-col rounded-3xl p-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200/80 dark:border-white/[0.08]">
              <div className="flex items-center gap-2">
                <ListPlus className="h-5 w-5" style={{ color: accentColor }} aria-hidden="true" />
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-zinc-100">
                  Create Playlist
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCreatePlaylistOpen(false)}
                className="p-1 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="py-4 space-y-3 overflow-y-auto">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                  Playlist Name
                </label>
                <input
                  type="text"
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  placeholder="e.g. Audiophile Favorites, Night Drive..."
                  className="vesper-glass-input w-full min-h-[44px] px-3.5 rounded-xl text-sm text-slate-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                  <span>Select Tracks ({newPlaylistSelectedTrackIds.length} selected)</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (newPlaylistSelectedTrackIds.length === tracks.length) {
                        setNewPlaylistSelectedTrackIds([]);
                      } else {
                        setNewPlaylistSelectedTrackIds(tracks.map((t) => t.id));
                      }
                    }}
                    className="text-xs hover:underline"
                    style={{ color: accentColor }}
                  >
                    {newPlaylistSelectedTrackIds.length === tracks.length ? 'Deselect All' : 'Select All'}
                  </button>
                </div>
                <div className="relative mb-2">
                  <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                  <input
                    type="text"
                    value={playlistSearchQuery}
                    onChange={(e) => setPlaylistSearchQuery(e.target.value)}
                    placeholder="Search tracks to add..."
                    className="vesper-glass-input w-full min-h-[36px] pl-9 pr-3 rounded-lg text-xs text-slate-900 dark:text-zinc-100 focus:outline-none"
                  />
                </div>
                <div className="max-h-56 overflow-y-auto space-y-1 pr-1 divide-y divide-slate-100 dark:divide-white/[0.04]">
                  {tracks
                    .filter((t) =>
                      playlistSearchQuery
                        ? t.title.toLowerCase().includes(playlistSearchQuery.toLowerCase()) ||
                          t.artist.toLowerCase().includes(playlistSearchQuery.toLowerCase())
                        : true
                    )
                    .slice(0, 100)
                    .map((t) => {
                      const isSelected = newPlaylistSelectedTrackIds.includes(t.id);
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setNewPlaylistSelectedTrackIds((prev) =>
                              isSelected ? prev.filter((id) => id !== t.id) : [...prev, t.id]
                            );
                          }}
                          className={`w-full flex items-center justify-between p-2 rounded-lg text-left transition-colors ${
                            isSelected
                              ? 'bg-slate-100 dark:bg-white/[0.08]'
                              : 'hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                          }`}
                        >
                          <div className="min-w-0 pr-2">
                            <div className="text-xs font-medium text-slate-900 dark:text-zinc-100 truncate">
                              {t.title}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                              {t.artist} · {t.codec}
                            </div>
                          </div>
                          <div
                            className={`h-5 w-5 shrink-0 rounded flex items-center justify-center border transition-colors ${
                              isSelected
                                ? 'border-transparent text-white'
                                : 'border-slate-300 dark:border-white/20'
                            }`}
                            style={isSelected ? { backgroundColor: accentColor } : undefined}
                          >
                            {isSelected && <Check className="h-3.5 w-3.5 stroke-[3]" aria-hidden="true" />}
                          </div>
                        </button>
                      );
                    })}
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-200/80 dark:border-white/[0.08] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsCreatePlaylistOpen(false)}
                className={
                  isMaterial
                    ? 'px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-white/[0.05]'
                    : 'vesper-liquid-btn px-4 py-2 rounded-full text-xs font-semibold text-slate-700 dark:text-zinc-200'
                }
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!newPlaylistName.trim()}
                onClick={() => {
                  if (!newPlaylistName.trim()) return;
                  if (onCreatePlaylist) {
                    onCreatePlaylist(newPlaylistName.trim(), newPlaylistSelectedTrackIds);
                  }
                  setIsCreatePlaylistOpen(false);
                  setNewPlaylistName('');
                  setNewPlaylistSelectedTrackIds([]);
                }}
                style={
                  newPlaylistName.trim()
                    ? isMaterial
                      ? { backgroundColor: accentColor, color: accentInkColor }
                      : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                    : undefined
                }
                className={
                  isMaterial
                    ? 'px-5 py-2 rounded-xl text-xs font-semibold shadow disabled:opacity-50 disabled:cursor-not-allowed'
                    : 'vesper-liquid-btn-accent px-5 py-2 rounded-full text-xs font-semibold shadow disabled:opacity-50 disabled:cursor-not-allowed'
                }
              >
                Create Playlist
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ADD TRACK TO PLAYLIST MODAL */}
      {trackToAddToPlaylist && (
        <div className="vesper-glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="vesper-glass vesper-glass-modal w-full max-w-sm rounded-3xl p-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200/80 dark:border-white/[0.08]">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-zinc-100">
                  Add to Playlist
                </h3>
                <div className="text-xs text-slate-500 dark:text-zinc-400 truncate max-w-[240px]">
                  {trackToAddToPlaylist.title}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTrackToAddToPlaylist(null)}
                className={
                  isMaterial
                    ? 'p-1 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200'
                    : 'vesper-liquid-btn flex h-8 w-8 items-center justify-center rounded-full text-slate-400 dark:text-zinc-200'
                }
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="py-3 max-h-60 overflow-y-auto space-y-1">
              {customPlaylists.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500 dark:text-zinc-400">
                  No custom playlists yet. Create one first!
                </div>
              ) : (
                customPlaylists.map((cp) => {
                  const alreadyIn = cp.trackIds.includes(trackToAddToPlaylist.id);
                  return (
                    <button
                      key={cp.id}
                      type="button"
                      onClick={() => {
                        if (onUpdatePlaylistTracks) {
                          const updated = alreadyIn
                            ? cp.trackIds.filter((id) => id !== trackToAddToPlaylist.id)
                            : [...cp.trackIds, trackToAddToPlaylist.id];
                          onUpdatePlaylistTracks(cp.id, updated);
                        }
                        setTrackToAddToPlaylist(null);
                      }}
                      className="w-full flex items-center justify-between p-2.5 rounded-xl text-left hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors"
                    >
                      <div>
                        <div className="text-sm font-medium text-slate-900 dark:text-zinc-100 truncate">
                          {cp.name}
                        </div>
                        <div className="text-xs text-slate-400 dark:text-zinc-500 font-mono">
                          {cp.trackIds.length} tracks
                        </div>
                      </div>
                      <span className="text-xs font-semibold" style={{ color: accentColor }}>
                        {alreadyIn ? 'Remove' : '+ Add'}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="pt-2 border-t border-slate-200/80 dark:border-white/[0.08] flex justify-end">
              <button
                type="button"
                onClick={() => setTrackToAddToPlaylist(null)}
                className={
                  isMaterial
                    ? 'px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-white/[0.05]'
                    : 'vesper-liquid-btn px-4 py-2 rounded-full text-xs font-semibold text-slate-700 dark:text-zinc-200'
                }
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SMART DUPLICATE CLEANER MODAL */}
      {duplicateCleanerOpen && onHideTracks && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Duplicate Track Cleaner"
          className="vesper-glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4 animate-in fade-in duration-200"
        >
          <div className="vesper-glass vesper-glass-modal w-full max-w-xl max-h-[85vh] flex flex-col rounded-3xl p-5 border">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200/80 dark:border-white/[0.08]">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-zinc-100">
                  Duplicate Cleaner ({duplicates.length} groups)
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Keeps the highest bit-depth and sample-rate master in each group and hides redundant copies.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDuplicateCleanerOpen(false)}
                aria-label="Close duplicate cleaner"
                className={
                  isMaterial
                    ? 'flex h-9 w-9 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-white/[0.08]'
                    : 'vesper-liquid-btn flex h-9 w-9 items-center justify-center rounded-full text-slate-400 dark:text-zinc-200'
                }
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <div className="py-3 space-y-3 overflow-y-auto flex-1 min-h-0">
              {duplicates.map((group) => {
                const { keep } = pickBestDuplicateKeeper(group);
                return (
                  <div
                    key={group.key}
                    className={
                      isMaterial
                        ? 'rounded-2xl border border-slate-200/80 dark:border-white/[0.08] bg-slate-50/70 dark:bg-black/25 p-3 space-y-1.5'
                        : 'vesper-glass-inset rounded-2xl p-3 space-y-1.5'
                    }
                  >
                    {group.tracks.map((dt) => {
                      const isKeeper = keep.id === dt.id;
                      return (
                        <div key={dt.id} className="flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium text-slate-900 dark:text-zinc-100">
                              {dt.title} — {dt.fileName}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                              {formatTrackSpec(dt)} · {dt.folderPath}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 rounded-lg px-2 py-0.5 font-mono text-[10px] font-semibold ${
                              isKeeper
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {isKeeper ? 'KEEP MASTER' : 'HIDE COPY'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>

            <div className="pt-3 border-t border-slate-200/80 dark:border-white/[0.08] flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDuplicateCleanerOpen(false)}
                className={
                  isMaterial
                    ? 'min-h-[40px] rounded-xl px-4 text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/[0.06]'
                    : 'vesper-liquid-btn min-h-[40px] rounded-full px-4 text-xs font-semibold text-slate-600 dark:text-zinc-200'
                }
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={redundantDuplicateIds.length === 0}
                onClick={() => {
                  onHideTracks(redundantDuplicateIds);
                  setStatusMessage(
                    `Hid ${redundantDuplicateIds.length} lower-resolution duplicate files. Restore anytime in Settings → Storage.`
                  );
                  setDuplicateCleanerOpen(false);
                }}
                style={
                  isMaterial
                    ? { backgroundColor: accentColor, color: accentInkColor }
                    : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                }
                className={
                  isMaterial
                    ? 'min-h-[40px] rounded-xl px-5 text-xs font-semibold shadow hover:opacity-90 disabled:opacity-50'
                    : 'vesper-liquid-btn-accent min-h-[40px] rounded-full px-5 text-xs font-semibold shadow disabled:opacity-50'
                }
              >
                Hide {redundantDuplicateIds.length} Lower-Quality Copies
              </button>
            </div>
          </div>
        </div>
      )}
      <StoryRecapModal
        open={storyRecapOpen}
        tracks={tracks}
        playHistoryEntries={playHistoryEntries}
        accentColor={accentColor}
        onClose={() => setStoryRecapOpen(false)}
        onOpenFullStats={() => {
          setStoryRecapOpen(false);
          setShowRewindView(true);
        }}
      />
    </section>
  );
});

interface TrackListTableProps {
  tracks: Track[];
  activeTrackId: string | null;
  isPlaying: boolean;
  accentColor: string;
  isMaterial?: boolean;
  onPlayTrack: (track: Track) => void;
  onAddToQueueNext: (track: Track) => void;
  onEditTags: (track: Track) => void;
  onImportLrc?: (trackId: string, lrcText: string) => void;
  onStatusNotice?: (msg: string) => void;
  onAddToPlaylist?: (track: Track) => void;
  onCutRingtone?: (track: Track) => void;
  onStartRadio?: (track: Track) => void;
  onHideTrack?: (track: Track) => void;
  emptyMessage: string;
}

function TrackListTable({
  tracks,
  activeTrackId,
  isPlaying,
  accentColor,
  isMaterial = false,
  onPlayTrack,
  onAddToQueueNext,
  onEditTags,
  onImportLrc,
  onStatusNotice,
  onAddToPlaylist,
  onCutRingtone,
  onStartRadio,
  onHideTrack,
  emptyMessage,
}: TrackListTableProps) {
  const [menuTrack, setMenuTrack] = useState<Track | null>(null);
  const trackLrcInputRef = useRef<HTMLInputElement | null>(null);
  const pendingLrcTrackRef = useRef<Track | null>(null);

  if (tracks.length === 0) {
    return (
      <div
        className={`${
          isMaterial ? 'vesper-glass rounded-2xl' : 'vesper-ios-group rounded-[26px]'
        } p-10 text-center text-sm text-slate-500 dark:text-zinc-400`}
      >
        {emptyMessage}
      </div>
    );
  }

  return (
    <>
      <div
        className={
          isMaterial
            ? 'vesper-glass overflow-hidden rounded-2xl divide-y divide-slate-200/70 dark:divide-white/[0.06]'
            : 'vesper-ios-group overflow-hidden rounded-[26px] divide-y divide-black/[0.06] dark:divide-white/[0.07]'
        }
      >
        {tracks.map((track) => {
          const isCurrent = track.id === activeTrackId;
          return (
            <div
              key={track.id}
              className={`vesper-fast-row group flex items-center justify-between gap-2.5 px-3 sm:px-4 py-2.5 transition-colors ${
                isCurrent
                  ? 'bg-slate-100/90 dark:bg-white/[0.07]'
                  : 'hover:bg-slate-50 dark:hover:bg-white/[0.04]'
              }`}
            >
              <button
                type="button"
                onClick={() => onPlayTrack(track)}
                aria-label={`Play ${track.title} by ${track.artist}`}
                className="flex min-w-0 flex-1 items-center gap-3 text-left"
              >
                <AlbumCover
                  artUrl={track.artUrl}
                  title={track.album}
                  dominantColor={track.dominantColor}
                  size="sm"
                  className="h-12 w-12 shrink-0 rounded-xl"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="truncate text-sm font-semibold text-slate-900 dark:text-zinc-100"
                      style={isCurrent ? { color: accentColor } : undefined}
                    >
                      {track.title}
                    </span>
                    {isCurrent && isPlaying && (
                      <span className="font-mono text-[11px] font-semibold shrink-0" style={{ color: accentColor }}>
                        · Playing
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-zinc-400">
                    {track.artist} · {track.album}
                  </div>
                </div>
              </button>

              <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                <div className="hidden md:block text-right font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                  {formatTrackSpec(track)}
                  {typeof track.drScore === 'number' && track.drScore > 0 ? ` · DR${track.drScore}` : ''}
                </div>
                <div className="font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400 text-right shrink-0">
                  {formatDuration(track.durationSec)}
                </div>
                <button
                  type="button"
                  onClick={() => setMenuTrack(track)}
                  aria-label={`More options for ${track.title}`}
                  title="Track Options"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-500 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.08] hover:text-slate-900 dark:hover:text-white transition-colors"
                >
                  <MoreVertical className="h-4.5 w-4.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Consolidated Single 3-Dot Track Action Sheet */}
      {menuTrack && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Options for ${menuTrack.title}`}
          onClick={() => setMenuTrack(null)}
          className="vesper-glass-backdrop fixed inset-0 z-[75] flex items-end sm:items-center justify-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="vesper-glass vesper-glass-modal w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-4 pb-6 sm:pb-4 vesper-safe-bottom border space-y-3"
          >
            <div className="mx-auto h-1 w-10 rounded-full bg-slate-300 dark:bg-white/20 sm:hidden" />

            <div className="flex items-center gap-3 pb-2 border-b border-slate-200/70 dark:border-white/[0.08]">
              <AlbumCover
                artUrl={menuTrack.artUrl}
                title={menuTrack.album}
                dominantColor={menuTrack.dominantColor}
                size="sm"
                className="h-12 w-12 shrink-0 rounded-xl"
              />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  {menuTrack.title}
                </div>
                <div className="truncate text-xs text-slate-500 dark:text-zinc-400">
                  {menuTrack.artist} · {menuTrack.album}
                </div>
                <div className="mt-0.5 truncate font-mono text-[11px] text-slate-400 dark:text-zinc-500">
                  {formatTrackSpec(menuTrack)} · {formatDuration(menuTrack.durationSec)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMenuTrack(null)}
                aria-label="Close track options"
                className={
                  isMaterial
                    ? 'flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-200/60 dark:hover:bg-white/[0.08]'
                    : 'vesper-liquid-btn flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 dark:text-zinc-200'
                }
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  const target = menuTrack;
                  setMenuTrack(null);
                  onAddToQueueNext(target);
                }}
                className="flex w-full min-h-[46px] items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
              >
                <ListPlus className="h-4.5 w-4.5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                <span>Play Next</span>
              </button>

              {onStartRadio && (
                <button
                  type="button"
                  onClick={() => {
                    const target = menuTrack;
                    setMenuTrack(null);
                    onStartRadio(target);
                  }}
                  className="flex w-full min-h-[46px] items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
                >
                  <Radio className="h-4.5 w-4.5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                  <span>Start Similar Song Radio</span>
                </button>
              )}

              {onAddToPlaylist && (
                <button
                  type="button"
                  onClick={() => {
                    const target = menuTrack;
                    setMenuTrack(null);
                    onAddToPlaylist(target);
                  }}
                  className="flex w-full min-h-[46px] items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
                >
                  <Plus className="h-4.5 w-4.5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                  <span>Add to Playlist</span>
                </button>
              )}

              {onCutRingtone && (
                <button
                  type="button"
                  onClick={() => {
                    const target = menuTrack;
                    setMenuTrack(null);
                    onCutRingtone(target);
                  }}
                  className="flex w-full min-h-[46px] items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
                >
                  <Scissors className="h-4.5 w-4.5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                  <span>Cut Ringtone / Clip</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  const target = menuTrack;
                  setMenuTrack(null);
                  onEditTags(target);
                }}
                className="flex w-full min-h-[46px] items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
              >
                <Pencil className="h-4.5 w-4.5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                <span>Edit Tags, Lyrics &amp; Art</span>
              </button>

              {onImportLrc && (
                <button
                  type="button"
                  onClick={() => {
                    pendingLrcTrackRef.current = menuTrack;
                    setMenuTrack(null);
                    trackLrcInputRef.current?.click();
                  }}
                  className="flex w-full min-h-[46px] items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
                >
                  <FileText className="h-4.5 w-4.5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                  <span>Import .LRC Lyrics File</span>
                </button>
              )}

              {onHideTrack && (
                <button
                  type="button"
                  onClick={() => {
                    const target = menuTrack;
                    setMenuTrack(null);
                    onHideTrack(target);
                  }}
                  className="flex w-full min-h-[46px] items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                >
                  <EyeOff className="h-4.5 w-4.5 shrink-0" aria-hidden="true" />
                  <span>Hide Track from Library</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {onImportLrc && (
        <input
          ref={trackLrcInputRef}
          type="file"
          accept=".lrc,.txt,text/plain,application/octet-stream,*/*"
          className="sr-only"
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            const target = pendingLrcTrackRef.current;
            e.currentTarget.value = '';
            pendingLrcTrackRef.current = null;
            if (!file || !target) return;
            void (async () => {
              const text = await readLyricsTextFromFile(file);
              if (!text) {
                onStatusNotice?.(`"${file.name}" was empty.`);
                return;
              }
              onImportLrc(target.id, text);
              onStatusNotice?.(`Imported "${file.name}" for "${target.title}".`);
            })();
          }}
        />
      )}
    </>
  );
}
