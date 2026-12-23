import { useState } from 'react';
import { CheckCircle2, Download, ExternalLink, Laptop, RefreshCw, ShieldCheck } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';
import {
  isNewerAppVersion,
  isValidHttpsApkUrl,
  type AppRemoteConfig,
  type InstalledAppVersion,
} from '../../core/appUpdates';
import { IosPageHeader, IosSectionTitle } from './IosSettingsPrimitives';

export interface ApkUpdateProgressState {
  active: boolean;
  percent: number;
  phase: 'idle' | 'downloading' | 'installing' | 'permission_required' | 'error';
  message: string;
}

interface UpdatesSettingsPageProps {
  installedVersion: InstalledAppVersion;
  remoteConfig: AppRemoteConfig;
  checkingUpdate: boolean;
  checkError: string | null;
  lastCheckedAt: string | null;
  downloadProgress: ApkUpdateProgressState;
  accentColor: string;
  accentInkColor: string;
  onCheckUpdates: () => void;
  onInstallUpdate: () => void;
  onBack: () => void;
}

export function UpdatesSettingsPage({
  installedVersion,
  remoteConfig,
  checkingUpdate,
  checkError,
  lastCheckedAt,
  downloadProgress,
  accentColor,
  accentInkColor,
  onCheckUpdates,
  onInstallUpdate,
  onBack,
}: UpdatesSettingsPageProps) {
  const hasUpdate = isNewerAppVersion(
    installedVersion.versionCode,
    installedVersion.versionName,
    remoteConfig.latestVersionCode,
    remoteConfig.latestVersionName
  );
  const hasValidApkLink =
    Boolean(remoteConfig.apkDownloadUrl.trim()) && isValidHttpsApkUrl(remoteConfig.apkDownloadUrl);
  const { isInstallable, isStandalone, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  return (
    <section className="mx-auto max-w-2xl space-y-5 pb-10 min-w-0">
      <IosPageHeader title="App Updates" onBack={onBack} />

      {/* Installed Build Summary */}
      <div className="space-y-1.5">
        <IosSectionTitle>Current Installation</IosSectionTitle>
        <div className="vesper-glass rounded-[26px] p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="text-xs font-medium text-slate-500 dark:text-[#8e8e93]">
              Installed Version
            </div>
            <div className="font-display text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              v{installedVersion.versionName}
            </div>
            <div className="text-xs text-slate-500 dark:text-[#8e8e93] font-mono tabular-nums">
              Build {installedVersion.versionCode} ·{' '}
              {installedVersion.isNativeApk ? 'Android Native APK' : 'Web Player'}
            </div>
          </div>

          <button
            type="button"
            onClick={onCheckUpdates}
            disabled={checkingUpdate}
            className="vesper-liquid-btn inline-flex min-h-[44px] items-center gap-2 rounded-full px-5 text-xs font-semibold text-slate-800 dark:text-white disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{checkingUpdate ? 'Checking...' : 'Check for Updates'}</span>
          </button>
        </div>
      </div>

      {checkError && (
        <div className="vesper-glass-inset rounded-2xl border border-red-500/35 px-4 py-3 text-xs text-red-400">
          {checkError}
        </div>
      )}

      {/* Standalone Desktop / Mobile App Installation */}
      {!installedVersion.isNativeApk && !isStandalone && (isInstallable || isIOS) && (
        <div className="vesper-glass rounded-[26px] p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ring-1 ring-white/15"
              style={{ backgroundColor: `${accentColor}26`, color: accentColor }}
            >
              <Laptop className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Install as Standalone App
              </div>
              <div className="text-xs text-slate-500 dark:text-[#8e8e93]">
                Launch Verspor in its own frameless window without browser address bars or tabs.
              </div>
              {showIOSGuide && (
                <div className="pt-1.5 text-xs text-slate-700 dark:text-zinc-200">
                  On iPhone/iPad: tap Share in Safari, then choose <strong>Add to Home Screen</strong>.
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (isInstallable) {
                void install();
              } else {
                setShowIOSGuide((v) => !v);
              }
            }}
            style={{ ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }}
            className="vesper-liquid-btn-accent inline-flex min-h-[42px] items-center gap-2 rounded-full px-5 text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isInstallable ? 'Install App' : 'How to Install'}</span>
          </button>
        </div>
      )}

      {/* Latest Release Status Card */}
      <div className="space-y-1.5">
        <IosSectionTitle>Release Channel</IosSectionTitle>
        <div className="vesper-glass rounded-[26px] p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                {hasUpdate ? (
                  <Download className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                )}
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  {hasUpdate
                    ? `Update Available · v${remoteConfig.latestVersionName}`
                    : `Up to date · v${installedVersion.versionName}`}
                </h2>
              </div>
              <div className="text-xs text-slate-500 dark:text-[#8e8e93] font-mono tabular-nums">
                Latest published build: v{remoteConfig.latestVersionName} (Build {remoteConfig.latestVersionCode})
                {lastCheckedAt ? ` · Checked ${lastCheckedAt}` : ''}
              </div>
            </div>

            {hasUpdate && remoteConfig.mandatoryUpdate && (
              <span className="vesper-liquid-pill rounded-full px-2.5 py-1 text-[11px] font-semibold text-amber-400">
                Recommended update
              </span>
            )}
          </div>

          {remoteConfig.releaseNotes && (
            <div className="vesper-glass-inset rounded-2xl p-4 space-y-1.5">
              <div className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                Release Notes
              </div>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-zinc-300 whitespace-pre-line">
                {remoteConfig.releaseNotes}
              </p>
            </div>
          )}

          {downloadProgress.phase !== 'idle' && (
            <div className="vesper-glass-inset rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-800 dark:text-zinc-100">
                  {downloadProgress.message}
                </span>
                <span className="font-mono tabular-nums text-slate-600 dark:text-zinc-300">
                  {downloadProgress.percent}%
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.10]">
                <div
                  className="h-full rounded-full transition-all duration-200"
                  style={{ width: `${downloadProgress.percent}%`, backgroundColor: accentColor }}
                />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {hasUpdate && hasValidApkLink ? (
              <>
                <button
                  type="button"
                  onClick={onInstallUpdate}
                  disabled={downloadProgress.active}
                  className="vesper-liquid-btn-accent inline-flex min-h-[46px] items-center gap-2 rounded-full px-6 text-sm font-semibold disabled:opacity-60"
                  style={{ ['--vesper-btn-tint' as string]: accentColor, color: accentInkColor }}
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {downloadProgress.active
                      ? 'Downloading APK...'
                      : installedVersion.isNativeApk
                      ? 'Download & Install Update'
                      : 'Download Latest APK'}
                  </span>
                </button>

                <a
                  href={remoteConfig.apkDownloadUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="vesper-liquid-btn inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-xs font-medium text-slate-700 dark:text-zinc-100"
                >
                  <span>Open Direct Link</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </>
            ) : hasUpdate && !hasValidApkLink ? (
              <div className="text-xs text-amber-400">
                A newer version is announced, and the download package will be available shortly.
              </div>
            ) : (
              <div className="inline-flex items-center gap-2 text-xs text-slate-500 dark:text-[#8e8e93]">
                <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                <span>You are running the latest Verspor Hi-Fi release.</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
