import { useState } from 'react';
import {
  BarChart3,
  Clock,
  Download,
  FileText,
  FolderCheck,
  FolderMinus,
  FolderPlus,
  HardDrive,
  Palette,
  Radio,
  Sliders,
  Upload,
  Usb,
} from 'lucide-react';
import { ACCENT_PRESETS } from '../core/seedLibrary';
import type {
  DiagnosticLogEntry,
  LibrarySettings,
  ThemeMode,
  ThemeSettings,
  Track,
} from '../core/types';

interface SettingsViewProps {
  settings: LibrarySettings;
  allRawTracks: Track[];
  activeTracks: Track[];
  diagnosticLogs: DiagnosticLogEntry[];
  accentColor: string;
  accentInkColor: string;
  onUpdateSettings: (patch: Partial<LibrarySettings>) => void;
  onUpdateTheme: (patch: Partial<ThemeSettings>) => void;
  onAddLocalFolderClick: () => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  onExportDiagnostics: () => void;
  onOpenEqualizer: () => void;
  onOpenDac: () => void;
}

export function SettingsView({
  settings,
  allRawTracks,
  activeTracks,
  diagnosticLogs,
  accentColor,
  accentInkColor,
  onUpdateSettings,
  onUpdateTheme,
  onAddLocalFolderClick,
  onExportBackup,
  onImportBackup,
  onExportDiagnostics,
  onOpenEqualizer,
  onOpenDac,
}: SettingsViewProps) {
  const [newFolderInput, setNewFolderInput] = useState('');
  const [folderTab, setFolderTab] = useState<'exclude' | 'include'>('include');

  const allDistinctFolders = Array.from(new Set(allRawTracks.map((t) => t.folderPath))).sort();
  const flacCount = activeTracks.filter((t) => t.codec === 'FLAC').length;
  const topTrack = [...activeTracks].sort((a, b) => b.playCount - a.playCount)[0];
  const totalMinutesListened = Math.round(
    activeTracks.reduce((acc, t) => acc + t.playCount * (t.durationSec / 60), 0)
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

  return (
    <section className="space-y-6">
      <div>
        <h1 className="font-display text-2xl md:text-3xl font-semibold tracking-tight text-slate-900 dark:text-zinc-50">
          Settings, Theme Engine & Audio Tools
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-zinc-400">
          Configure storage auto-scan, specific folder whitelist/hide rules, Dark/AMOLED/Light glass themes, MSEB/DAC tools, and offline logs.
        </p>
      </div>

      {/* Quick Audio & Hardware Entry Cards */}
      <div className="grid gap-4 sm:grid-cols-2">
        <button
          type="button"
          onClick={onOpenEqualizer}
          className="flex min-w-0 items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-white/85 dark:bg-white/[0.04] p-4 sm:p-5 text-left backdrop-blur-md hover:bg-white dark:hover:bg-white/[0.08] transition-colors"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: `${accentColor}22`, color: accentColor }}
            >
              <Sliders className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-zinc-100">
                Equalizer, MSEB & Parametric EQ
              </div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                10-band GEQ, MSEB tuner, Crossfeed & 64-bit Resampler
              </div>
            </div>
          </div>
          <span className="shrink-0 whitespace-nowrap font-mono text-xs font-medium" style={{ color: accentColor }}>
            Open →
          </span>
        </button>

        <button
          type="button"
          onClick={onOpenDac}
          className="flex min-w-0 items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-white/[0.1] bg-white/85 dark:bg-white/[0.04] p-4 sm:p-5 text-left backdrop-blur-md hover:bg-white dark:hover:bg-white/[0.08] transition-colors"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
              style={{ backgroundColor: `${accentColor}22`, color: accentColor }}
            >
              <Usb className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-zinc-100">
                USB DAC & Hardware Volume
              </div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                100-step volume, Exclusive Mode, DSD Native/DoP & Filters
              </div>
            </div>
          </div>
          <span className="shrink-0 whitespace-nowrap font-mono text-xs font-medium" style={{ color: accentColor }}>
            Open →
          </span>
        </button>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left 7 Cols: Theme Engine + Storage & Folder Rules */}
        <div className="min-w-0 lg:col-span-7 space-y-6">
          {/* Theme & Appearance Engine */}
          <div className="rounded-3xl border border-slate-200 dark:border-white/[0.08] bg-white/85 dark:bg-white/[0.04] p-5 sm:p-6 backdrop-blur-md space-y-5">
            <div className="flex items-center gap-2.5">
              <Palette className="h-5 w-5" style={{ color: accentColor }} aria-hidden="true" />
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-zinc-100">
                Theme Engine & Glass Surface
              </h2>
            </div>

            {/* Dark / AMOLED / Light Switcher */}
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'dark', label: 'Dark Glass' },
                  { id: 'amoled', label: 'AMOLED Black' },
                  { id: 'light', label: 'Light Glass' },
                ] as { id: ThemeMode; label: string }[]
              ).map((m) => {
                const active = settings.theme.mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onUpdateTheme({ mode: m.id })}
                    style={active ? { backgroundColor: accentColor, color: accentInkColor } : undefined}
                    className={`min-h-[42px] rounded-xl px-2 text-[11px] sm:text-xs font-semibold transition-colors ${
                      active
                        ? ''
                        : 'border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-white/[0.04] text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/[0.08]'
                    }`}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>

            {/* 12 Accent Swatches + Custom Color Picker */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-zinc-300">Accent Color</span>
                <span className="font-mono text-slate-500 dark:text-zinc-400">
                  {settings.theme.accentColor}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {ACCENT_PRESETS.map((preset) => {
                  const selected =
                    settings.theme.accentColor.toLowerCase() === preset.hex.toLowerCase();
                  return (
                    <button
                      key={preset.hex}
                      type="button"
                      title={preset.name}
                      aria-label={`Select ${preset.name} accent`}
                      onClick={() =>
                        onUpdateTheme({ accentColor: preset.hex, dynamicFromArt: false })
                      }
                      className={`h-8 w-8 rounded-full border-2 transition-transform hover:scale-110 ${
                        selected
                          ? 'border-slate-900 dark:border-white scale-110'
                          : 'border-transparent'
                      }`}
                      style={{ backgroundColor: preset.hex }}
                    />
                  );
                })}

                <label
                  title="Custom hex color"
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-slate-200 dark:border-white/[0.15] bg-slate-100 dark:bg-white/[0.06] px-2.5 text-xs font-medium text-slate-700 dark:text-zinc-200"
                >
                  <input
                    type="color"
                    aria-label="Custom accent color picker"
                    value={settings.theme.accentColor}
                    onChange={(e) =>
                      onUpdateTheme({ accentColor: e.target.value, dynamicFromArt: false })
                    }
                    className="h-4 w-4 cursor-pointer border-0 bg-transparent p-0"
                  />
                  <span>Custom</span>
                </label>
              </div>
            </div>

            {/* Dynamic Art Toggle + Glass Intensity Slider */}
            <div className="grid gap-4 sm:grid-cols-2 border-t border-slate-200 dark:border-white/[0.06] pt-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-slate-800 dark:text-zinc-200">
                    Dynamic Art Accent
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                    Match UI tint to active album art
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.theme.dynamicFromArt}
                  onClick={() =>
                    onUpdateTheme({ dynamicFromArt: !settings.theme.dynamicFromArt })
                  }
                  style={
                    settings.theme.dynamicFromArt
                      ? { backgroundColor: accentColor, color: accentInkColor }
                      : undefined
                  }
                  className={`min-h-[34px] min-w-[64px] rounded-xl px-3 text-xs font-semibold ${
                    settings.theme.dynamicFromArt
                      ? ''
                      : 'bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-zinc-300'
                  }`}
                >
                  {settings.theme.dynamicFromArt ? 'On' : 'Off'}
                </button>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <label htmlFor="glass-intensity-slider" className="font-medium text-slate-800 dark:text-zinc-200">
                    Glass Opacity & Blur
                  </label>
                  <span className="font-mono tabular-nums" style={{ color: accentColor }}>
                    {settings.theme.glassIntensityPct}%
                  </span>
                </div>
                <input
                  id="glass-intensity-slider"
                  type="range"
                  min={20}
                  max={100}
                  step={5}
                  value={settings.theme.glassIntensityPct}
                  onChange={(e) => onUpdateTheme({ glassIntensityPct: Number(e.target.value) })}
                  className="vesper-slider w-full"
                />
              </div>
            </div>
          </div>

          {/* Storage, Auto-Scan & Folder Select / Hide Rules */}
          <div className="rounded-3xl border border-slate-200 dark:border-white/[0.08] bg-white/85 dark:bg-white/[0.04] p-5 sm:p-6 backdrop-blur-md space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <HardDrive className="h-5 w-5 shrink-0" style={{ color: accentColor }} aria-hidden="true" />
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-zinc-100">
                  Storage, Auto-Scan & Folders
                </h2>
              </div>

              <button
                type="button"
                onClick={onAddLocalFolderClick}
                style={{ backgroundColor: accentColor, color: accentInkColor }}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl px-3.5 text-xs font-semibold hover:opacity-90 shrink-0"
              >
                <FolderPlus className="h-4 w-4" aria-hidden="true" />
                <span>Scan Music Folder</span>
              </button>
            </div>

            {settings.savedFolderLabel && (
              <div className="rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-black/25 px-3.5 py-2 text-xs text-slate-700 dark:text-zinc-300">
                Saved Root Folder: <span className="font-mono font-semibold">{settings.savedFolderLabel}</span>
              </div>
            )}

            <div className="divide-y divide-slate-200/70 dark:divide-white/[0.06]">
              <div className="flex items-center justify-between py-3 gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    Read Audio Storage Permission
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Android READ_MEDIA_AUDIO / local directory permission (auto-scans on grant).
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.storagePermissionGranted}
                  onClick={() =>
                    onUpdateSettings({
                      storagePermissionGranted: !settings.storagePermissionGranted,
                    })
                  }
                  style={
                    settings.storagePermissionGranted
                      ? { backgroundColor: accentColor, color: accentInkColor }
                      : undefined
                  }
                  className={`min-h-[38px] min-w-[82px] shrink-0 rounded-xl px-3 text-xs font-semibold transition-colors ${
                    settings.storagePermissionGranted
                      ? ''
                      : 'bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-zinc-300'
                  }`}
                >
                  {settings.storagePermissionGranted ? 'Granted' : 'Revoked'}
                </button>
              </div>

              <div className="flex items-center justify-between py-3 gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    Auto-Scan on Launch
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Automatically re-scan saved music directory whenever permission is active.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.autoScanOnLaunch}
                  onClick={() =>
                    onUpdateSettings({ autoScanOnLaunch: !settings.autoScanOnLaunch })
                  }
                  style={
                    settings.autoScanOnLaunch
                      ? { backgroundColor: accentColor, color: accentInkColor }
                      : undefined
                  }
                  className={`min-h-[38px] min-w-[82px] shrink-0 rounded-xl px-3 text-xs font-semibold transition-colors ${
                    settings.autoScanOnLaunch
                      ? ''
                      : 'bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-zinc-300'
                  }`}
                >
                  {settings.autoScanOnLaunch ? 'Auto' : 'Manual'}
                </button>
              </div>

              <div className="flex items-center justify-between py-3 gap-4">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                    Auto-Fetch Missing Lyrics Online
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    Lookup synced/plain lyrics automatically when embedded tags & .lrc files are absent.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.autoFetchOnlineLyrics}
                  onClick={() =>
                    onUpdateSettings({ autoFetchOnlineLyrics: !settings.autoFetchOnlineLyrics })
                  }
                  style={
                    settings.autoFetchOnlineLyrics
                      ? { backgroundColor: accentColor, color: accentInkColor }
                      : undefined
                  }
                  className={`min-h-[38px] min-w-[82px] shrink-0 rounded-xl px-3 text-xs font-semibold transition-colors ${
                    settings.autoFetchOnlineLyrics
                      ? ''
                      : 'bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-zinc-300'
                  }`}
                >
                  {settings.autoFetchOnlineLyrics ? 'Active' : 'Off'}
                </button>
              </div>
            </div>

            {/* Dual Folder Filter: Select Specific Folders vs Hide Folders */}
            <div className="space-y-3 border-t border-slate-200 dark:border-white/[0.06] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-zinc-100">
                  {folderTab === 'include' ? (
                    <FolderCheck className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                  ) : (
                    <FolderMinus className="h-4 w-4 text-slate-400 dark:text-zinc-400" aria-hidden="true" />
                  )}
                  <span>Folder Selection & Hiding</span>
                </div>

                <div className="flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-black/30 p-1 border border-slate-200 dark:border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => setFolderTab('include')}
                    style={folderTab === 'include' ? { backgroundColor: accentColor, color: accentInkColor } : undefined}
                    className={`min-h-[32px] rounded-lg px-2.5 text-xs font-semibold ${
                      folderTab === 'include' ? '' : 'text-slate-600 dark:text-zinc-300'
                    }`}
                  >
                    Select Specific ({settings.includedFolders.length || 'All'})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFolderTab('exclude')}
                    style={folderTab === 'exclude' ? { backgroundColor: accentColor, color: accentInkColor } : undefined}
                    className={`min-h-[32px] rounded-lg px-2.5 text-xs font-semibold ${
                      folderTab === 'exclude' ? '' : 'text-slate-600 dark:text-zinc-300'
                    }`}
                  >
                    Hide Folders ({settings.excludedFolders.length})
                  </button>
                </div>
              </div>

              {folderTab === 'include' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
                    <span>
                      {settings.includedFolders.length === 0
                        ? 'Showing all folders (select specific folders below to focus Library).'
                        : `Only showing ${settings.includedFolders.length} selected folder(s).`}
                    </span>
                    {settings.includedFolders.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onUpdateSettings({ includedFolders: [] })}
                        className="font-semibold underline underline-offset-4"
                        style={{ color: accentColor }}
                      >
                        Show All Folders
                      </button>
                    )}
                  </div>

                  <div className="max-h-52 overflow-y-auto divide-y divide-slate-200/70 dark:divide-white/[0.05] rounded-2xl border border-slate-200 dark:border-white/[0.06] bg-slate-50 dark:bg-black/25 px-3">
                    {allDistinctFolders.map((folder) => {
                      const selected = settings.includedFolders.includes(folder);
                      return (
                        <label
                          key={folder}
                          className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 py-2 text-xs"
                        >
                          <span className="truncate font-mono text-slate-800 dark:text-zinc-200">
                            {folder}
                          </span>
                          <input
                            type="checkbox"
                            checked={selected}
                            onChange={() => toggleIncludedFolder(folder)}
                            className="h-4 w-4 shrink-0"
                            style={{ accentColor }}
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {folderTab === 'exclude' && (
                <div className="space-y-3">
                  <div className="max-h-52 overflow-y-auto divide-y divide-slate-200/70 dark:divide-white/[0.05] rounded-2xl border border-slate-200 dark:border-white/[0.06] bg-slate-50 dark:bg-black/25 px-3">
                    {allDistinctFolders.map((folder) => {
                      const excluded = settings.excludedFolders.includes(folder);
                      return (
                        <label
                          key={folder}
                          className="flex min-h-[44px] cursor-pointer items-center justify-between gap-3 py-2 text-xs"
                        >
                          <span
                            className={`truncate font-mono ${
                              excluded
                                ? 'text-slate-400 dark:text-zinc-500 line-through'
                                : 'text-slate-800 dark:text-zinc-200'
                            }`}
                          >
                            {folder}
                          </span>
                          <span className="flex items-center gap-2 shrink-0">
                            <span className="text-[11px] text-slate-400 dark:text-zinc-500">
                              {excluded ? 'Hidden' : 'Visible'}
                            </span>
                            <input
                              type="checkbox"
                              checked={excluded}
                              onChange={() => toggleExcludedFolder(folder)}
                              className="h-4 w-4"
                              style={{ accentColor }}
                            />
                          </span>
                        </label>
                      );
                    })}
                  </div>

                  <form onSubmit={handleAddExcluded} className="flex flex-col sm:flex-row gap-2">
                    <label htmlFor="exclude-folder-input" className="sr-only">
                      Hide folder path
                    </label>
                    <input
                      id="exclude-folder-input"
                      type="text"
                      value={newFolderInput}
                      onChange={(e) => setNewFolderInput(e.target.value)}
                      placeholder="/Internal Storage/Notifications"
                      className="h-10 min-w-0 flex-1 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-black/30 px-3 font-mono text-xs text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="min-h-[40px] shrink-0 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.06] px-4 text-xs font-medium text-slate-900 dark:text-zinc-100 hover:bg-slate-200/70 dark:hover:bg-white/[0.12]"
                    >
                      Hide Folder Path
                    </button>
                  </form>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right 5 Cols: Sleep Timer, Scrobbling, Stats, Backup & Diagnostics */}
        <div className="min-w-0 lg:col-span-5 space-y-6">
          {/* Sleep Timer & Scrobbling */}
          <div className="rounded-3xl border border-slate-200 dark:border-white/[0.08] bg-white/85 dark:bg-white/[0.04] p-5 sm:p-6 backdrop-blur-md space-y-4">
            <div className="flex items-center gap-2.5">
              <Clock className="h-5 w-5" style={{ color: accentColor }} aria-hidden="true" />
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-zinc-100">
                Sleep Timer & Scrobbling
              </h2>
            </div>

            <div className="flex flex-wrap gap-2">
              {[null, 15, 30, 60].map((mins) => (
                <button
                  key={String(mins)}
                  type="button"
                  onClick={() => onUpdateSettings({ sleepTimerMinutes: mins })}
                  style={
                    settings.sleepTimerMinutes === mins
                      ? { backgroundColor: accentColor, color: accentInkColor }
                      : undefined
                  }
                  className={`min-h-[36px] rounded-lg px-3 text-xs font-medium transition-colors ${
                    settings.sleepTimerMinutes === mins
                      ? ''
                      : 'bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-white/[0.1]'
                  }`}
                >
                  {mins === null ? 'Timer Off' : `${mins} min`}
                </button>
              ))}
            </div>

            <label className="flex min-h-[40px] cursor-pointer items-center justify-between text-xs text-slate-700 dark:text-zinc-300">
              <span>Finish current track before sleeping</span>
              <input
                type="checkbox"
                checked={settings.sleepAfterCurrentTrack}
                onChange={(e) => onUpdateSettings({ sleepAfterCurrentTrack: e.target.checked })}
                className="h-4 w-4"
                style={{ accentColor }}
              />
            </label>

            <div className="border-t border-slate-200 dark:border-white/[0.06] pt-3 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-zinc-300">
                <Radio className="h-4 w-4 text-slate-400 dark:text-zinc-400" aria-hidden="true" />
                <span>Scrobbling</span>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ scrobbleLastFm: !settings.scrobbleLastFm })}
                  style={
                    settings.scrobbleLastFm
                      ? { backgroundColor: `${accentColor}22`, borderColor: `${accentColor}66`, color: accentColor }
                      : undefined
                  }
                  className={`flex-1 min-h-[38px] rounded-xl text-xs font-medium border transition-colors ${
                    settings.scrobbleLastFm
                      ? ''
                      : 'bg-slate-100 dark:bg-white/[0.05] text-slate-600 dark:text-zinc-400 border-slate-200 dark:border-white/[0.08]'
                  }`}
                >
                  Last.fm: {settings.scrobbleLastFm ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings({ scrobbleListenBrainz: !settings.scrobbleListenBrainz })
                  }
                  style={
                    settings.scrobbleListenBrainz
                      ? { backgroundColor: `${accentColor}22`, borderColor: `${accentColor}66`, color: accentColor }
                      : undefined
                  }
                  className={`flex-1 min-h-[38px] rounded-xl text-xs font-medium border transition-colors ${
                    settings.scrobbleListenBrainz
                      ? ''
                      : 'bg-slate-100 dark:bg-white/[0.05] text-slate-600 dark:text-zinc-400 border-slate-200 dark:border-white/[0.08]'
                  }`}
                >
                  ListenBrainz: {settings.scrobbleListenBrainz ? 'On' : 'Off'}
                </button>
              </div>
            </div>
          </div>

          {/* Listening Stats & Backup */}
          <div className="rounded-3xl border border-slate-200 dark:border-white/[0.08] bg-white/85 dark:bg-white/[0.04] p-5 sm:p-6 backdrop-blur-md space-y-4">
            <div className="flex items-center gap-2.5">
              <BarChart3 className="h-5 w-5" style={{ color: accentColor }} aria-hidden="true" />
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-zinc-100">
                Listening Stats & Backup
              </h2>
            </div>

            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-slate-200 dark:border-white/[0.06] bg-slate-50 dark:bg-black/25 p-3">
                <dt className="text-slate-500 dark:text-zinc-400">FLAC Library Ratio</dt>
                <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-zinc-100">
                  {activeTracks.length > 0 ? Math.round((flacCount / activeTracks.length) * 100) : 0}%
                </dd>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-white/[0.06] bg-slate-50 dark:bg-black/25 p-3">
                <dt className="text-slate-500 dark:text-zinc-400">Total Playback</dt>
                <dd className="mt-1 font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-zinc-100">
                  {totalMinutesListened} min
                </dd>
              </div>
            </dl>

            {topTrack && (
              <div className="text-xs text-slate-500 dark:text-zinc-400">
                Top played:{' '}
                <span className="text-slate-800 dark:text-zinc-200 font-medium">{topTrack.title}</span> (
                {topTrack.playCount} plays)
              </div>
            )}

            <div className="flex flex-wrap gap-2 border-t border-slate-200 dark:border-white/[0.06] pt-3">
              <button
                type="button"
                onClick={onExportBackup}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.05] px-3.5 text-xs font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-200/70 dark:hover:bg-white/[0.1]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Backup Settings</span>
              </button>
              <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.05] px-3.5 text-xs font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-200/70 dark:hover:bg-white/[0.1]">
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
            </div>
          </div>

          {/* Offline Diagnostic Log Exporter */}
          <div className="rounded-3xl border border-slate-200 dark:border-white/[0.08] bg-white/85 dark:bg-white/[0.04] p-5 sm:p-6 backdrop-blur-md space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-zinc-100">
                  Offline Diagnostics
                </h2>
              </div>
              <button
                type="button"
                onClick={onExportDiagnostics}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/[0.1] bg-slate-100 dark:bg-white/[0.06] px-3 text-xs font-medium text-slate-800 dark:text-zinc-100 hover:bg-slate-200/70 dark:hover:bg-white/[0.1]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Export Log (.log)</span>
              </button>
            </div>

            <div className="max-h-36 overflow-y-auto rounded-xl border border-slate-200 dark:border-white/[0.06] bg-slate-50 dark:bg-black/30 p-3 font-mono text-[11px] space-y-1.5 text-slate-600 dark:text-zinc-400">
              {diagnosticLogs.slice(-6).reverse().map((entry, idx) => (
                <div key={`${entry.timestamp}-${idx}`} className="truncate">
                  <span style={{ color: accentColor }}>[{entry.category}]</span> {entry.message}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
