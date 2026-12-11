import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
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

export function AdminConsoleView({
  initialConfig,
  onConfigPublished,
  onApplyDefaultsLocally,
  onExitAdmin,
}: AdminConsoleViewProps) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [draft, setDraft] = useState<AppRemoteConfig>(initialConfig);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [saving, setSaving] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribeFirebaseAuth((nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    setDraft(initialConfig);
  }, [initialConfig]);

  const authorized = isOwnerAdminEmail(user?.email, user?.emailVerified);

  const handleReloadRemote = async () => {
    setLoadingRemote(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const remote = await fetchPublicAppConfig();
      if (remote) {
        setDraft(remote);
        setStatusMessage('Loaded latest published configuration from Firestore.');
      } else {
        setDraft(DEFAULT_REMOTE_CONFIG);
        setStatusMessage('No remote document published yet. Showing starter defaults.');
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to fetch remote configuration.');
    } finally {
      setLoadingRemote(false);
    }
  };

  const handleSignIn = async () => {
    setAuthBusy(true);
    setErrorMessage(null);
    try {
      await signInOwnerWithGoogle();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Google Sign-In was cancelled or blocked.');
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

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !authorized) return;

    if (!isValidSemver(draft.latestVersionName)) {
      setErrorMessage('Version name must follow semantic versioning such as 1.1.0.');
      return;
    }
    if (!isValidHttpsApkUrl(draft.apkDownloadUrl)) {
      setErrorMessage('APK download link must start with https:// (or remain blank).');
      return;
    }
    if (!isValidMediaOrWebUrl(draft.devWebsiteUrl, false)) {
      setErrorMessage('Developer Website URL must start with https:// (or remain blank).');
      return;
    }
    if (
      !isValidMediaOrWebUrl(draft.devAvatarUrl, true) ||
      !isValidMediaOrWebUrl(draft.devBannerUrl, true)
    ) {
      setErrorMessage('Developer avatar and banner URLs must start with https:// or /assets/ (or remain blank).');
      return;
    }

    setSaving(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const cleanDraft = sanitizeRemoteConfig(draft);
      const saved = await publishPublicAppConfig(cleanDraft, user);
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

  return (
    <div className="min-h-screen bg-[#07080d] text-zinc-100">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          background:
            'radial-gradient(circle 680px at 15% 10%, rgba(59, 130, 246, 0.16), transparent 70%), radial-gradient(circle 540px at 88% 82%, rgba(20, 184, 166, 0.12), transparent 70%)',
        }}
      />

      <div className="relative z-10 mx-auto max-w-5xl px-4 sm:px-8 py-6 space-y-6">
        {/* Top Bar Contract: Brand | Navigation Context | Primary Action */}
        <header className="vesper-glass flex items-center justify-between gap-2 rounded-2xl px-4 sm:px-5 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-display text-base sm:text-lg font-bold tracking-tight whitespace-nowrap shrink-0">
              Verspor Hi-Fi
            </span>
            <span className="text-zinc-600 shrink-0" aria-hidden="true">
              /
            </span>
            <span className="text-xs sm:text-sm font-medium text-zinc-300 truncate">
              Admin
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {user && (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={authBusy}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 hover:bg-white/[0.08] whitespace-nowrap shrink-0"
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

        {!authReady ? (
          <div className="vesper-glass rounded-3xl p-8 text-center text-sm text-zinc-400">
            Checking administrator session...
          </div>
        ) : !user ? (
          <div className="vesper-glass mx-auto max-w-lg rounded-3xl p-8 space-y-5">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-blue-400 text-xs font-semibold">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>Owner Authentication Required</span>
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-white">
                Sign in to manage Verspor updates
              </h1>
              <p className="text-sm text-zinc-400 leading-relaxed">
                This console publishes live Android APK updates, remote feature flags, and default
                appearance settings. Access is restricted strictly to{' '}
                <span className="font-mono text-zinc-200">{APP_OWNER_EMAIL}</span>.
              </p>
            </div>

            {errorMessage && (
              <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
                {errorMessage}
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleSignIn()}
              disabled={authBusy}
              className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-2xl bg-blue-500 px-5 text-sm font-semibold text-white hover:bg-blue-400 transition-colors disabled:opacity-60"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>{authBusy ? 'Signing in...' : 'Continue with Google'}</span>
            </button>
          </div>
        ) : !authorized ? (
          <div className="vesper-glass mx-auto max-w-lg rounded-3xl p-8 space-y-4">
            <div className="flex items-center gap-2 text-red-400 text-sm font-semibold">
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
              <span>Unauthorized Account</span>
            </div>
            <p className="text-sm text-zinc-300 leading-relaxed">
              Signed in as <span className="font-mono text-white">{user.email}</span>, which does not
              match the authorized owner account (<span className="font-mono">{APP_OWNER_EMAIL}</span>).
            </p>
            <div className="flex flex-wrap gap-3 pt-2">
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
          <form onSubmit={(e) => void handlePublish(e)} className="space-y-6">
            {/* Summary Strip */}
            <div className="flex flex-wrap items-center justify-between gap-4 px-1">
              <div className="space-y-0.5">
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  App Release & Feature Control
                </h1>
                <p className="text-xs text-zinc-400">
                  Signed in as <span className="font-mono text-zinc-200">{user.email}</span>
                  {draft.updatedAtIso
                    ? ` · Last published ${new Date(draft.updatedAtIso).toLocaleString()}`
                    : ' · Ready to publish initial remote config'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleReloadRemote()}
                disabled={loadingRemote}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.08] whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingRemote ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>Reload Live Doc</span>
              </button>
            </div>

            {statusMessage && (
              <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{statusMessage}</span>
              </div>
            )}

            {errorMessage && (
              <div className="flex items-center gap-2 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-300">
                <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              {/* 1. APK Release Card */}
              <section className="vesper-glass rounded-3xl p-6 space-y-5">
                <div className="space-y-1">
                  <h2 className="font-display text-lg font-semibold text-white">
                    In-App APK Release
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Installed Verspor APKs compare their build code against this release and download directly.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <label className="space-y-1.5 text-xs">
                    <span className="font-medium text-zinc-300">Version Name</span>
                    <input
                      type="text"
                      required
                      value={draft.latestVersionName}
                      onChange={(e) => setDraft((d) => ({ ...d, latestVersionName: e.target.value }))}
                      placeholder="1.1.0"
                      className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 font-mono text-sm text-white focus:border-blue-400 focus:outline-none"
                    />
                  </label>

                  <label className="space-y-1.5 text-xs">
                    <span className="font-medium text-zinc-300">Build Version Code</span>
                    <input
                      type="number"
                      required
                      min={1}
                      max={999999}
                      value={draft.latestVersionCode}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          latestVersionCode: Math.max(1, Number.parseInt(e.target.value || '1', 10) || 1),
                        }))
                      }
                      className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 font-mono text-sm tabular-nums text-white focus:border-blue-400 focus:outline-none"
                    />
                  </label>
                </div>

                <label className="block space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-zinc-300">Direct HTTPS APK URL</span>
                    {draft.apkDownloadUrl && isValidHttpsApkUrl(draft.apkDownloadUrl) && (
                      <a
                        href={draft.apkDownloadUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-blue-400 hover:underline"
                      >
                        <span>Test link</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                  <input
                    type="url"
                    value={draft.apkDownloadUrl}
                    onChange={(e) => setDraft((d) => ({ ...d, apkDownloadUrl: e.target.value }))}
                    placeholder="https://github.com/yourname/vesper/releases/download/v1.1.0/vesper.apk"
                    className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 font-mono text-xs text-white placeholder:text-zinc-500 focus:border-blue-400 focus:outline-none"
                  />
                </label>

                <label className="block space-y-1.5 text-xs">
                  <span className="font-medium text-zinc-300">Release Notes</span>
                  <textarea
                    rows={4}
                    maxLength={2000}
                    value={draft.releaseNotes}
                    onChange={(e) => setDraft((d) => ({ ...d, releaseNotes: e.target.value }))}
                    placeholder="Crystal-clear frosted glass, faster USB DAC volume lock, and bug fixes."
                    className="w-full rounded-xl border border-white/[0.12] bg-white/[0.04] p-3.5 text-sm text-white placeholder:text-zinc-500 focus:border-blue-400 focus:outline-none"
                  />
                </label>

                <div className="flex items-center justify-between gap-3 border-t border-white/[0.08] pt-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-zinc-100">Require mandatory update</div>
                    <div className="text-xs text-zinc-400">
                      Prompt users immediately when an update with a higher build code is available.
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draft.mandatoryUpdate}
                    aria-label="Require mandatory update"
                    onClick={() => setDraft((d) => ({ ...d, mandatoryUpdate: !d.mandatoryUpdate }))}
                    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                      draft.mandatoryUpdate ? 'bg-emerald-500' : 'bg-zinc-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-6 w-6 rounded-full bg-white shadow transition-transform ${
                        draft.mandatoryUpdate ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </section>

              {/* 2. Live Features & Default Appearance */}
              <div className="space-y-6">
                <section className="vesper-glass rounded-3xl p-6 space-y-4">
                  <div className="space-y-1">
                    <h2 className="font-display text-lg font-semibold text-white">
                      Remote Feature Toggles
                    </h2>
                    <p className="text-xs text-zinc-400">
                      Enable or disable modules across active web and Android clients without rebuilding.
                    </p>
                  </div>

                  <div className="divide-y divide-white/[0.07]">
                    {(
                      [
                        {
                          key: 'enableOnlineLyrics',
                          label: 'Online Synced Lyrics Lookup',
                          note: 'Fetch LRCLIB synced lyrics when local tags have none.',
                        },
                        {
                          key: 'enableUsbDacMode',
                          label: 'USB DAC & Hardware Volume',
                          note: 'Expose USB OTG DAC exclusive routing and 100-step dB volume.',
                        },
                        {
                          key: 'enableEqualizer',
                          label: '10-Band EQ, PEQ & MSEB',
                          note: 'Show DSP equalizer and audiophile sound sculpting workspace.',
                        },
                        {
                          key: 'enableUpdatePrompt',
                          label: 'In-App Update Banner & Check',
                          note: 'Notify clients when a newer build is published above.',
                        },
                      ] as const
                    ).map((item) => {
                      const active = draft[item.key];
                      return (
                        <div key={item.key} className="flex items-center justify-between gap-3 py-3.5 first:pt-1 last:pb-1">
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-zinc-100">{item.label}</div>
                            <div className="text-xs text-zinc-400">{item.note}</div>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={active}
                            aria-label={item.label}
                            onClick={() => setDraft((d) => ({ ...d, [item.key]: !active }))}
                            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                              active ? 'bg-emerald-500' : 'bg-zinc-700'
                            }`}
                          >
                            <span
                              className={`inline-block h-6 w-6 rounded-full bg-white shadow transition-transform ${
                                active ? 'translate-x-5' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  <label className="block space-y-1.5 border-t border-white/[0.08] pt-4 text-xs">
                    <span className="font-medium text-zinc-300">Live Announcement Banner (optional)</span>
                    <input
                      type="text"
                      maxLength={280}
                      value={draft.announcementBanner}
                      onChange={(e) => setDraft((d) => ({ ...d, announcementBanner: e.target.value }))}
                      placeholder="Leave blank to hide notice banner on Home & Settings."
                      className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 text-sm text-white placeholder:text-zinc-500 focus:border-blue-400 focus:outline-none"
                    />
                  </label>
                </section>

                <section className="vesper-glass rounded-3xl p-6 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-lg font-semibold text-white">
                        Default Glass & Theme Tuning
                      </h2>
                      <p className="text-xs text-zinc-400">
                        Remote defaults pushed to fresh sessions or applied locally right away.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onApplyDefaultsLocally(draft);
                        setStatusMessage('Applied these visual defaults to your current browser preview.');
                      }}
                      className="min-h-[36px] rounded-xl border border-white/[0.14] px-3 text-xs font-medium text-zinc-200 hover:bg-white/[0.08] whitespace-nowrap shrink-0"
                    >
                      Apply Locally
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <label className="space-y-1.5 text-xs">
                      <span className="font-medium text-zinc-300">Default Theme Mode</span>
                      <select
                        value={draft.defaultThemeMode}
                        onChange={(e) =>
                          setDraft((d) => ({ ...d, defaultThemeMode: e.target.value as ThemeMode }))
                        }
                        className="h-11 w-full rounded-xl border border-white/[0.12] bg-[#10121a] px-3 text-sm text-white"
                      >
                        <option value="amoled">AMOLED</option>
                        <option value="dark">Dark</option>
                        <option value="light">Light</option>
                        <option value="system">System</option>
                      </select>
                    </label>

                    <label className="space-y-1.5 text-xs">
                      <span className="font-medium text-zinc-300">Default App Style</span>
                      <select
                        value={draft.defaultAppStyle}
                        onChange={(e) =>
                          setDraft((d) => ({ ...d, defaultAppStyle: e.target.value as AppStyle }))
                        }
                        className="h-11 w-full rounded-xl border border-white/[0.12] bg-[#10121a] px-3 text-sm text-white"
                      >
                        <option value="mornye">Verspor Glass</option>
                        <option value="material">Material You</option>
                      </select>
                    </label>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-zinc-300">Default Glass Clarity</span>
                      <span className="font-mono tabular-nums text-zinc-200">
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
                        setDraft((d) => ({ ...d, defaultGlassClarityPct: Number(e.target.value) }))
                      }
                      className="vesper-slider w-full"
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    {ACCENT_PRESETS.slice(0, 7).map((preset) => {
                      const active =
                        draft.defaultAccentColor.toLowerCase() === preset.hex.toLowerCase();
                      return (
                        <button
                          key={preset.hex}
                          type="button"
                          aria-label={`Select ${preset.name}`}
                          onClick={() => setDraft((d) => ({ ...d, defaultAccentColor: preset.hex }))}
                          className={`h-8 w-8 rounded-full border-2 transition-transform ${
                            active ? 'border-white scale-110' : 'border-transparent opacity-80 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: preset.hex }}
                        />
                      );
                    })}
                  </div>
                </section>
              </div>
            </div>

            {/* 3. Developer Credit & S-71 Studio Card Editor */}
            <section
              data-testid="admin-developer-credit-section"
              className="vesper-glass rounded-3xl p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="font-display text-lg font-semibold text-white">
                    Developer Credit & Studio Card
                  </h2>
                  <p className="text-xs text-zinc-400">
                    All fields below sync live to Settings → Developer Credit and stay cached offline on user devices.
                  </p>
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
                  className="min-h-[36px] rounded-xl border border-white/[0.14] px-3 text-xs font-medium text-zinc-200 hover:bg-white/[0.08] whitespace-nowrap shrink-0"
                >
                  Restore S-71 Defaults
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <label className="space-y-1.5 text-xs">
                  <span className="font-medium text-zinc-300">Developer Name</span>
                  <input
                    type="text"
                    maxLength={80}
                    required
                    value={draft.devName}
                    onChange={(e) => setDraft((d) => ({ ...d, devName: e.target.value }))}
                    className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 text-sm text-white focus:border-blue-400 focus:outline-none"
                  />
                </label>

                <label className="space-y-1.5 text-xs">
                  <span className="font-medium text-zinc-300">Role / Title</span>
                  <input
                    type="text"
                    maxLength={80}
                    value={draft.devRole}
                    onChange={(e) => setDraft((d) => ({ ...d, devRole: e.target.value }))}
                    className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 text-sm text-white focus:border-blue-400 focus:outline-none"
                  />
                </label>

                <label className="space-y-1.5 text-xs">
                  <span className="font-medium text-zinc-300">Studio Name</span>
                  <input
                    type="text"
                    maxLength={80}
                    value={draft.devStudio}
                    onChange={(e) => setDraft((d) => ({ ...d, devStudio: e.target.value }))}
                    className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 text-sm text-white focus:border-blue-400 focus:outline-none"
                  />
                </label>

                <label className="space-y-1.5 text-xs">
                  <span className="font-medium text-zinc-300">Footer Label</span>
                  <input
                    type="text"
                    maxLength={80}
                    value={draft.devFooterLabel}
                    onChange={(e) => setDraft((d) => ({ ...d, devFooterLabel: e.target.value }))}
                    className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 text-sm text-white focus:border-blue-400 focus:outline-none"
                  />
                </label>
              </div>

              <label className="block space-y-1.5 text-xs">
                <span className="font-medium text-zinc-300">Developer Bio</span>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={draft.devBio}
                  onChange={(e) => setDraft((d) => ({ ...d, devBio: e.target.value }))}
                  className="w-full rounded-xl border border-white/[0.12] bg-white/[0.04] p-3 text-sm text-white placeholder:text-zinc-500 focus:border-blue-400 focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <label className="space-y-1.5 text-xs">
                  <span className="font-medium text-zinc-300">Profile Avatar URL (HTTPS or blank for default)</span>
                  <input
                    type="text"
                    maxLength={1024}
                    value={draft.devAvatarUrl}
                    onChange={(e) => setDraft((d) => ({ ...d, devAvatarUrl: e.target.value }))}
                    placeholder="https://... or /assets/..."
                    className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 font-mono text-xs text-white placeholder:text-zinc-500 focus:border-blue-400 focus:outline-none"
                  />
                </label>

                <label className="space-y-1.5 text-xs">
                  <span className="font-medium text-zinc-300">Banner Photo URL (HTTPS or blank for gradient)</span>
                  <input
                    type="text"
                    maxLength={1024}
                    value={draft.devBannerUrl}
                    onChange={(e) => setDraft((d) => ({ ...d, devBannerUrl: e.target.value }))}
                    placeholder="https://... or /assets/..."
                    className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 font-mono text-xs text-white placeholder:text-zinc-500 focus:border-blue-400 focus:outline-none"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
                <label className="space-y-1.5 text-xs lg:col-span-2">
                  <span className="font-medium text-zinc-300">Website URL (HTTPS)</span>
                  <input
                    type="url"
                    maxLength={1024}
                    value={draft.devWebsiteUrl}
                    onChange={(e) => setDraft((d) => ({ ...d, devWebsiteUrl: e.target.value }))}
                    placeholder="https://s71studio.example.com"
                    className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 font-mono text-xs text-white placeholder:text-zinc-500 focus:border-blue-400 focus:outline-none"
                  />
                </label>

                <label className="space-y-1.5 text-xs">
                  <span className="font-medium text-zinc-300">Instagram Handle</span>
                  <input
                    type="text"
                    maxLength={120}
                    value={draft.devInstagram}
                    onChange={(e) => setDraft((d) => ({ ...d, devInstagram: e.target.value }))}
                    placeholder="sakibulhasansami99"
                    className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 font-mono text-xs text-white focus:border-blue-400 focus:outline-none"
                  />
                </label>

                <label className="space-y-1.5 text-xs">
                  <span className="font-medium text-zinc-300">Facebook Handle</span>
                  <input
                    type="text"
                    maxLength={120}
                    value={draft.devFacebook}
                    onChange={(e) => setDraft((d) => ({ ...d, devFacebook: e.target.value }))}
                    placeholder="sakibulhasansami99"
                    className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 font-mono text-xs text-white focus:border-blue-400 focus:outline-none"
                  />
                </label>

                <label className="space-y-1.5 text-xs">
                  <span className="font-medium text-zinc-300">GitHub Handle</span>
                  <input
                    type="text"
                    maxLength={120}
                    value={draft.devGithub}
                    onChange={(e) => setDraft((d) => ({ ...d, devGithub: e.target.value }))}
                    placeholder="mdsakibul863"
                    className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 font-mono text-xs text-white focus:border-blue-400 focus:outline-none"
                  />
                </label>
              </div>

              <label className="block space-y-1.5 text-xs max-w-md">
                <span className="font-medium text-zinc-300">Contact Email</span>
                <input
                  type="email"
                  maxLength={160}
                  value={draft.devEmail}
                  onChange={(e) => setDraft((d) => ({ ...d, devEmail: e.target.value }))}
                  placeholder="mdsakibul863@gmail.com"
                  className="h-11 w-full rounded-xl border border-white/[0.12] bg-white/[0.04] px-3.5 font-mono text-xs text-white focus:border-blue-400 focus:outline-none"
                />
              </label>
            </section>

            <div className="vesper-glass flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-4">
              <div className="text-xs text-zinc-400">
                Changes save to <span className="font-mono text-zinc-200">/appConfig/public</span> and sync
                to all installed Verspor apps on launch.
              </div>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-500 px-6 text-sm font-semibold text-white hover:bg-blue-400 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <UploadCloud className="h-4 w-4" aria-hidden="true" />
                <span>{saving ? 'Publishing...' : 'Publish Live Changes'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
