import { ArrowLeft, CheckCircle2, Download, ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  isNewerAppVersion,
  isValidHttpsApkUrl,
  type AppRemoteConfig,
  type InstalledAppVersion,
} from '../../core/appUpdates';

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

  return (
    <section className="mx-auto max-w-3xl space-y-6 min-w-0">
      <div className="space-y-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[40px] items-center gap-1 rounded-full pr-3 text-sm font-medium hover:opacity-80"
          style={{ color: accentColor }}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Settings</span>
        </button>
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
          App Updates
        </h1>
      </div>

      {/* Installed Build Summary */}
      <div className="vesper-glass rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">
            Installed Version
          </div>
          <div className="font-display text-2xl font-bold text-slate-900 dark:text-zinc-50 tabular-nums">
            v{installedVersion.versionName}
          </div>
          <div className="text-xs text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
            Build {installedVersion.versionCode} ·{' '}
            {installedVersion.isNativeApk ? 'Android Native APK' : 'Web Player'}
          </div>
        </div>

        <button
          type="button"
          onClick={onCheckUpdates}
          disabled={checkingUpdate}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-slate-200 dark:border-white/[0.14] bg-white/60 dark:bg-white/[0.06] px-5 text-xs font-semibold text-slate-800 dark:text-zinc-100 hover:bg-white dark:hover:bg-white/[0.12] disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{checkingUpdate ? 'Checking...' : 'Check for Updates'}</span>
        </button>
      </div>

      {checkError && (
        <div className="rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-400">
          {checkError}
        </div>
      )}

      {/* Latest Release Status Card */}
      <div className="vesper-glass rounded-3xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              {hasUpdate ? (
                <Download className="h-4 w-4" style={{ color: accentColor }} aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-emerald-500" aria-hidden="true" />
              )}
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-zinc-50">
                {hasUpdate
                  ? `Update Available · v${remoteConfig.latestVersionName}`
                  : `Up to date · v${installedVersion.versionName}`}
              </h2>
            </div>
            <div className="text-xs text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
              Latest published build: v{remoteConfig.latestVersionName} (Build {remoteConfig.latestVersionCode})
              {lastCheckedAt ? ` · Checked ${lastCheckedAt}` : ''}
            </div>
          </div>

          {hasUpdate && remoteConfig.mandatoryUpdate && (
            <span className="text-xs font-semibold text-amber-500">Recommended update</span>
          )}
        </div>

        {remoteConfig.releaseNotes && (
          <div className="vesper-glass-subtle rounded-2xl p-4 space-y-1.5">
            <div className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
              Release Notes
            </div>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-zinc-300 whitespace-pre-line">
              {remoteConfig.releaseNotes}
            </p>
          </div>
        )}

        {downloadProgress.phase !== 'idle' && (
          <div className="vesper-glass-subtle rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-800 dark:text-zinc-100">
                {downloadProgress.message}
              </span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-zinc-300">
                {downloadProgress.percent}%
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.08]">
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
                className="inline-flex min-h-[46px] items-center gap-2 rounded-full px-6 text-sm font-semibold shadow-lg transition-transform active:scale-[0.98] disabled:opacity-60"
                style={{ backgroundColor: accentColor, color: accentInkColor }}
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
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-slate-200 dark:border-white/[0.12] px-4 text-xs font-medium text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
              >
                <span>Open Direct Link</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </>
          ) : hasUpdate && !hasValidApkLink ? (
            <div className="text-xs text-amber-500">
              A newer version number is published, but no valid HTTPS APK link has been attached yet in /admin.
            </div>
          ) : (
            <div className="inline-flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
              <ShieldCheck className="h-4 w-4 text-emerald-500" aria-hidden="true" />
              <span>You are running the latest Verspor Hi-Fi release.</span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
