import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  LogIn,
  LogOut,
  Megaphone,
  Package,
  Palette,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import {
  APP_OWNER_EMAIL,
  DEFAULT_REMOTE_CONFIG,
  isOwnerAdminEmail,
  isValidHttpsApkUrl,
  isValidMediaOrWebUrl,
  isValidSemver,
  sanitizeRemoteConfig,
  type AppRemoteConfig,
} from '../core/appUpdates';
import {
  fetchPublicAppConfig,
  formatFirebaseAuthError,
  publishPublicAppConfig,
  signInOwnerWithGoogle,
  signOutFirebase,
  subscribeFirebaseAuth,
} from '../core/firebaseClient';
import { ACCENT_PRESETS } from '../core/seedLibrary';
import type { AppStyle, ThemeMode } from '../core/types';

interface AdminConsoleViewProps {
  initialConfig: AppRemoteConfig;
  onConfigPublished: (next: AppRemoteConfig) => void;
  onApplyDefaultsLocally: (cfg: AppRemoteConfig) => void;
  onExitAdmin: () => void;
}

type AdminTab = 'release' | 'features' | 'appearance' | 'developer';

const ADMIN_TABS: {
  id: AdminTab;
  label: string;
  subtitle: string;
  icon: typeof Package;
}[] = [
  { id: 'release', label: 'Release', subtitle: 'APK & Notes', icon: Package },
  { id: 'features', label: 'Features', subtitle: 'Flags & Notice', icon: Sliders },
  { id: 'appearance', label: 'Appearance', subtitle: 'Glass & Defaults', icon: Palette },
  { id: 'developer', label: 'Developer', subtitle: 'S-71 Studio Card', icon: Code2 },
];

const FEATURE_FLAG_ITEMS = [
  {
    key: 'enableOnlineLyrics' as const,
    label: 'Online Synced Lyrics',
    note: 'Fetch LRCLIB synced lyrics when local tags have none.',
  },
  {
    key: 'enableUsbDacMode' as const,
    label: 'USB DAC & Hardware Volume',
    note: 'Expose USB OTG DAC exclusive routing and 100-step dB volume.',
  },
  {
    key: 'enableEqualizer' as const,
    label: '10-Band EQ, PEQ & MSEB',
    note: 'Show DSP equalizer and audiophile sound sculpting workspace.',
  },
  {
    key: 'enableUpdatePrompt' as const,
    label: 'In-App Update Banner & Check',
    note: 'Notify clients when a newer build code is published.',
  },
];

function configComparable(cfg: AppRemoteConfig): string {
  const { updatedAtIso: _a, updatedByEmail: _b, ...rest } = cfg;
  return JSON.stringify(rest);
}

function AdminSwitch({
  checked,
  label,
  onToggle,
}: {
  checked: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onToggle}
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 ${
        checked ? 'bg-emerald-500' : 'bg-white/15'
      }`}
    >
      <span
        className={`inline-block h-6 w-6 rounded-full bg-white shadow transition-transform duration-200 ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

export function AdminConsoleView({
  initialConfig,
  onConfigPublished,
  onApplyDefaultsLocally,
  onExitAdmin,
}: AdminConsoleViewProps) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [activeTab, setActiveTab] = useState<AdminTab>('release');
  const [baseline, setBaseline] = useState<AppRemoteConfig>(initialConfig);
  const [draft, setDraft] = useState<AppRemoteConfig>(initialConfig);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [saving, setSaving] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const autoLoadedRef = useRef(false);

  useEffect(() => {
    const unsub = subscribeFirebaseAuth((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    setBaseline(initialConfig);
    setDraft(initialConfig);
  }, [initialConfig]);

  const authorized = isOwnerAdminEmail(user?.email, user?.emailVerified);
  const isDirty = useMemo(
    () => configComparable(draft) !== configComparable(baseline),
    [draft, baseline]
  );

  const activeFeatureCount = useMemo(
    () => FEATURE_FLAG_ITEMS.filter((item) => draft[item.key]).length,
    [draft]
  );

  const hasValidApkUrl = Boolean(draft.apkDownloadUrl.trim()) && isValidHttpsApkUrl(draft.apkDownloadUrl);
  const accentHex = /^#[0-9a-fA-F]{6}$/.test(draft.defaultAccentColor)
    ? draft.defaultAccentColor
    : '#3b82f6';

  const handleReloadRemote = useCallback(async (silent = false) => {
    setLoadingRemote(true);
    setErrorMessage(null);
    if (!silent) setStatusMessage(null);
    try {
      const remote = await fetchPublicAppConfig();
      if (remote) {
        setBaseline(remote);
        setDraft(remote);
        if (!silent) {
          setStatusMessage(`Loaded live v${remote.latestVersionName} (Build ${remote.latestVersionCode}) from Firestore.`);
        }
      } else {
        setBaseline(DEFAULT_REMOTE_CONFIG);
        setDraft(DEFAULT_REMOTE_CONFIG);
        if (!silent) {
          setStatusMessage('No remote document published yet. Showing starter defaults.');
        }
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to fetch remote configuration.');
    } finally {
      setLoadingRemote(false);
    }
  }, []);

  useEffect(() => {
    if (authorized && !autoLoadedRef.current) {
      autoLoadedRef.current = true;
      void handleReloadRemote(true);
    }
    if (!authorized) {
      autoLoadedRef.current = false;
    }
  }, [authorized, handleReloadRemote]);

  const handleCopyAdminUrl = async () => {
    if (typeof window === 'undefined') return;
    const adminUrl = `${window.location.origin}${window.location.pathname}#/admin`;
    try {
      await navigator.clipboard.writeText(adminUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      setStatusMessage(`Admin URL: ${adminUrl}`);
    }
  };

  const handleSignIn = async () => {
    setAuthBusy(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await signInOwnerWithGoogle();
    } catch (err) {
      setErrorMessage(formatFirebaseAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      await signOutFirebase();
      setStatusMessage(null);
      setErrorMessage(null);
    } finally {
      setAuthBusy(false);
    }
  };

  const handleDiscard = () => {
    setDraft(baseline);
    setErrorMessage(null);
    setStatusMessage('Reverted unsaved edits back to the live published config.');
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !authorized) return;

    if (!isValidSemver(draft.latestVersionName)) {
      setActiveTab('release');
      setErrorMessage('Version name must follow semantic versioning such as 1.1.0.');
      return;
    }
    if (!isValidHttpsApkUrl(draft.apkDownloadUrl)) {
      setActiveTab('release');
      setErrorMessage('APK download link must start with https:// (or remain blank).');
      return;
    }
    if (!isValidMediaOrWebUrl(draft.devWebsiteUrl, false)) {
      setActiveTab('developer');
      setErrorMessage('Developer Website URL must start with https:// (or remain blank).');
      return;
    }
    if (
      !isValidMediaOrWebUrl(draft.devAvatarUrl, true) ||
      !isValidMediaOrWebUrl(draft.devBannerUrl, true)
    ) {
      setActiveTab('developer');
      setErrorMessage('Developer avatar and banner URLs must start with https:// or /assets/ (or remain blank).');
      return;
    }

    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const cleanDraft = sanitizeRemoteConfig(draft);
      const saved = await publishPublicAppConfig(cleanDraft, user);
      setBaseline(saved);
      setDraft(saved);
      onConfigPublished(saved);
      setStatusMessage(
        `Published v${saved.latestVersionName} (Build ${saved.latestVersionCode}) live to Verspor clients.`
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to publish update configuration.');
    } finally {
      setSaving(false);
    }
  };

  const safePreviewAvatar =
    draft.devAvatarUrl && isValidMediaOrWebUrl(draft.devAvatarUrl, true) ? draft.devAvatarUrl : '';
  const safePreviewBanner =
    draft.devBannerUrl && isValidMediaOrWebUrl(draft.devBannerUrl, true) ? draft.devBannerUrl : '';

  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';

  return (
    <div className="min-h-screen bg-[#06070c] text-zinc-100">
      {/* Subtle atmospheric mesh glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          background:
            `radial-gradient(circle 680px at 14% 8%, ${accentHex}2a, transparent 68%), radial-gradient(circle 560px at 86% 78%, rgba(16, 185, 129, 0.14), transparent 70%)`,
        }}
      />

      <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-5 pb-28 space-y-5">
        {/* Sticky Glass Header */}
        <header className="vesper-glass sticky top-3 z-30 flex items-center justify-between gap-2 rounded-2xl px-4 sm:px-5 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-white shadow-sm"
              style={{ backgroundColor: accentHex }}
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-display text-sm sm:text-base font-bold tracking-tight whitespace-nowrap">
                  Verspor Hi-Fi
                </span>
                <span className="text-zinc-500 text-xs">/</span>
                <span className="text-xs sm:text-sm font-medium text-zinc-300 truncate">
                  Admin Studio
                </span>
              </div>
              {authorized && (
                <div className="text-[11px] text-zinc-400 truncate hidden sm:block">
                  {isDirty ? 'Unsaved draft changes' : `Live · v${baseline.latestVersionName} (Build ${baseline.latestVersionCode})`}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {authorized && (
              <button
                type="button"
                onClick={() => void handleReloadRemote(false)}
                disabled={loadingRemote}
                title="Reload live Firestore config"
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.05] px-3 text-xs font-medium text-zinc-200 hover:bg-white/[0.1] whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingRemote ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span className="hidden md:inline">Reload</span>
              </button>
            )}
            {user && (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={authBusy}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.05] px-3 text-xs font-medium text-zinc-200 hover:bg-white/[0.1] whitespace-nowrap shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            )}
            <button
              type="button"
              onClick={onExitAdmin}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-white px-3.5 text-xs font-semibold text-slate-900 hover:bg-zinc-200 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Player</span>
            </button>
          </div>
        </header>

        {/* Auth States */}
        {!authReady ? (
          <div className="vesper-glass mx-auto max-w-md rounded-3xl p-8 text-center space-y-3 mt-10">
            <RefreshCw className="h-5 w-5 animate-spin mx-auto text-zinc-400" aria-hidden="true" />
            <div className="text-sm font-medium text-zinc-300">Checking administrator session...</div>
          </div>
        ) : !user ? (
          <div className="vesper-glass mx-auto max-w-lg rounded-3xl p-7 sm:p-9 space-y-6 mt-8">
            <div className="space-y-2.5">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-400">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>Owner Sign-In Required</span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Manage Verspor Releases & Live Settings
              </h1>
              <p className="text-sm text-zinc-400 leading-relaxed">
                Publish Android APK updates, toggle remote features, tune default glass clarity, and
                update your Developer Credit card live. Restricted strictly to{' '}
                <span className="font-mono text-zinc-200 break-all">{APP_OWNER_EMAIL}</span>.
              </p>
            </div>

            {errorMessage && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200 leading-relaxed">
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-red-400" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            )}

            {statusMessage && (
              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200 break-all">
                {statusMessage}
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => void handleSignIn()}
                disabled={authBusy}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl bg-blue-500 px-5 text-sm font-semibold text-white hover:bg-blue-400 transition-colors disabled:opacity-60"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                <span>{authBusy ? 'Opening Google Sign-In...' : 'Continue with Google'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyAdminUrl()}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-2xl border border-white/[0.12] bg-white/[0.04] px-4 text-xs font-medium text-zinc-300 hover:bg-white/[0.08]"
              >
                {copiedUrl ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    <span>Admin link copied — open in Chrome/Safari if popup is blocked</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Copy Admin URL (for external browser)</span>
                  </>
                )}
              </button>
            </div>

            {currentHost && (
              <div className="border-t border-white/[0.08] pt-3 text-[11px] text-zinc-500 flex items-center justify-between gap-2">
                <span>Current host</span>
                <span className="font-mono text-zinc-400 truncate">{currentHost}</span>
              </div>
            )}
          </div>
        ) : !authorized ? (
          <div className="vesper-glass mx-auto max-w-lg rounded-3xl p-7 sm:p-9 space-y-5 mt-8">
            <div className="flex items-center gap-2 text-red-400 text-sm font-semibold">
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
              <span>Unauthorized Account</span>
            </div>
            <p className="text-sm text-zinc-300 leading-relaxed">
              Signed in as <span className="font-mono text-white break-all">{user.email}</span>, which
              does not match the verified owner account (
              <span className="font-mono break-all">{APP_OWNER_EMAIL}</span>).
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={authBusy}
                className="min-h-[44px] rounded-xl bg-white px-4 text-xs font-semibold text-slate-900 hover:bg-zinc-200"
              >
                Sign out and switch account
              </button>
              <button
                type="button"
                onClick={onExitAdmin}
                className="min-h-[44px] rounded-xl border border-white/[0.14] px-4 text-xs font-medium text-zinc-200 hover:bg-white/[0.06]"
              >
                Return to Player
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handlePublish(e)} className="space-y-5">
            {/* KPI Overview Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="vesper-glass rounded-2xl p-4 space-y-1">
                <div className="text-[11px] font-medium text-zinc-400">Live Release</div>
                <div className="font-mono text-lg font-bold tabular-nums text-white">
                  v{draft.latestVersionName}
                </div>
                <div className="text-[11px] text-zinc-500 font-mono">Build {draft.latestVersionCode}</div>
              </div>

              <div className="vesper-glass rounded-2xl p-4 space-y-1">
                <div className="text-[11px] font-medium text-zinc-400">APK Link</div>
                <div
                  className={`text-sm sm:text-base font-bold ${
                    hasValidApkUrl ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {hasValidApkUrl ? 'HTTPS Ready' : draft.apkDownloadUrl.trim() ? 'Invalid URL' : 'Not Set'}
                </div>
                <div className="text-[11px] text-zinc-500">
                  {draft.mandatoryUpdate ? 'Mandatory prompt' : 'Optional update'}
                </div>
              </div>

              <div className="vesper-glass rounded-2xl p-4 space-y-1">
                <div className="text-[11px] font-medium text-zinc-400">Feature Flags</div>
                <div className="font-mono text-lg font-bold tabular-nums text-white">
                  {activeFeatureCount} / {FEATURE_FLAG_ITEMS.length}
                </div>
                <div className="text-[11px] text-zinc-500">Modules enabled</div>
              </div>

              <div className="vesper-glass rounded-2xl p-4 space-y-1">
                <div className="text-[11px] font-medium text-zinc-400">Announcement</div>
                <div
                  className={`text-sm sm:text-base font-bold ${
                    draft.announcementBanner.trim() ? 'text-blue-400' : 'text-zinc-400'
                  }`}
                >
                  {draft.announcementBanner.trim() ? 'Live Banner' : 'Hidden'}
                </div>
                <div className="text-[11px] text-zinc-500 truncate">
                  {draft.updatedAtIso
                    ? `Updated ${new Date(draft.updatedAtIso).toLocaleDateString()}`
                    : 'Draft ready'}
                </div>
              </div>
            </div>

            {statusMessage && (
              <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                <span>{statusMessage}</span>
              </div>
            )}

            {errorMessage && (
              <div className="flex items-center gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200">
                <ShieldAlert className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* Mobile horizontal tabs */}
            <nav
              aria-label="Admin sections"
              className="flex lg:hidden gap-2 overflow-x-auto pb-1 -mx-1 px-1"
            >
              {ADMIN_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    style={active ? { backgroundColor: `${accentHex}28`, borderColor: `${accentHex}66` } : undefined}
                    className={`inline-flex min-h-[42px] shrink-0 items-center gap-2 rounded-2xl border px-3.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'text-white'
                        : 'border-white/[0.09] bg-white/[0.03] text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Desktop Sidebar + Focused Content Area */}
            <div className="grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] gap-5 items-start">
              <aside className="hidden lg:block vesper-glass rounded-3xl p-3 space-y-1.5 sticky top-24">
                {ADMIN_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      style={
                        active
                          ? { backgroundColor: `${accentHex}24`, borderColor: `${accentHex}55` }
                          : undefined
                      }
                      className={`flex w-full items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition-colors ${
                        active
                          ? 'text-white'
                          : 'border-transparent text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100'
                      }`}
                    >
                      <div
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                        style={{
                          backgroundColor: active ? `${accentHex}33` : 'rgba(255,255,255,0.06)',
                          color: active ? '#ffffff' : undefined,
                        }}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold">{tab.label}</div>
                        <div className="text-[11px] text-zinc-500 truncate">{tab.subtitle}</div>
                      </div>
                    </button>
                  );
                })}

                <div className="border-t border-white/[0.08] mt-3 pt-3 px-2.5 space-y-1 text-[11px] text-zinc-500">
                  <div className="font-medium text-zinc-400">Signed in</div>
                  <div className="font-mono break-all text-zinc-300">{user.email}</div>
                  <div className="pt-1 font-mono text-[10px]">Path: /appConfig/public</div>
                </div>
              </aside>

              <div className="min-w-0 space-y-5">
                {/* 1. Release Tab */}
                {activeTab === 'release' && (
                  <section className="vesper-glass rounded-3xl p-5 sm:p-6 space-y-5">
                    <div className="space-y-1">
                      <h2 className="font-display text-xl font-bold text-white">
                        In-App APK Release
                      </h2>
                      <p className="text-xs text-zinc-400">
                        Installed Verspor Android APKs compare their build code against this release
                        and download updates directly from the HTTPS link below.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <label className="space-y-1.5 text-xs">
                        <span className="font-semibold text-zinc-300">Version Name (Semver)</span>
                        <input
                          type="text"
                          required
                          value={draft.latestVersionName}
                          onChange={(e) =>
                            setDraft((d) => ({ ...d, latestVersionName: e.target.value }))
                          }
                          placeholder="1.1.0"
                          className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 font-mono text-sm text-white focus:border-blue-400 focus:outline-none"
                        />
                      </label>

                      <label className="space-y-1.5 text-xs">
                        <span className="font-semibold text-zinc-300">Build Version Code</span>
                        <input
                          type="number"
                          required
                          min={1}
                          max={999999}
                          value={draft.latestVersionCode}
                          onChange={(e) =>
                            setDraft((d) => ({
                              ...d,
                              latestVersionCode: Math.max(
                                1,
                                Number.parseInt(e.target.value || '1', 10) || 1
                              ),
                            }))
                          }
                          className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 font-mono text-sm tabular-nums text-white focus:border-blue-400 focus:outline-none"
                        />
                      </label>
                    </div>

                    <label className="block space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-zinc-300">Direct HTTPS APK URL</span>
                        {hasValidApkUrl && (
                          <a
                            href={draft.apkDownloadUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-400 hover:underline"
                          >
                            <span>Test link</span>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                      <input
                        type="url"
                        value={draft.apkDownloadUrl}
                        onChange={(e) =>
                          setDraft((d) => ({ ...d, apkDownloadUrl: e.target.value }))
                        }
                        placeholder="https://github.com/yourname/vesper/releases/download/v1.1.0/vesper.apk"
                        className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 font-mono text-xs text-white placeholder:text-zinc-500 focus:border-blue-400 focus:outline-none"
                      />
                    </label>

                    <label className="block space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-zinc-300">Release Notes</span>
                        <span className="text-[11px] text-zinc-500 font-mono">
                          {draft.releaseNotes.length} / 2000
                        </span>
                      </div>
                      <textarea
                        rows={5}
                        maxLength={2000}
                        value={draft.releaseNotes}
                        onChange={(e) => setDraft((d) => ({ ...d, releaseNotes: e.target.value }))}
                        placeholder="Optical liquid glass buttons, Skip Dead Air silence trimmer, 20s Ear Balance Test, and upgraded ambient soundscapes."
                        className="w-full rounded-2xl border border-white/[0.12] bg-white/[0.05] p-3.5 text-sm text-white placeholder:text-zinc-500 focus:border-blue-400 focus:outline-none"
                      />
                    </label>

                    <div className="flex items-center justify-between gap-4 border-t border-white/[0.08] pt-4">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white">
                          Require mandatory update
                        </div>
                        <div className="text-xs text-zinc-400">
                          Prompt users immediately when their installed build code is lower.
                        </div>
                      </div>
                      <AdminSwitch
                        checked={draft.mandatoryUpdate}
                        label="Require mandatory update"
                        onToggle={() =>
                          setDraft((d) => ({ ...d, mandatoryUpdate: !d.mandatoryUpdate }))
                        }
                      />
                    </div>
                  </section>
                )}

                {/* 2. Features & Announcement Tab */}
                {activeTab === 'features' && (
                  <div className="space-y-5">
                    <section className="vesper-glass rounded-3xl p-5 sm:p-6 space-y-4">
                      <div className="space-y-1">
                        <h2 className="font-display text-xl font-bold text-white">
                          Remote Feature Toggles
                        </h2>
                        <p className="text-xs text-zinc-400">
                          Enable or disable major modules across active clients without shipping a new APK.
                        </p>
                      </div>

                      <div className="divide-y divide-white/[0.07]">
                        {FEATURE_FLAG_ITEMS.map((item) => {
                          const active = draft[item.key];
                          return (
                            <div
                              key={item.key}
                              className="flex items-center justify-between gap-4 py-4 first:pt-1 last:pb-1"
                            >
                              <div className="min-w-0">
                                <div className="text-sm font-semibold text-zinc-100">
                                  {item.label}
                                </div>
                                <div className="text-xs text-zinc-400">{item.note}</div>
                              </div>
                              <AdminSwitch
                                checked={active}
                                label={item.label}
                                onToggle={() =>
                                  setDraft((d) => ({ ...d, [item.key]: !active }))
                                }
                              />
                            </div>
                          );
                        })}
                      </div>
                    </section>

                    <section className="vesper-glass rounded-3xl p-5 sm:p-6 space-y-4">
                      <div className="space-y-1">
                        <h2 className="font-display text-lg font-bold text-white">
                          Live Announcement Banner
                        </h2>
                        <p className="text-xs text-zinc-400">
                          Leave empty to hide the notice bar on users’ Home screen.
                        </p>
                      </div>

                      <input
                        type="text"
                        maxLength={280}
                        value={draft.announcementBanner}
                        onChange={(e) =>
                          setDraft((d) => ({ ...d, announcementBanner: e.target.value }))
                        }
                        placeholder="e.g. New v1.1 APK is live with Ear Balance Calibration!"
                        className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 text-sm text-white placeholder:text-zinc-500 focus:border-blue-400 focus:outline-none"
                      />

                      {draft.announcementBanner.trim() && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-medium text-zinc-500">Live Preview</div>
                          <div
                            className="flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-xs text-white"
                            style={{
                              backgroundColor: `${accentHex}1f`,
                              borderColor: `${accentHex}4d`,
                            }}
                          >
                            <Megaphone className="h-4 w-4 shrink-0" style={{ color: accentHex }} aria-hidden="true" />
                            <span>{draft.announcementBanner.trim()}</span>
                          </div>
                        </div>
                      )}
                    </section>
                  </div>
                )}

                {/* 3. Appearance Tab */}
                {activeTab === 'appearance' && (
                  <section className="vesper-glass rounded-3xl p-5 sm:p-6 space-y-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="space-y-1">
                        <h2 className="font-display text-xl font-bold text-white">
                          Default Glass & Theme Tuning
                        </h2>
                        <p className="text-xs text-zinc-400">
                          Applied to fresh installs or previewed immediately in this browser.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onApplyDefaultsLocally(draft);
                          setStatusMessage('Applied these visual defaults to your local browser preview.');
                        }}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/[0.14] bg-white/[0.06] px-3.5 text-xs font-semibold text-zinc-100 hover:bg-white/[0.12] whitespace-nowrap shrink-0"
                      >
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Apply Locally</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                      <div className="space-y-4">
                        <div className="space-y-2">
                          <div className="text-xs font-semibold text-zinc-300">Default Theme Mode</div>
                          <div className="grid grid-cols-2 gap-2">
                            {(['amoled', 'dark', 'light', 'system'] as ThemeMode[]).map((mode) => {
                              const active = draft.defaultThemeMode === mode;
                              return (
                                <button
                                  key={mode}
                                  type="button"
                                  onClick={() => setDraft((d) => ({ ...d, defaultThemeMode: mode }))}
                                  style={
                                    active
                                      ? { backgroundColor: `${accentHex}2a`, borderColor: accentHex }
                                      : undefined
                                  }
                                  className={`min-h-[42px] rounded-xl border px-3 text-xs font-semibold capitalize transition-colors ${
                                    active
                                      ? 'text-white'
                                      : 'border-white/[0.1] bg-white/[0.03] text-zinc-400 hover:text-zinc-200'
                                  }`}
                                >
                                  {mode === 'amoled' ? 'AMOLED Black' : mode}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="space-y-2">
                          <div className="text-xs font-semibold text-zinc-300">Default App Style</div>
                          <div className="grid grid-cols-2 gap-2">
                            {(
                              [
                                { id: 'mornye', label: 'Liquid Glass' },
                                { id: 'material', label: 'Material You' },
                              ] as { id: AppStyle; label: string }[]
                            ).map((style) => {
                              const active = draft.defaultAppStyle === style.id;
                              return (
                                <button
                                  key={style.id}
                                  type="button"
                                  onClick={() =>
                                    setDraft((d) => ({ ...d, defaultAppStyle: style.id }))
                                  }
                                  style={
                                    active
                                      ? { backgroundColor: `${accentHex}2a`, borderColor: accentHex }
                                      : undefined
                                  }
                                  className={`min-h-[42px] rounded-xl border px-3 text-xs font-semibold transition-colors ${
                                    active
                                      ? 'text-white'
                                      : 'border-white/[0.1] bg-white/[0.03] text-zinc-400 hover:text-zinc-200'
                                  }`}
                                >
                                  {style.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-zinc-300">Default Glass Clarity</span>
                            <span className="font-mono font-bold tabular-nums text-white">
                              {draft.defaultGlassClarityPct}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={2}
                            value={draft.defaultGlassClarityPct}
                            onChange={(e) =>
                              setDraft((d) => ({
                                ...d,
                                defaultGlassClarityPct: Number(e.target.value),
                              }))
                            }
                            className="vesper-slider w-full"
                          />
                        </div>

                        <div className="space-y-2">
                          <div className="text-xs font-semibold text-zinc-300">Default Accent Color</div>
                          <div className="flex flex-wrap items-center gap-2.5">
                            {ACCENT_PRESETS.slice(0, 7).map((preset) => {
                              const active = accentHex.toLowerCase() === preset.hex.toLowerCase();
                              return (
                                <button
                                  key={preset.hex}
                                  type="button"
                                  aria-label={`Select ${preset.name}`}
                                  onClick={() =>
                                    setDraft((d) => ({ ...d, defaultAccentColor: preset.hex }))
                                  }
                                  className={`h-8 w-8 rounded-full border-2 transition-transform ${
                                    active
                                      ? 'border-white scale-110'
                                      : 'border-transparent opacity-80 hover:opacity-100'
                                  }`}
                                  style={{ backgroundColor: preset.hex }}
                                />
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      {/* Live Appearance Preview Card */}
                      <div
                        className="relative overflow-hidden rounded-3xl p-5 flex flex-col justify-between min-h-[220px] border border-white/[0.12]"
                        style={{
                          background: `linear-gradient(135deg, ${accentHex}44 0%, #0b0d14 60%, #064e3b44 100%)`,
                        }}
                      >
                        <div className="flex items-center justify-between text-[11px] font-medium text-white/80">
                          <span>Glass Preview</span>
                          <span className="font-mono">{draft.defaultThemeMode.toUpperCase()}</span>
                        </div>
                        <div
                          className="rounded-2xl border border-white/[0.22] p-4 space-y-2"
                          style={{
                            backdropFilter: `blur(${Math.round(8 + (100 - draft.defaultGlassClarityPct) * 0.24)}px) saturate(145%)`,
                            backgroundColor: `rgba(255,255,255,${(0.05 + (100 - draft.defaultGlassClarityPct) * 0.0014).toFixed(3)})`,
                          }}
                        >
                          <div className="text-sm font-bold text-white">Verspor Hi-Fi</div>
                          <div className="text-xs text-white/75">
                            {draft.defaultAppStyle === 'material' ? 'Material You' : 'Liquid Glass'} · Clarity{' '}
                            {draft.defaultGlassClarityPct}%
                          </div>
                          <div
                            className="inline-flex rounded-full px-3 py-1 text-[11px] font-semibold text-white"
                            style={{ backgroundColor: accentHex }}
                          >
                            Accent Sample
                          </div>
                        </div>
                      </div>
                    </div>
                  </section>
                )}

                {/* 4. Developer Credit Tab */}
                {activeTab === 'developer' && (
                  <div className="space-y-5" data-testid="admin-developer-credit-section">
                    {/* Live Preview Banner */}
                    <section className="vesper-glass overflow-hidden rounded-3xl">
                      <div
                        className="h-24 w-full relative overflow-hidden"
                        style={{
                          background: `linear-gradient(125deg, ${accentHex}55, #111827 65%, #065f4655)`,
                        }}
                      >
                        {safePreviewBanner && (
                          <img
                            src={safePreviewBanner}
                            alt=""
                            className="h-full w-full object-cover"
                          />
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/75 to-transparent" />
                      </div>
                      <div className="px-5 pb-5 -mt-8 relative flex flex-wrap items-end justify-between gap-4">
                        <div className="flex items-end gap-3.5 min-w-0">
                          <div className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl border-2 border-white/25 bg-zinc-900 flex items-center justify-center text-lg font-bold text-white">
                            {safePreviewAvatar ? (
                              <img
                                src={safePreviewAvatar}
                                alt={draft.devName}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              (draft.devName || 'S').slice(0, 2).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0 pb-0.5">
                            <div className="text-base font-bold text-white truncate">
                              {draft.devName || 'Developer Name'}
                            </div>
                            <div className="text-xs text-zinc-300 truncate">
                              {draft.devRole || 'Creator'} · {draft.devStudio || 'Studio'}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setDraft((d) => ({
                              ...d,
                              devName: DEFAULT_REMOTE_CONFIG.devName,
                              devRole: DEFAULT_REMOTE_CONFIG.devRole,
                              devStudio: DEFAULT_REMOTE_CONFIG.devStudio,
                              devBio: DEFAULT_REMOTE_CONFIG.devBio,
                              devAvatarUrl: DEFAULT_REMOTE_CONFIG.devAvatarUrl,
                              devBannerUrl: DEFAULT_REMOTE_CONFIG.devBannerUrl,
                              devWebsiteUrl: DEFAULT_REMOTE_CONFIG.devWebsiteUrl,
                              devInstagram: DEFAULT_REMOTE_CONFIG.devInstagram,
                              devFacebook: DEFAULT_REMOTE_CONFIG.devFacebook,
                              devGithub: DEFAULT_REMOTE_CONFIG.devGithub,
                              devEmail: DEFAULT_REMOTE_CONFIG.devEmail,
                              devFooterLabel: DEFAULT_REMOTE_CONFIG.devFooterLabel,
                            }))
                          }
                          className="min-h-[36px] rounded-xl border border-white/[0.14] bg-black/40 px-3 text-xs font-medium text-zinc-200 hover:bg-white/[0.1] whitespace-nowrap shrink-0"
                        >
                          Restore S-71 Defaults
                        </button>
                      </div>
                    </section>

                    {/* Identity & Media Form */}
                    <section className="vesper-glass rounded-3xl p-5 sm:p-6 space-y-5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <label className="space-y-1.5 text-xs">
                          <span className="font-semibold text-zinc-300">Developer Name</span>
                          <input
                            type="text"
                            maxLength={80}
                            required
                            value={draft.devName}
                            onChange={(e) => setDraft((d) => ({ ...d, devName: e.target.value }))}
                            className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 text-sm text-white focus:border-blue-400 focus:outline-none"
                          />
                        </label>

                        <label className="space-y-1.5 text-xs">
                          <span className="font-semibold text-zinc-300">Role / Title</span>
                          <input
                            type="text"
                            maxLength={80}
                            value={draft.devRole}
                            onChange={(e) => setDraft((d) => ({ ...d, devRole: e.target.value }))}
                            className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 text-sm text-white focus:border-blue-400 focus:outline-none"
                          />
                        </label>

                        <label className="space-y-1.5 text-xs">
                          <span className="font-semibold text-zinc-300">Studio Name</span>
                          <input
                            type="text"
                            maxLength={80}
                            value={draft.devStudio}
                            onChange={(e) => setDraft((d) => ({ ...d, devStudio: e.target.value }))}
                            className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 text-sm text-white focus:border-blue-400 focus:outline-none"
                          />
                        </label>

                        <label className="space-y-1.5 text-xs">
                          <span className="font-semibold text-zinc-300">Footer Label</span>
                          <input
                            type="text"
                            maxLength={80}
                            value={draft.devFooterLabel}
                            onChange={(e) =>
                              setDraft((d) => ({ ...d, devFooterLabel: e.target.value }))
                            }
                            className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 text-sm text-white focus:border-blue-400 focus:outline-none"
                          />
                        </label>
                      </div>

                      <label className="block space-y-1.5 text-xs">
                        <span className="font-semibold text-zinc-300">Developer Bio</span>
                        <textarea
                          rows={2}
                          maxLength={400}
                          value={draft.devBio}
                          onChange={(e) => setDraft((d) => ({ ...d, devBio: e.target.value }))}
                          className="w-full rounded-xl border border-white/[0.12] bg-white/[0.05] p-3 text-sm text-white focus:border-blue-400 focus:outline-none"
                        />
                      </label>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/[0.08]">
                        <label className="space-y-1.5 text-xs">
                          <span className="font-semibold text-zinc-300">Avatar URL (HTTPS / /assets/)</span>
                          <input
                            type="text"
                            maxLength={1024}
                            value={draft.devAvatarUrl}
                            onChange={(e) =>
                              setDraft((d) => ({ ...d, devAvatarUrl: e.target.value }))
                            }
                            placeholder="https://... or /assets/..."
                            className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 font-mono text-xs text-white focus:border-blue-400 focus:outline-none"
                          />
                        </label>

                        <label className="space-y-1.5 text-xs">
                          <span className="font-semibold text-zinc-300">Banner URL (HTTPS / /assets/)</span>
                          <input
                            type="text"
                            maxLength={1024}
                            value={draft.devBannerUrl}
                            onChange={(e) =>
                              setDraft((d) => ({ ...d, devBannerUrl: e.target.value }))
                            }
                            placeholder="https://... or /assets/..."
                            className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 font-mono text-xs text-white focus:border-blue-400 focus:outline-none"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/[0.08]">
                        <label className="space-y-1.5 text-xs sm:col-span-2">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-300">
                            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Website URL (HTTPS)</span>
                          </span>
                          <input
                            type="url"
                            maxLength={1024}
                            value={draft.devWebsiteUrl}
                            onChange={(e) =>
                              setDraft((d) => ({ ...d, devWebsiteUrl: e.target.value }))
                            }
                            placeholder="https://mdsakibul863.github.io"
                            className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 font-mono text-xs text-white focus:border-blue-400 focus:outline-none"
                          />
                        </label>

                        <label className="space-y-1.5 text-xs">
                          <span className="font-semibold text-zinc-300">Instagram Handle</span>
                          <input
                            type="text"
                            maxLength={120}
                            value={draft.devInstagram}
                            onChange={(e) =>
                              setDraft((d) => ({ ...d, devInstagram: e.target.value }))
                            }
                            className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 font-mono text-xs text-white focus:border-blue-400 focus:outline-none"
                          />
                        </label>

                        <label className="space-y-1.5 text-xs">
                          <span className="font-semibold text-zinc-300">Facebook Handle</span>
                          <input
                            type="text"
                            maxLength={120}
                            value={draft.devFacebook}
                            onChange={(e) =>
                              setDraft((d) => ({ ...d, devFacebook: e.target.value }))
                            }
                            className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 font-mono text-xs text-white focus:border-blue-400 focus:outline-none"
                          />
                        </label>

                        <label className="space-y-1.5 text-xs">
                          <span className="font-semibold text-zinc-300">GitHub Handle</span>
                          <input
                            type="text"
                            maxLength={120}
                            value={draft.devGithub}
                            onChange={(e) =>
                              setDraft((d) => ({ ...d, devGithub: e.target.value }))
                            }
                            className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 font-mono text-xs text-white focus:border-blue-400 focus:outline-none"
                          />
                        </label>

                        <label className="space-y-1.5 text-xs">
                          <span className="font-semibold text-zinc-300">Contact Email</span>
                          <input
                            type="email"
                            maxLength={160}
                            value={draft.devEmail}
                            onChange={(e) =>
                              setDraft((d) => ({ ...d, devEmail: e.target.value }))
                            }
                            className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.05] px-3.5 font-mono text-xs text-white focus:border-blue-400 focus:outline-none"
                          />
                        </label>
                      </div>
                    </section>
                  </div>
                )}
              </div>
            </div>

            {/* Sticky Bottom Publish Bar */}
            <div className="fixed bottom-4 inset-x-4 z-30 mx-auto max-w-6xl">
              <div className="vesper-glass flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 sm:px-5 py-3 shadow-2xl">
                <div className="text-xs flex items-center gap-2 min-w-0">
                  <span
                    className={`h-2 w-2 rounded-full shrink-0 ${
                      isDirty ? 'bg-amber-400' : 'bg-emerald-400'
                    }`}
                  />
                  <span className={isDirty ? 'text-amber-200 font-medium' : 'text-zinc-300'}>
                    {isDirty
                      ? 'Unsaved edits — publish to sync all users'
                      : 'Synced live with /appConfig/public'}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {isDirty && (
                    <button
                      type="button"
                      onClick={handleDiscard}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/[0.14] px-3.5 text-xs font-semibold text-zinc-200 hover:bg-white/[0.08]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Discard</span>
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-blue-500 px-5 text-xs sm:text-sm font-semibold text-white hover:bg-blue-400 transition-colors disabled:opacity-60 whitespace-nowrap"
                  >
                    <UploadCloud className="h-4 w-4" aria-hidden="true" />
                    <span>{saving ? 'Publishing...' : 'Publish Live'}</span>
                  </button>
                </div>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
