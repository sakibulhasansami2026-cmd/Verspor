import { useMemo, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  ArrowLeft,
  BarChart3,
  ChevronRight,
  Cloud,
  Code2,
  Disc3,
  Download,
  FileAudio,
  FileText,
  FolderCheck,
  FolderMinus,
  FolderPlus,
  HardDrive,
  LogIn,
  LogOut,
  Palette,
  RefreshCw,
  RotateCcw,
  Search,
  Sliders,
  Trash2,
  Upload,
  Usb,
  X,
} from 'lucide-react';
import { getPlatformScanMode } from '../core/androidBridge';
import {
  isNewerAppVersion,
  type AppRemoteConfig,
  type InstalledAppVersion,
} from '../core/appUpdates';
import type {
  DacDeviceProfile,
  DiagnosticLogEntry,
  DspSettings,
  LibrarySettings,
  ThemeSettings,
  Track,
} from '../core/types';
import { DeveloperCreditModal } from './DeveloperCreditModal';
import { ListeningStatsView } from './ListeningStatsView';
import { AppearanceSettingsPage } from './settings/AppearanceSettingsPage';
import { PlaybackSettingsPage } from './settings/PlaybackSettingsPage';
import {
  UpdatesSettingsPage,
  type ApkUpdateProgressState,
} from './settings/UpdatesSettingsPage';

export type SettingsSubPage = 'hub' | 'appearance' | 'playback' | 'storage' | 'stats' | 'updates' | 'backup';

interface SettingsViewProps {
  settings: LibrarySettings;
  dsp: DspSettings;
  activeDac: DacDeviceProfile;
  allRawTracks: Track[];
  activeTracks: Track[];
  localTrackCount: number;
  diagnosticLogs: DiagnosticLogEntry[];
  scanStatusNotice: string | null;
  accentColor: string;
  accentInkColor: string;
  activeSubPage?: SettingsSubPage;
  onChangeSubPage?: (page: SettingsSubPage) => void;
  onUpdateSettings: (patch: Partial<LibrarySettings>) => void;
  onUpdateDsp: (patch: Partial<DspSettings>) => void;
  onUpdateDac: (id: string, patch: Partial<DacDeviceProfile>) => void;
  onUpdateTheme: (patch: Partial<ThemeSettings>) => void;
  onGrantAndAutoScan: () => void;
  onPickAudioFiles: () => void;
  onRevokePermission: () => void;
  onClearLocalCache: () => void;
  onResetAllSettings: () => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  onExportDiagnostics: () => void;
  onOpenEqualizer: () => void;
  onOpenDac: () => void;
  onPlayTrack: (track: Track, queue?: Track[]) => void;
  installedVersion: InstalledAppVersion;
  remoteConfig: AppRemoteConfig;
  checkingUpdate: boolean;
  updateCheckError: string | null;
  lastUpdateCheckAt: string | null;
  apkDownloadProgress: ApkUpdateProgressState;
  onCheckUpdates: () => void;
  onInstallUpdate: () => void;
  cloudUser?: FirebaseUser | null;
  cloudSyncBusy?: boolean;
  cloudSyncStatus?: string | null;
  cloudLastSyncedAt?: string | null;
  onCloudSignIn?: () => void;
  onCloudSignOut?: () => void;
  onCloudSaveBackup?: () => void;
  onCloudRestoreBackup?: () => void;
}

export function SettingsView({
  settings,
  dsp,
  activeDac,
  allRawTracks,
  activeTracks,
  localTrackCount,
  diagnosticLogs,
  scanStatusNotice,
  accentColor,
  accentInkColor,
  activeSubPage,
  onChangeSubPage,
  onUpdateSettings,
  onUpdateDsp,
  onUpdateDac,
  onUpdateTheme,
  onGrantAndAutoScan,
  onPickAudioFiles,
  onRevokePermission,
  onClearLocalCache,
  onResetAllSettings,
  onExportBackup,
  onImportBackup,
  onExportDiagnostics,
  onOpenEqualizer,
  onOpenDac,
  onPlayTrack,
  installedVersion,
  remoteConfig,
  checkingUpdate,
  updateCheckError,
  lastUpdateCheckAt,
  apkDownloadProgress,
  onCheckUpdates,
  onInstallUpdate,
  cloudUser = null,
  cloudSyncBusy = false,
  cloudSyncStatus = null,
  cloudLastSyncedAt = null,
  onCloudSignIn,
  onCloudSignOut,
  onCloudSaveBackup,
  onCloudRestoreBackup,
}: SettingsViewProps) {
  const [internalSubPage, setInternalSubPage] = useState<SettingsSubPage>('hub');
  const subPage = activeSubPage ?? internalSubPage;
  const setSubPage = (next: SettingsSubPage) => {
    setInternalSubPage(next);
    onChangeSubPage?.(next);
  };

  const [settingsQuery, setSettingsQuery] = useState('');
  const [newFolderInput, setNewFolderInput] = useState('');
  const [folderTab, setFolderTab] = useState<'include' | 'exclude'>('include');
  const [confirmClearCache, setConfirmClearCache] = useState(false);
  const [confirmResetAll, setConfirmResetAll] = useState(false);
  const [devCreditOpen, setDevCreditOpen] = useState(false);

  const isMaterial = settings.theme.appStyle === 'material';
  const platformMode = getPlatformScanMode();

  const folderSummaries = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of allRawTracks) {
      counts.set(t.folderPath, (counts.get(t.folderPath) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .map(([path, count]) => ({ path, count }))
      .sort((a, b) => a.path.localeCompare(b.path));
  }, [allRawTracks]);

  const hasPendingUpdate = isNewerAppVersion(
    installedVersion.versionCode,
    installedVersion.versionName,
    remoteConfig.latestVersionCode,
    remoteConfig.latestVersionName
  );

  const hubRows = useMemo(
    () => [
      {
        id: 'appearance',
        group: 1,
        title: 'Appearance',
        subtitle: isMaterial
          ? 'Material You palettes, dynamic color & layout'
          : `Verspor Glass · Transparency ${settings.theme.glassClarityPct}% · Layout & Edit Home`,
        icon: Palette,
        onClick: () => setSubPage('appearance'),
      },
      {
        id: 'playback',
        group: 1,
        title: 'Playback',
        subtitle: 'Bit-perfect audio, queue lock, cover fade, loud volume guard, haptics & scrobbling',
        icon: Disc3,
        onClick: () => setSubPage('playback'),
      },
      ...(remoteConfig.enableEqualizer
        ? [
            {
              id: 'eq',
              group: 2,
              title: 'Equalizer, MSEB & Parametric EQ',
              subtitle: dsp.pureMode
                ? 'Bypassed (Pure Bit-Perfect Mode)'
                : '10-band GEQ, 12-band PEQ & MSEB active',
              icon: Sliders,
              onClick: onOpenEqualizer,
            },
          ]
        : []),
      ...(remoteConfig.enableUsbDacMode
        ? [
            {
              id: 'dac',
              group: 2,
              title: 'USB DAC & Hardware Volume',
              subtitle: `${activeDac.name} · Step ${activeDac.volumeStep}/100 (${activeDac.currentDb} dB)`,
              icon: Usb,
              onClick: onOpenDac,
            },
          ]
        : []),
      {
        id: 'storage',
        group: 3,
        title: 'Local Library & Folders',
        subtitle: `${localTrackCount} offline tracks · ${settings.excludedFolders.length} hidden folders`,
        icon: HardDrive,
        onClick: () => setSubPage('storage'),
      },
      {
        id: 'stats',
        group: 3,
        title: 'Listening Statistics',
        subtitle: 'Your 2026 in Music · Lossless play ratio & top masters',
        icon: BarChart3,
        onClick: () => setSubPage('stats'),
      },
      {
        id: 'updates',
        group: 3,
        title: 'App Updates',
        subtitle: hasPendingUpdate
          ? `Update v${remoteConfig.latestVersionName} available · Tap to install`
          : `Installed v${installedVersion.versionName} (Build ${installedVersion.versionCode}) · Up to date`,
        icon: Download,
        onClick: () => setSubPage('updates'),
      },
      {
        id: 'backup',
        group: 3,
        title: 'Cloud Sync, Backup & Reset',
        subtitle: 'Cloud Playlist/EQ/Theme sync, JSON export & audio diagnostics',
        icon: FileText,
        onClick: () => setSubPage('backup'),
      },
      {
        id: 'developer-credit',
        group: 3,
        title: 'Developer Credit',
        subtitle: `${remoteConfig.devName} · ${remoteConfig.devStudio} · Website & Socials`,
        icon: Code2,
        onClick: () => setDevCreditOpen(true),
      },
    ],
    [
      isMaterial,
      settings.theme.glassClarityPct,
      settings.excludedFolders.length,
      remoteConfig.enableEqualizer,
      remoteConfig.enableUsbDacMode,
      remoteConfig.latestVersionName,
      remoteConfig.devName,
      remoteConfig.devStudio,
      hasPendingUpdate,
      installedVersion.versionName,
      installedVersion.versionCode,
      dsp.pureMode,
      activeDac.name,
      activeDac.volumeStep,
      activeDac.currentDb,
      localTrackCount,
      onOpenEqualizer,
      onOpenDac,
    ]
  );

  const normalizedQuery = settingsQuery.trim().toLowerCase();
  const visibleRows = useMemo(
    () =>
      normalizedQuery
        ? hubRows.filter(
            (r) =>
              r.title.toLowerCase().includes(normalizedQuery) ||
              r.subtitle.toLowerCase().includes(normalizedQuery)
          )
        : hubRows,
    [hubRows, normalizedQuery]
  );

  const toggleExcludedFolder = (folderPath: string) => {
    const exists = settings.excludedFolders.includes(folderPath);
    const next = exists
      ? settings.excludedFolders.filter((f) => f !== folderPath)
      : [...settings.excludedFolders, folderPath];
    onUpdateSettings({ excludedFolders: next });
  };

  const toggleIncludedFolder = (folderPath: string) => {
    const exists = settings.includedFolders.includes(folderPath);
    const next = exists
      ? settings.includedFolders.filter((f) => f !== folderPath)
      : [...settings.includedFolders, folderPath];
    onUpdateSettings({ includedFolders: next });
  };

  const handleAddExcluded = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newFolderInput.trim();
    if (!cleaned || settings.excludedFolders.includes(cleaned)) return;
    onUpdateSettings({ excludedFolders: [...settings.excludedFolders, cleaned] });
    setNewFolderInput('');
  };

  if (subPage === 'appearance') {
    return (
      <AppearanceSettingsPage
        settings={settings}
        accentColor={accentColor}
        onUpdateSettings={onUpdateSettings}
        onUpdateTheme={onUpdateTheme}
        onBack={() => setSubPage('hub')}
      />
    );
  }

  if (subPage === 'updates') {
    return (
      <UpdatesSettingsPage
        installedVersion={installedVersion}
        remoteConfig={remoteConfig}
        checkingUpdate={checkingUpdate}
        checkError={updateCheckError}
        lastCheckedAt={lastUpdateCheckAt}
        downloadProgress={apkDownloadProgress}
        accentColor={accentColor}
        accentInkColor={accentInkColor}
        onCheckUpdates={onCheckUpdates}
        onInstallUpdate={onInstallUpdate}
        onBack={() => setSubPage('hub')}
      />
    );
  }

  if (subPage === 'playback') {
    return (
      <PlaybackSettingsPage
        settings={settings}
        dsp={dsp}
        activeDac={activeDac}
        accentColor={accentColor}
        onUpdateSettings={onUpdateSettings}
        onUpdateDsp={onUpdateDsp}
        onUpdateDac={onUpdateDac}
        onOpenEqualizer={onOpenEqualizer}
        onOpenDac={onOpenDac}
        onOpenStats={() => setSubPage('stats')}
        onBack={() => setSubPage('hub')}
      />
    );
  }

  if (subPage === 'stats') {
    return (
      <ListeningStatsView
        tracks={activeTracks}
        accentColor={accentColor}
        accentInkColor={accentInkColor}
        onPlayTrack={onPlayTrack}
        onBack={() => setSubPage('hub')}
      />
    );
  }

  if (subPage === 'storage') {
    return (
      <section className="mx-auto max-w-3xl space-y-6 min-w-0">
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setSubPage('hub')}
            className="inline-flex min-h-[40px] items-center gap-1 rounded-full pr-3 text-sm font-medium hover:opacity-80"
            style={{ color: accentColor }}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Settings</span>
          </button>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
            Storage & Folders
          </h1>
        </div>

        <div className="vesper-glass min-w-0 overflow-hidden rounded-3xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Indexed Device Audio: <span className="font-mono">{localTrackCount} offline tracks</span>
              </div>
              {settings.savedFolderLabel && (
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  Source: {settings.savedFolderLabel}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onPickAudioFiles}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-slate-200 dark:border-white/[0.12] bg-white/70 dark:bg-white/[0.06] px-3.5 text-xs font-semibold text-slate-800 dark:text-zinc-100"
              >
                <FileAudio className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Add Audio Files</span>
              </button>
              <button
                type="button"
                onClick={onGrantAndAutoScan}
                style={{ backgroundColor: accentColor, color: accentInkColor }}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold hover:opacity-90 shrink-0"
              >
                <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{platformMode === 'native-android-apk' ? 'Scan All Storage' : 'Scan Folder'}</span>
              </button>
            </div>
          </div>

          {scanStatusNotice && (
            <div className="rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-slate-50/80 dark:bg-black/30 px-3.5 py-2.5 text-xs text-slate-700 dark:text-zinc-300">
              {scanStatusNotice}
            </div>
          )}

          {localTrackCount > 0 && (
            <div className="flex items-center justify-end">
              {!confirmClearCache ? (
                <button
                  type="button"
                  onClick={() => setConfirmClearCache(true)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-red-500 hover:underline"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Clear Offline Cache</span>
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmClearCache(false);
                      onClearLocalCache();
                    }}
                    className="rounded-full bg-red-600 px-3 py-1 text-xs font-semibold text-white"
                  >
                    Confirm Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearCache(false)}
                    className="text-xs text-slate-500 hover:underline"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="divide-y divide-slate-200/70 dark:divide-white/[0.06]">
            <div className="flex items-center justify-between py-3.5 gap-3">
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                  Read Audio Storage Permission
                </div>
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  {settings.storagePermissionGranted
                    ? 'Active — revoke handle or scan additional folders above.'
                    : 'Not granted — tap Allow & Scan to choose your music folder.'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => (settings.storagePermissionGranted ? onRevokePermission() : onGrantAndAutoScan())}
                style={
                  settings.storagePermissionGranted
                    ? { backgroundColor: accentColor, color: accentInkColor }
                    : undefined
                }
                className="min-h-[38px] min-w-[82px] shrink-0 rounded-full px-3.5 text-xs font-semibold bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-zinc-300"
              >
                {settings.storagePermissionGranted ? 'Granted' : 'Allow'}
              </button>
            </div>

            <div className="flex items-center justify-between py-3.5 gap-3">
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                  Auto-Fetch Missing Lyrics Online
                </div>
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  Lookup synced/plain lyrics when embedded tags & .lrc files are absent
                </div>
              </div>
              <button
                type="button"
                onClick={() => onUpdateSettings({ autoFetchOnlineLyrics: !settings.autoFetchOnlineLyrics })}
                style={
                  settings.autoFetchOnlineLyrics
                    ? { backgroundColor: accentColor, color: accentInkColor }
                    : undefined
                }
                className="min-h-[38px] min-w-[82px] shrink-0 rounded-full px-3.5 text-xs font-semibold bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-zinc-300"
              >
                {settings.autoFetchOnlineLyrics ? 'Active' : 'Off'}
              </button>
            </div>
          </div>

          {/* Whitelist vs Hidden Folders */}
          <div className="space-y-3 border-t border-slate-200 dark:border-white/[0.06] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-zinc-100">
                {folderTab === 'include' ? (
                  <FolderCheck className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                ) : (
                  <FolderMinus className="h-4 w-4 text-slate-400" aria-hidden="true" />
                )}
                <span>Folder Selection & Hiding</span>
              </div>

              <div className="flex items-center gap-1 rounded-full bg-slate-100 dark:bg-black/35 p-1">
                <button
                  type="button"
                  onClick={() => setFolderTab('include')}
                  style={folderTab === 'include' ? { backgroundColor: accentColor, color: accentInkColor } : undefined}
                  className="min-h-[32px] rounded-full px-3 text-xs font-semibold text-slate-600 dark:text-zinc-300"
                >
                  Whitelist ({settings.includedFolders.length || 'All'})
                </button>
                <button
                  type="button"
                  onClick={() => setFolderTab('exclude')}
                  style={folderTab === 'exclude' ? { backgroundColor: accentColor, color: accentInkColor } : undefined}
                  className="min-h-[32px] rounded-full px-3 text-xs font-semibold text-slate-600 dark:text-zinc-300"
                >
                  Hidden ({settings.excludedFolders.length})
                </button>
              </div>
            </div>

            {folderTab === 'include' ? (
              <div className="max-h-60 overflow-y-auto divide-y divide-slate-200/70 dark:divide-white/[0.05] rounded-2xl border border-slate-200 dark:border-white/[0.06] bg-slate-50 dark:bg-black/30 px-3">
                {folderSummaries.map(({ path, count }) => {
                  const selected = settings.includedFolders.includes(path);
                  return (
                    <label
                      key={path}
                      className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 py-2 text-xs"
                    >
                      <span className="min-w-0 flex-1 truncate font-mono text-slate-800 dark:text-zinc-200">
                        {path}
                      </span>
                      <span className="flex items-center gap-2 shrink-0">
                        <span className="font-mono text-[11px] text-slate-400">({count})</span>
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => toggleIncludedFolder(path)}
                          className="h-4 w-4"
                          style={{ accentColor }}
                        />
                      </span>
                    </label>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="max-h-60 overflow-y-auto divide-y divide-slate-200/70 dark:divide-white/[0.05] rounded-2xl border border-slate-200 dark:border-white/[0.06] bg-slate-50 dark:bg-black/30 px-3">
                  {folderSummaries.map(({ path, count }) => {
                    const excluded = settings.excludedFolders.includes(path);
                    return (
                      <label
                        key={path}
                        className="flex min-h-[44px] cursor-pointer items-center justify-between gap-2 py-2 text-xs"
                      >
                        <span
                          className={`min-w-0 flex-1 truncate font-mono ${
                            excluded ? 'text-slate-400 line-through' : 'text-slate-800 dark:text-zinc-200'
                          }`}
                        >
                          {path}
                        </span>
                        <span className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-[11px] text-slate-400">
                            {excluded ? 'Hidden' : `${count}`}
                          </span>
                          <input
                            type="checkbox"
                            checked={excluded}
                            onChange={() => toggleExcludedFolder(path)}
                            className="h-4 w-4"
                            style={{ accentColor }}
                          />
                        </span>
                      </label>
                    );
                  })}
                </div>

                <form onSubmit={handleAddExcluded} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newFolderInput}
                    onChange={(e) => setNewFolderInput(e.target.value)}
                    placeholder="/Internal Storage/Notifications"
                    className="h-10 min-w-0 flex-1 rounded-full border border-slate-200 dark:border-white/[0.1] bg-slate-50 dark:bg-black/35 px-4 font-mono text-xs text-slate-900 dark:text-zinc-100"
                  />
                  <button
                    type="submit"
                    className="min-h-[40px] rounded-full border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.08] px-4 text-xs font-medium text-slate-900 dark:text-zinc-100"
                  >
                    Hide Folder
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      </section>
    );
  }

  if (subPage === 'backup') {
    return (
      <section className="mx-auto max-w-3xl space-y-6 min-w-0">
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setSubPage('hub')}
            className="inline-flex min-h-[40px] items-center gap-1 rounded-full pr-3 text-sm font-medium hover:opacity-80"
            style={{ color: accentColor }}
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Settings</span>
          </button>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
            Cloud Sync, Backup &amp; Diagnostics
          </h1>
        </div>

        {/* Cloud Backup (Playlist, EQ & Theme Sync) */}
        <div className="vesper-glass rounded-3xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl"
                style={{ backgroundColor: `${accentColor}22`, color: accentColor }}
              >
                <Cloud className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-zinc-100">
                  Cloud Backup (Playlist, EQ &amp; Theme Sync)
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  {cloudUser
                    ? `Signed in as ${cloudUser.email || cloudUser.displayName || 'Google Account'}`
                    : 'Sign in with Google to back up & restore playlists, custom EQ presets, DSP & theme across devices.'}
                </p>
                {cloudLastSyncedAt && (
                  <p className="mt-0.5 font-mono text-[11px] text-slate-400 dark:text-zinc-500">
                    Last synced: {cloudLastSyncedAt}
                  </p>
                )}
              </div>
            </div>

            {cloudUser ? (
              onCloudSignOut && (
                <button
                  type="button"
                  disabled={cloudSyncBusy}
                  onClick={onCloudSignOut}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-slate-200 dark:border-white/[0.12] px-3.5 text-xs font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.08]"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sign Out</span>
                </button>
              )
            ) : (
              onCloudSignIn && (
                <button
                  type="button"
                  disabled={cloudSyncBusy}
                  onClick={onCloudSignIn}
                  style={{ backgroundColor: accentColor, color: accentInkColor }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{cloudSyncBusy ? 'Connecting...' : 'Sign In with Google'}</span>
                </button>
              )
            )}
          </div>

          {cloudUser && (
            <div className="flex flex-wrap gap-2 border-t border-slate-200/70 dark:border-white/[0.06] pt-3">
              {onCloudSaveBackup && (
                <button
                  type="button"
                  disabled={cloudSyncBusy}
                  onClick={onCloudSaveBackup}
                  style={{ backgroundColor: accentColor, color: accentInkColor }}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold hover:opacity-90 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${cloudSyncBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
                  <span>Back Up Now</span>
                </button>
              )}
              {onCloudRestoreBackup && (
                <button
                  type="button"
                  disabled={cloudSyncBusy}
                  onClick={onCloudRestoreBackup}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-slate-200 dark:border-white/[0.12] bg-slate-100 dark:bg-white/[0.06] px-4 text-xs font-semibold text-slate-800 dark:text-zinc-100 hover:opacity-90 disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Restore From Cloud</span>
                </button>
              )}
            </div>
          )}

          {cloudSyncStatus && (
            <div className="rounded-2xl border border-slate-200/70 dark:border-white/[0.08] bg-slate-50/75 dark:bg-black/30 px-3.5 py-2.5 text-xs text-slate-700 dark:text-zinc-200">
              {cloudSyncStatus}
            </div>
          )}
        </div>

        <div className="vesper-glass rounded-3xl p-5 space-y-4">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onExportBackup}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.06] px-4 text-xs font-medium text-slate-800 dark:text-zinc-100"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export Settings Backup</span>
            </button>

            <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.06] px-4 text-xs font-medium text-slate-800 dark:text-zinc-100">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Restore Backup</span>
              <input
                type="file"
                accept=".json"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) onImportBackup(f);
                }}
              />
            </label>

            <button
              type="button"
              onClick={onExportDiagnostics}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.06] px-4 text-xs font-medium text-slate-800 dark:text-zinc-100"
            >
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Export Log</span>
            </button>

            {!confirmResetAll ? (
              <button
                type="button"
                onClick={() => setConfirmResetAll(true)}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-full border border-red-500/25 bg-red-500/10 px-4 text-xs font-medium text-red-500"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset Defaults</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onResetAllSettings();
                    setConfirmResetAll(false);
                  }}
                  className="min-h-[40px] rounded-full bg-red-600 px-4 text-xs font-semibold text-white"
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmResetAll(false)}
                  className="min-h-[40px] px-2 text-xs text-slate-500"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>

          <div className="max-h-72 overflow-y-auto rounded-2xl border border-slate-200 dark:border-white/[0.06] bg-slate-50 dark:bg-black/35 p-3 space-y-1.5 font-mono text-[11px] text-slate-600 dark:text-zinc-400">
            {diagnosticLogs.slice(-15).reverse().map((log, i) => (
              <div key={`${log.timestamp}-${i}`} className="leading-snug break-all">
                <span style={{ color: accentColor }}>[{log.category}]</span> {log.message}
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  // MAIN SETTINGS HUB
  return (
    <section className="mx-auto max-w-3xl space-y-5 min-w-0">
      <div className="space-y-1">
        <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
          Settings
        </h1>
        {!isMaterial && (
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            Personalize Verspor glass appearance, lossless playback, USB DAC hardware, and local storage.
          </p>
        )}
      </div>

      {/* Search settings bar in Material mode */}
      {isMaterial && (
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-zinc-400"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Search settings"
            value={settingsQuery}
            onChange={(e) => setSettingsQuery(e.target.value)}
            placeholder="Search settings"
            className="h-12 w-full rounded-full pl-11 pr-11 text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-500 dark:placeholder:text-zinc-400 border border-[var(--mat-border)] focus:outline-2"
            style={{ backgroundColor: 'var(--mat-card)' }}
          />
          {settingsQuery && (
            <button
              type="button"
              aria-label="Clear settings search"
              onClick={() => setSettingsQuery('')}
              className="absolute right-3 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {visibleRows.length === 0 ? (
        <div className="vesper-glass rounded-3xl p-8 text-center text-sm text-slate-500 dark:text-zinc-400">
          No settings match "{settingsQuery}".
        </div>
      ) : (
        [1, 2, 3].map((groupNum) => {
          const groupRows = visibleRows.filter((r) => r.group === groupNum);
          if (groupRows.length === 0) return null;
          return (
            <div
              key={groupNum}
              className={`vesper-glass overflow-hidden rounded-3xl divide-y ${
                isMaterial ? 'divide-[var(--mat-border)]' : 'divide-slate-200/70 dark:divide-white/[0.06]'
              }`}
            >
              {groupRows.map((row) => {
                const Icon = row.icon;
                return (
                  <button
                    key={row.id}
                    type="button"
                    data-testid={`settings-row-${row.id}`}
                    onClick={row.onClick}
                    className="flex w-full min-h-[68px] items-center justify-between gap-3 px-5 py-4 text-left hover:bg-slate-50 dark:hover:bg-white/[0.04]"
                  >
                    <div className="flex items-center gap-4 min-w-0">
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center ${
                          isMaterial ? 'rounded-full border border-[var(--mat-border)]' : 'rounded-2xl'
                        }`}
                        style={
                          isMaterial
                            ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                            : { backgroundColor: `${accentColor}22`, color: accentColor }
                        }
                      >
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-base font-medium text-slate-900 dark:text-zinc-100">
                          {row.title}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                          {row.subtitle}
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          );
        })
      )}

      <DeveloperCreditModal
        open={devCreditOpen}
        remoteConfig={remoteConfig}
        appStyle={settings.theme.appStyle}
        accentColor={accentColor}
        onClose={() => setDevCreditOpen(false)}
      />
    </section>
  );
}
