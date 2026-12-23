import { memo, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  ChevronRight,
  Code2,
  Disc3,
  Download,
  FileAudio,
  FileText,
  FolderCheck,
  FolderMinus,
  FolderPlus,
  HardDrive,
  Info,
  Palette,
  RotateCcw,
  Search,
  Sliders,
  Smartphone,
  Terminal,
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
  RepeatMode,
  ThemeSettings,
  Track,
} from '../core/types';
import { getAppStyleDescriptor } from '../core/themeStyles';
import { DeveloperCreditModal } from './DeveloperCreditModal';
import { ListeningStatsView } from './ListeningStatsView';
import { AppearanceSettingsPage } from './settings/AppearanceSettingsPage';
import { DeveloperOptionsPage } from './settings/DeveloperOptionsPage';
import {
  IosGroup,
  IosPageHeader,
  IosSectionTitle,
  IosSwitch,
} from './settings/IosSettingsPrimitives';
import { PlaybackSettingsPage } from './settings/PlaybackSettingsPage';
import {
  UpdatesSettingsPage,
  type ApkUpdateProgressState,
} from './settings/UpdatesSettingsPage';

export type SettingsSubPage =
  | 'hub'
  | 'appearance'
  | 'playback'
  | 'storage'
  | 'stats'
  | 'updates'
  | 'backup'
  | 'developer';

type SettingsGroupId = 'personalize' | 'audio' | 'library' | 'system';

const HUB_GROUPS: { id: SettingsGroupId; label: string }[] = [
  { id: 'personalize', label: 'Personalize & Audio' },
  { id: 'audio', label: 'Sound Tuning' },
  { id: 'library', label: 'Library & Insights' },
  { id: 'system', label: 'System & About' },
];

interface SettingsViewProps {
  settings: LibrarySettings;
  dsp: DspSettings;
  activeDac: DacDeviceProfile;
  repeatMode: RepeatMode;
  onSelectRepeatMode: (mode: RepeatMode) => void;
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
  diagnosticsStatusMessage?: string | null;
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
  backupStatusMessage?: string | null;
  hiddenTrackCount?: number;
  usbDacConnected?: boolean;
  currentTrack: Track | null;
  isPlaying: boolean;
  onOpenAbxTest: () => void;
  onOpenEarBalanceTest: () => void;
  onOpenDrScanner: (tracks: Track[], scopeTitle: string) => void;
  onUnhideAllTracks?: () => void;
}

export const SettingsView = memo(function SettingsView({
  settings,
  dsp,
  activeDac,
  repeatMode,
  onSelectRepeatMode,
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
  diagnosticsStatusMessage,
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
  backupStatusMessage = null,
  hiddenTrackCount = 0,
  usbDacConnected = false,
  currentTrack,
  isPlaying,
  onOpenAbxTest,
  onOpenEarBalanceTest,
  onOpenDrScanner,
  onUnhideAllTracks,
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
        group: 'personalize' as SettingsGroupId,
        title: 'Appearance',
        subtitle: isMaterial
          ? 'Material You palettes, light/dark, wallpaper & minimal mode'
          : `${getAppStyleDescriptor(settings.theme.appStyle).label} · Glass blur, Live Mesh & minimal UI`,
        keywords:
          'theme light dark amoled blur glass frosted transparent clear minimal ui flat accent color live mesh wallpaper pulse font language layout home visualizer',
        icon: Palette,
        onClick: () => setSubPage('appearance'),
      },
      {
        id: 'playback',
        group: 'personalize' as SettingsGroupId,
        title: 'Playback & Audio',
        subtitle: 'Bit-perfect mode, Phone EQ switch, mix, lyrics, gestures & scrobbling',
        keywords:
          'playback gapless automix crossfade replaygain bit-perfect spatial phone eq dolby soundalive lyrics lockscreen shake audio focus duck pause scrobble lastfm listenbrainz ambient soundscape',
        icon: Disc3,
        onClick: () => setSubPage('playback'),
      },
      ...(remoteConfig.enableEqualizer
        ? [
            {
              id: 'eq',
              group: 'audio' as SettingsGroupId,
              title: 'Equalizer, MSEB & Parametric EQ',
              subtitle: dsp.pureMode
                ? 'Bypassed while Pure Bit-Perfect Mode is active'
                : '10-band GEQ, 12-band parametric filters & MSEB tuner',
              keywords: 'equalizer eq mseb geq peq preamp bass boost parametric',
              icon: Sliders,
              onClick: onOpenEqualizer,
            },
          ]
        : []),
      ...(remoteConfig.enableUsbDacMode && usbDacConnected
        ? [
            {
              id: 'dac',
              group: 'audio' as SettingsGroupId,
              title: 'USB DAC & Hardware Volume',
              subtitle: `${activeDac.name} · Step ${activeDac.volumeStep}/100 (${activeDac.currentDb} dB)`,
              keywords: 'usb dac hardware otg uac volume exclusive bit-perfect',
              icon: Usb,
              onClick: onOpenDac,
            },
          ]
        : []),
      {
        id: 'storage',
        group: 'library' as SettingsGroupId,
        title: 'Local Library & Folders',
        subtitle: `${localTrackCount} offline tracks · ${settings.excludedFolders.length} hidden folders${
          hiddenTrackCount > 0 ? ` · ${hiddenTrackCount} hidden` : ''
        }`,
        keywords: 'storage folder scan permission mediastore whitelist hidden tracks online lyrics cache',
        icon: HardDrive,
        onClick: () => setSubPage('storage'),
      },
      {
        id: 'stats',
        group: 'library' as SettingsGroupId,
        title: 'Listening Statistics',
        subtitle: 'Lossless play ratio, top artists & listening summary',
        keywords: 'stats statistics analytics history top songs rewind',
        icon: BarChart3,
        onClick: () => setSubPage('stats'),
      },
      {
        id: 'backup',
        group: 'system' as SettingsGroupId,
        title: 'Phone Backup, Restore & Logs',
        subtitle: 'Offline JSON backup for EQ, presets, playlists & diagnostic logs',
        keywords: 'backup restore export import json reset defaults logs diagnostic',
        icon: Smartphone,
        onClick: () => setSubPage('backup'),
      },
      {
        id: 'updates',
        group: 'system' as SettingsGroupId,
        title: 'App Updates',
        subtitle: hasPendingUpdate
          ? `Update v${remoteConfig.latestVersionName} available · Tap to install`
          : `v${installedVersion.versionName} (Build ${installedVersion.versionCode}) · Up to date`,
        keywords: 'update apk version release notes download check',
        icon: Download,
        onClick: () => setSubPage('updates'),
      },
      {
        id: 'developer',
        group: 'system' as SettingsGroupId,
        title: 'Developer Options',
        subtitle: `MSEB tuner, ${dsp.resamplerQuality} resampler, USB DAC buffers & ABX lab`,
        keywords:
          'developer options mseb tuning resampler lanczos sox warmth preamp crossfeed limiter dsd filter usb buffer abx dr scanner logs latency offset audio focus',
        icon: Terminal,
        onClick: () => setSubPage('developer'),
      },
      {
        id: 'about',
        group: 'system' as SettingsGroupId,
        title: 'About',
        subtitle: `Verspor Hi-Fi · App Guide, Info & Developer`,
        keywords: 'about developer credit app guide info manual version license tips',
        icon: Info,
        onClick: () => setDevCreditOpen(true),
      },
    ],
    [
      isMaterial,
      settings.theme.appStyle,
      settings.excludedFolders.length,
      remoteConfig.enableEqualizer,
      remoteConfig.enableUsbDacMode,
      usbDacConnected,
      remoteConfig.latestVersionName,
      remoteConfig.devName,
      remoteConfig.devStudio,
      hasPendingUpdate,
      installedVersion.versionName,
      installedVersion.versionCode,
      dsp.pureMode,
      dsp.resamplerQuality,
      activeDac.name,
      activeDac.volumeStep,
      activeDac.currentDb,
      localTrackCount,
      hiddenTrackCount,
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
              r.subtitle.toLowerCase().includes(normalizedQuery) ||
              r.keywords.includes(normalizedQuery)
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

  if (subPage === 'developer') {
    return (
      <DeveloperOptionsPage
        dsp={dsp}
        activeDac={activeDac}
        librarySettings={settings}
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        tracks={activeTracks}
        usbDacConnected={usbDacConnected}
        diagnosticLogs={diagnosticLogs}
        accentColor={accentColor}
        accentInkColor={accentInkColor}
        onUpdateDsp={onUpdateDsp}
        onUpdateDac={onUpdateDac}
        onUpdateLibrarySettings={onUpdateSettings}
        onUpdateTheme={onUpdateTheme}
        onOpenEqualizer={onOpenEqualizer}
        onOpenDac={onOpenDac}
        onOpenAbxTest={onOpenAbxTest}
        onOpenEarBalanceTest={onOpenEarBalanceTest}
        onOpenDrScanner={onOpenDrScanner}
        onExportDiagnostics={onExportDiagnostics}
        diagnosticsStatusMessage={diagnosticsStatusMessage}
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
        usbDacConnected={usbDacConnected}
        repeatMode={repeatMode}
        onSelectRepeatMode={onSelectRepeatMode}
        accentColor={accentColor}
        onUpdateSettings={onUpdateSettings}
        onUpdateDsp={onUpdateDsp}
        onUpdateDac={onUpdateDac}
        onOpenEqualizer={onOpenEqualizer}
        onOpenDac={onOpenDac}
        onOpenEarBalanceTest={onOpenEarBalanceTest}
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
        {isMaterial ? (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setSubPage('hub')}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-full pr-3 text-sm font-medium hover:opacity-80"
              style={{ color: accentColor }}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Settings</span>
            </button>
            <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
              Local Library &amp; Folders
            </h1>
          </div>
        ) : (
          <IosPageHeader title="Local Library & Folders" onBack={() => setSubPage('hub')} />
        )}

        <div className={isMaterial ? 'space-y-2.5' : 'space-y-1.5'}>
          {isMaterial ? (
            <div className="px-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
              Music Scan &amp; Permissions
            </div>
          ) : (
            <IosSectionTitle>Music Scan &amp; Permissions</IosSectionTitle>
          )}
          <div
            className={`vesper-glass min-w-0 overflow-hidden p-5 space-y-5 ${
              isMaterial ? 'rounded-3xl' : 'rounded-[26px]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  Indexed Device Audio:{' '}
                  <span className="font-mono tabular-nums">{localTrackCount} tracks</span>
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
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold text-slate-800 dark:text-zinc-100 ${
                    isMaterial
                      ? 'vesper-glass-subtle vesper-press hover:brightness-105'
                      : 'vesper-liquid-btn'
                  }`}
                >
                  <FileAudio className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add Files</span>
                </button>
                <button
                  type="button"
                  onClick={onGrantAndAutoScan}
                  style={
                    isMaterial
                      ? { backgroundColor: accentColor, color: accentInkColor }
                      : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                  }
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold shrink-0 ${
                    isMaterial ? 'hover:opacity-90' : 'vesper-liquid-btn-accent'
                  }`}
                >
                  <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{platformMode === 'native-android-apk' ? 'Scan All Storage' : 'Scan Folder'}</span>
                </button>
              </div>
            </div>

            {scanStatusNotice && (
              <div
                className={`rounded-2xl px-3.5 py-2.5 text-xs text-slate-700 dark:text-zinc-300 ${
                  isMaterial ? 'vesper-glass-subtle' : 'vesper-glass-inset'
                }`}
              >
                {scanStatusNotice}
              </div>
            )}

            <div className="divide-y divide-slate-200/70 dark:divide-white/[0.07]">
              <div className="flex items-center justify-between py-3.5 gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    Read Audio Storage Permission
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    {settings.storagePermissionGranted
                      ? 'Active — revoke permission or scan additional folders above.'
                      : 'Not granted — tap Allow to choose your music folder.'}
                  </div>
                </div>
                {isMaterial ? (
                  <button
                    type="button"
                    onClick={() => (settings.storagePermissionGranted ? onRevokePermission() : onGrantAndAutoScan())}
                    style={
                      settings.storagePermissionGranted
                        ? { backgroundColor: accentColor, color: accentInkColor }
                        : undefined
                    }
                    className="min-h-[40px] min-w-[84px] shrink-0 rounded-full px-4 text-xs font-semibold bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-zinc-300"
                  >
                    {settings.storagePermissionGranted ? 'Granted' : 'Allow'}
                  </button>
                ) : (
                  <IosSwitch
                    checked={settings.storagePermissionGranted}
                    label="Read Audio Storage Permission"
                    onToggle={() =>
                      settings.storagePermissionGranted ? onRevokePermission() : onGrantAndAutoScan()
                    }
                  />
                )}
              </div>

              <div className="flex items-center justify-between py-3.5 gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    Auto-Fetch Missing Lyrics Online
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Lookup synced or plain lyrics when embedded tags and .lrc files are absent
                  </div>
                </div>
                {isMaterial ? (
                  <button
                    type="button"
                    onClick={() => onUpdateSettings({ autoFetchOnlineLyrics: !settings.autoFetchOnlineLyrics })}
                    style={
                      settings.autoFetchOnlineLyrics
                        ? { backgroundColor: accentColor, color: accentInkColor }
                        : undefined
                    }
                    className="min-h-[40px] min-w-[84px] shrink-0 rounded-full px-4 text-xs font-semibold bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-zinc-300"
                  >
                    {settings.autoFetchOnlineLyrics ? 'Active' : 'Off'}
                  </button>
                ) : (
                  <IosSwitch
                    checked={Boolean(settings.autoFetchOnlineLyrics)}
                    label="Auto-Fetch Missing Lyrics Online"
                    onToggle={() =>
                      onUpdateSettings({ autoFetchOnlineLyrics: !settings.autoFetchOnlineLyrics })
                    }
                  />
                )}
              </div>

              {onUnhideAllTracks && (
                <div className="flex items-center justify-between py-3.5 gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                      Hidden &amp; Cleaned Tracks ({hiddenTrackCount})
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400">
                      {hiddenTrackCount > 0
                        ? 'Restore tracks hidden manually or via Duplicate Cleaner back to your library'
                        : 'No individual songs are currently hidden from your library'}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={hiddenTrackCount === 0}
                    onClick={onUnhideAllTracks}
                    style={
                      hiddenTrackCount > 0
                        ? isMaterial
                          ? { backgroundColor: accentColor, color: accentInkColor }
                          : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                        : undefined
                    }
                    className={`min-h-[40px] min-w-[92px] shrink-0 rounded-full px-4 text-xs font-semibold disabled:opacity-45 ${
                      isMaterial
                        ? 'bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-zinc-300'
                        : hiddenTrackCount > 0
                        ? 'vesper-liquid-btn-accent'
                        : 'vesper-liquid-btn text-slate-700 dark:text-zinc-300'
                    }`}
                  >
                    Restore All
                  </button>
                </div>
              )}

              {localTrackCount > 0 && (
                <div className="flex items-center justify-between py-3.5 gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                      Offline Cached Index
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400">
                      Clear indexed offline tracks and artwork cache from this app
                    </div>
                  </div>
                  {!confirmClearCache ? (
                    <button
                      type="button"
                      onClick={() => setConfirmClearCache(true)}
                      className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold text-red-400 shrink-0 ${
                        isMaterial
                          ? 'border border-red-500/25 bg-red-500/10 text-red-500'
                          : 'vesper-liquid-pill'
                      }`}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Clear Cache</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmClearCache(false);
                          onClearLocalCache();
                        }}
                        className="min-h-[40px] rounded-full bg-red-600 px-3.5 text-xs font-semibold text-white"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearCache(false)}
                        className="min-h-[40px] px-2 text-xs text-slate-500 dark:text-zinc-400"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Whitelist vs Hidden Folders */}
        <div className={isMaterial ? 'space-y-2.5' : 'space-y-1.5'}>
          {isMaterial ? (
            <div className="px-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
              Folder Filters
            </div>
          ) : (
            <IosSectionTitle>Folder Filters</IosSectionTitle>
          )}
          <div className={`vesper-glass p-5 space-y-4 ${isMaterial ? 'rounded-3xl' : 'rounded-[26px]'}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-zinc-100">
                {folderTab === 'include' ? (
                  <FolderCheck className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                ) : (
                  <FolderMinus className="h-4 w-4 text-slate-400" aria-hidden="true" />
                )}
                <span>Folder Selection &amp; Hiding</span>
              </div>

              <div
                className={`flex items-center gap-1 rounded-full p-1 ${
                  isMaterial ? 'bg-slate-100 dark:bg-black/35' : 'vesper-ios-segmented'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setFolderTab('include')}
                  style={
                    isMaterial && folderTab === 'include'
                      ? { backgroundColor: accentColor, color: accentInkColor }
                      : undefined
                  }
                  className={`min-h-[36px] whitespace-nowrap rounded-full px-3.5 text-xs font-semibold ${
                    !isMaterial && folderTab === 'include'
                      ? 'vesper-ios-segmented-active text-white'
                      : 'text-slate-600 dark:text-zinc-300'
                  }`}
                >
                  Whitelist ({settings.includedFolders.length || 'All'})
                </button>
                <button
                  type="button"
                  onClick={() => setFolderTab('exclude')}
                  style={
                    isMaterial && folderTab === 'exclude'
                      ? { backgroundColor: accentColor, color: accentInkColor }
                      : undefined
                  }
                  className={`min-h-[36px] whitespace-nowrap rounded-full px-3.5 text-xs font-semibold ${
                    !isMaterial && folderTab === 'exclude'
                      ? 'vesper-ios-segmented-active text-white'
                      : 'text-slate-600 dark:text-zinc-300'
                  }`}
                >
                  Hidden ({settings.excludedFolders.length})
                </button>
              </div>
            </div>

            {folderTab === 'include' ? (
              <div
                className={`max-h-60 overflow-y-auto divide-y divide-slate-200/70 dark:divide-white/[0.06] rounded-2xl px-3 ${
                  isMaterial
                    ? 'border border-slate-200 dark:border-white/[0.06] bg-slate-50 dark:bg-black/30'
                    : 'vesper-glass-inset'
                }`}
              >
                {folderSummaries.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-500 dark:text-zinc-400">
                    No folders scanned yet.
                  </div>
                ) : (
                  folderSummaries.map(({ path, count }) => {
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
                  })
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div
                  className={`max-h-60 overflow-y-auto divide-y divide-slate-200/70 dark:divide-white/[0.06] rounded-2xl px-3 ${
                    isMaterial
                      ? 'border border-slate-200 dark:border-white/[0.06] bg-slate-50 dark:bg-black/30'
                      : 'vesper-glass-inset'
                  }`}
                >
                  {folderSummaries.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-500 dark:text-zinc-400">
                      No folders scanned yet.
                    </div>
                  ) : (
                    folderSummaries.map(({ path, count }) => {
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
                    })
                  )}
                </div>

                <form onSubmit={handleAddExcluded} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newFolderInput}
                    onChange={(e) => setNewFolderInput(e.target.value)}
                    placeholder="/Internal Storage/Notifications"
                    className="vesper-glass-input h-11 min-w-0 flex-1 rounded-full px-4 font-mono text-xs text-slate-900 dark:text-zinc-100"
                  />
                  <button
                    type="submit"
                    className={`min-h-[44px] rounded-full px-4 text-xs font-medium text-slate-900 dark:text-zinc-100 ${
                      isMaterial ? 'vesper-glass-subtle vesper-press' : 'vesper-liquid-btn'
                    }`}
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
        {isMaterial ? (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setSubPage('hub')}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-full pr-3 text-sm font-medium hover:opacity-80"
              style={{ color: accentColor }}
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Settings</span>
            </button>
            <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
              Phone Backup, Restore &amp; Logs
            </h1>
          </div>
        ) : (
          <IosPageHeader title="Phone Backup & Restore" onBack={() => setSubPage('hub')} />
        )}

        {/* 100% Phone-Local One-Tap Backup & Restore */}
        <div className={isMaterial ? 'space-y-2.5' : 'space-y-1.5'}>
          {isMaterial ? (
            <div className="px-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
              Offline Phone Backup
            </div>
          ) : (
            <IosSectionTitle>Offline Phone Backup</IosSectionTitle>
          )}
          <div className={`vesper-glass p-5 space-y-4 ${isMaterial ? 'rounded-3xl' : 'rounded-[26px]'}`}>
            <div className="flex items-start gap-3 min-w-0">
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ring-1 ring-white/15"
                style={{ backgroundColor: `${accentColor}22`, color: accentColor }}
              >
                <Smartphone className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-zinc-100">
                  One-Tap Phone Backup &amp; Restore
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Saved locally on your phone (Downloads/Verspor) — includes EQ, Parametric/AutoEQ, MSEB, DAC &amp; Folder Presets, Playlists, Ratings &amp; Appearance.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={onExportBackup}
                style={
                  isMaterial
                    ? { backgroundColor: accentColor, color: accentInkColor }
                    : { ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }
                }
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold ${
                  isMaterial ? 'hover:opacity-90' : 'vesper-liquid-btn-accent'
                }`}
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Save Backup to Phone</span>
              </button>

              <label
                className={`inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full px-4 text-xs font-semibold text-slate-800 dark:text-zinc-100 ${
                  isMaterial
                    ? 'border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.06] hover:opacity-90'
                    : 'vesper-liquid-btn'
                }`}
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Restore From File (.json)</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) onImportBackup(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>

            {(backupStatusMessage || scanStatusNotice) && (
              <div
                className={`rounded-2xl px-3.5 py-2.5 text-xs text-slate-700 dark:text-zinc-200 ${
                  isMaterial
                    ? 'border border-slate-200/70 dark:border-white/[0.08] bg-slate-50/75 dark:bg-black/30'
                    : 'vesper-glass-inset'
                }`}
              >
                {backupStatusMessage || scanStatusNotice}
              </div>
            )}
          </div>
        </div>

        <div className={isMaterial ? 'space-y-2.5' : 'space-y-1.5'}>
          {isMaterial ? (
            <div className="px-1.5 text-xs font-semibold text-slate-500 dark:text-zinc-400">
              Diagnostics &amp; Reset
            </div>
          ) : (
            <IosSectionTitle>Diagnostics &amp; Reset</IosSectionTitle>
          )}
          <div className={`vesper-glass p-5 space-y-4 ${isMaterial ? 'rounded-3xl' : 'rounded-[26px]'}`}>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onExportDiagnostics}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-xs font-medium text-slate-800 dark:text-zinc-100 ${
                  isMaterial
                    ? 'border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.06]'
                    : 'vesper-liquid-btn'
                }`}
              >
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Export Diagnostic Log</span>
              </button>

              {!confirmResetAll ? (
                <button
                  type="button"
                  onClick={() => setConfirmResetAll(true)}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-xs font-medium text-red-400 ${
                    isMaterial
                      ? 'border border-red-500/25 bg-red-500/10 text-red-500'
                      : 'vesper-liquid-pill'
                  }`}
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
                    className="min-h-[44px] rounded-full bg-red-600 px-4 text-xs font-semibold text-white"
                  >
                    Confirm Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmResetAll(false)}
                    className="min-h-[44px] px-3 text-xs text-slate-500 dark:text-zinc-400"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>

            <div
              className={`max-h-72 overflow-y-auto rounded-2xl p-3 space-y-1.5 font-mono text-[11px] text-slate-600 dark:text-zinc-400 ${
                isMaterial
                  ? 'border border-slate-200 dark:border-white/[0.06] bg-slate-50 dark:bg-black/35'
                  : 'vesper-glass-inset'
              }`}
            >
              {diagnosticLogs.slice(-15).reverse().map((log, i) => (
                <div key={`${log.timestamp}-${i}`} className="leading-snug break-all">
                  <span style={{ color: accentColor }}>[{log.category}]</span> {log.message}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    );
  }

  // MAIN SETTINGS HUB
  return (
    <section className="mx-auto max-w-2xl space-y-5 pb-10 min-w-0">
      <div className="space-y-1 px-1">
        <h1 className="font-display text-3xl md:text-4xl font-bold tracking-tight text-slate-900 dark:text-white">
          Settings
        </h1>
        <p className="vesper-minimal-hide text-[13px] text-slate-500 dark:text-[#8e8e93]">
          Customize theme, lossless playback, equalizers, storage &amp; backups.
        </p>
      </div>

      {/* Universal Settings Search */}
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-4 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-[#8e8e93]"
          aria-hidden="true"
        />
        <input
          type="search"
          aria-label="Search settings"
          value={settingsQuery}
          onChange={(e) => setSettingsQuery(e.target.value)}
          placeholder="Search settings"
          className={`h-11 w-full rounded-full pl-11 pr-11 text-[15px] text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-[#8e8e93] focus:outline-2 ${
            isMaterial
              ? 'border border-[var(--mat-border)]'
              : 'vesper-glass-input'
          }`}
          style={isMaterial ? { backgroundColor: 'var(--mat-card)' } : undefined}
        />
        {settingsQuery && (
          <button
            type="button"
            aria-label="Clear settings search"
            onClick={() => setSettingsQuery('')}
            className="absolute right-2.5 top-1/2 z-10 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {visibleRows.length === 0 ? (
        <div
          className={`rounded-[26px] p-8 text-center text-sm text-slate-500 dark:text-[#8e8e93] ${
            isMaterial ? 'bg-[var(--mat-card)] border border-[var(--mat-border)]' : 'vesper-ios-group'
          }`}
        >
          No settings match "{settingsQuery}".
        </div>
      ) : (
        <div className="space-y-6">
          {HUB_GROUPS.map((grp) => {
            const groupRows = visibleRows.filter((r) => r.group === grp.id);
            if (groupRows.length === 0) return null;
            return (
              <div key={grp.id} className="space-y-1.5">
                <h2 className="px-4 text-[14px] font-medium text-slate-500 dark:text-[#8e8e93]">
                  {grp.label}
                </h2>
                <div
                  className={`overflow-hidden rounded-[26px] divide-y ${
                    isMaterial
                      ? 'bg-[var(--mat-card)] border border-[var(--mat-border)] divide-[var(--mat-border)]'
                      : 'vesper-ios-group divide-black/[0.06] dark:divide-white/[0.07]'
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
                        className="relative z-[2] flex w-full min-h-[62px] items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.04] active:bg-white/[0.07]"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div
                            className={`flex h-9 w-9 shrink-0 items-center justify-center ${
                              isMaterial
                                ? 'rounded-full border border-[var(--mat-border)]'
                                : 'rounded-xl ring-1 ring-white/15 shadow-[inset_0_1px_0_rgba(255,255,255,0.24)]'
                            }`}
                            style={
                              isMaterial
                                ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                                : { backgroundColor: `${accentColor}26`, color: accentColor }
                            }
                          >
                            <Icon className="h-[19px] w-[19px]" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-[16px] font-medium text-slate-900 dark:text-white">
                              {row.title}
                            </div>
                            <div className="text-[13px] text-slate-500 dark:text-[#8e8e93] truncate">
                              {row.subtitle}
                            </div>
                          </div>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 dark:text-[#636366]" aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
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
});
