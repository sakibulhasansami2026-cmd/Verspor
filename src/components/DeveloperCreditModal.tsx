import { useEffect, useState } from 'react';
import { ArrowUpRight, Check, Copy, Globe, Mail, X } from 'lucide-react';
import { buildSocialHref, type AppRemoteConfig } from '../core/appUpdates';
import type { AppStyle } from '../core/types';

interface DeveloperCreditModalProps {
  open: boolean;
  remoteConfig: AppRemoteConfig;
  appStyle: AppStyle;
  accentColor: string;
  onClose: () => void;
}

function InstagramIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="2.5" y="2.5" width="19" height="19" rx="5.5" />
      <circle cx="12" cy="12" r="4.2" />
      <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

function FacebookIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M13.5 21v-7.6h2.55l.38-2.96H13.5V8.55c0-.86.24-1.44 1.47-1.44h1.57V4.46c-.27-.04-1.2-.12-2.29-.12-2.27 0-3.82 1.38-3.82 3.92v2.18H7.86v2.96h2.57V21h3.07Z" />
    </svg>
  );
}

function GitHubIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 2C6.48 2 2 6.58 2 12.23c0 4.52 2.87 8.35 6.84 9.7.5.1.68-.22.68-.49 0-.24-.01-1.04-.01-1.88-2.78.62-3.37-1.21-3.37-1.21-.45-1.18-1.11-1.49-1.11-1.49-.91-.64.07-.63.07-.63 1 .07 1.53 1.05 1.53 1.05.89 1.56 2.34 1.11 2.91.85.09-.66.35-1.11.63-1.36-2.22-.26-4.56-1.14-4.56-5.06 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.3.1-2.71 0 0 .84-.27 2.75 1.05A9.38 9.38 0 0 1 12 6.84c.85 0 1.71.12 2.5.35 1.91-1.32 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.72 1.03 1.63 1.03 2.75 0 3.93-2.34 4.8-4.57 5.05.36.32.68.94.68 1.9 0 1.37-.01 2.47-.01 2.81 0 .27.18.6.69.49A10.25 10.25 0 0 0 22 12.23C22 6.58 17.52 2 12 2Z" />
    </svg>
  );
}

function formatHandleLabel(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return '';
  if (/^https?:\/\//i.test(cleaned)) {
    return cleaned.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
  }
  return `@${cleaned.replace(/^@+/, '')}`;
}

export function DeveloperCreditModal({
  open,
  remoteConfig,
  appStyle,
  accentColor,
  onClose,
}: DeveloperCreditModalProps) {
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [bannerError, setBannerError] = useState(false);
  const [avatarError, setAvatarError] = useState(false);

  useEffect(() => {
    setBannerError(false);
  }, [remoteConfig.devBannerUrl]);

  useEffect(() => {
    setAvatarError(false);
  }, [remoteConfig.devAvatarUrl]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const isMaterial = appStyle === 'material';
  const useGlassOrb = appStyle === 'mornye' || appStyle === 'midnight-matcha';
  const websiteHref = buildSocialHref('website', remoteConfig.devWebsiteUrl);
  const instagramHref = buildSocialHref('instagram', remoteConfig.devInstagram);
  const facebookHref = buildSocialHref('facebook', remoteConfig.devFacebook);
  const githubHref = buildSocialHref('github', remoteConfig.devGithub);

  const handleCopyEmail = async () => {
    if (!remoteConfig.devEmail) return;
    try {
      await navigator.clipboard.writeText(remoteConfig.devEmail);
      setCopiedEmail(true);
      window.setTimeout(() => setCopiedEmail(false), 1800);
    } catch {
      setCopiedEmail(true);
      window.setTimeout(() => setCopiedEmail(false), 1800);
    }
  };

  const hasCustomBanner = Boolean(remoteConfig.devBannerUrl.trim()) && !bannerError;
  const hasCustomAvatar = Boolean(remoteConfig.devAvatarUrl.trim()) && !avatarError;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="dev-credit-title"
      data-testid="developer-credit-modal"
      data-card-theme={isMaterial ? 'material' : appStyle}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 dark:bg-black/65 px-4 py-6 backdrop-blur-md"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`relative w-full max-w-md overflow-hidden rounded-[28px] transition-colors ${
          isMaterial
            ? 'bg-[var(--mat-card)] border border-[var(--mat-border)] text-slate-900 dark:text-zinc-100'
            : 'vesper-glass vesper-glass-modal text-slate-900 dark:text-zinc-100 shadow-2xl'
        }`}
      >
        {/* Ambient Crystal Glow on Glass Themes */}
        {useGlassOrb && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-16 -right-12 h-48 w-48 rounded-full opacity-30 blur-3xl"
            style={{ backgroundColor: accentColor }}
          />
        )}

        {/* Top Banner Header */}
        <div
          className="relative h-32 sm:h-36 w-full overflow-hidden"
          style={
            !hasCustomBanner
              ? isMaterial
                ? {
                    background: `linear-gradient(135deg, var(--mat-card-alt) 0%, var(--mat-container) 100%)`,
                  }
                : {
                    background: `linear-gradient(135deg, rgba(13,16,28,0.92) 0%, ${accentColor}40 52%, rgba(99,102,241,0.34) 100%)`,
                  }
              : undefined
          }
        >
          {hasCustomBanner && (
            <img
              src={remoteConfig.devBannerUrl}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setBannerError(true)}
              className="h-full w-full object-cover"
            />
          )}

          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/35"
          />

          <div className="absolute inset-x-4 top-3.5 flex items-center justify-between gap-2">
            <span
              className="rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.14em]"
              style={
                isMaterial && !hasCustomBanner
                  ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                  : { backgroundColor: 'rgba(10,12,18,0.52)', color: '#a7f3d0' }
              }
            >
              Developer Credit
            </span>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close developer credit"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-md hover:bg-black/65 transition-colors"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Profile Avatar + Identity */}
        <div className="relative px-5 pb-5">
          <div className="flex items-end justify-between gap-3">
            <div
              className={`-mt-10 h-20 w-20 overflow-hidden rounded-2xl border-4 shrink-0 ${
                isMaterial
                  ? 'border-[var(--mat-card)] bg-[var(--mat-container)]'
                  : 'border-white/80 dark:border-zinc-900 bg-zinc-950 shadow-lg'
              }`}
            >
              <img
                src={hasCustomAvatar ? remoteConfig.devAvatarUrl : '/assets/aistudio/Verspor_Hi-Fi_67aded97.png'}
                alt={remoteConfig.devName}
                referrerPolicy="no-referrer"
                onError={() => setAvatarError(true)}
                className="h-full w-full object-cover"
              />
            </div>

            {remoteConfig.devStudio && (
              <span
                className={`mb-1 inline-flex items-center rounded-full px-3 py-1 text-[11px] font-semibold ${
                  isMaterial ? 'border border-[var(--mat-border)]' : 'vesper-glass-subtle'
                }`}
                style={
                  isMaterial
                    ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                    : { color: accentColor }
                }
              >
                {remoteConfig.devStudio}
              </span>
            )}
          </div>

          <div className="mt-3 space-y-1">
            <h2
              id="dev-credit-title"
              className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-zinc-50"
            >
              {remoteConfig.devName}
            </h2>
            <p className="text-xs sm:text-sm font-medium">
              <span style={{ color: accentColor }}>{remoteConfig.devRole}</span>
              {remoteConfig.devStudio && (
                <>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span className="text-slate-600 dark:text-zinc-400">{remoteConfig.devStudio}</span>
                </>
              )}
            </p>
            {remoteConfig.devBio && (
              <p className="pt-1 text-xs leading-relaxed text-slate-600 dark:text-zinc-300">
                {remoteConfig.devBio}
              </p>
            )}
          </div>

          {/* Clickable Links & Email Copy List */}
          <div
            className={`mt-4 overflow-hidden rounded-2xl divide-y ${
              isMaterial
                ? 'bg-[var(--mat-card-alt)] border border-[var(--mat-border)] divide-[var(--mat-border)]'
                : 'vesper-glass-subtle divide-slate-200/70 dark:divide-white/[0.08]'
            }`}
          >
            {websiteHref && (
              <a
                href={websiteHref}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="dev-link-website"
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/12 text-sky-500">
                    <Globe className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                      Website
                    </div>
                    <div className="truncate text-xs sm:text-sm font-semibold text-slate-900 dark:text-zinc-100">
                      {formatHandleLabel(remoteConfig.devWebsiteUrl)}
                    </div>
                  </div>
                </div>
                <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              </a>
            )}

            {instagramHref && (
              <a
                href={instagramHref}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="dev-link-instagram"
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-pink-500/12 text-pink-500">
                    <InstagramIcon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                      Instagram
                    </div>
                    <div className="truncate text-xs sm:text-sm font-semibold text-slate-900 dark:text-zinc-100">
                      {formatHandleLabel(remoteConfig.devInstagram)}
                    </div>
                  </div>
                </div>
                <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              </a>
            )}

            {facebookHref && (
              <a
                href={facebookHref}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="dev-link-facebook"
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-500/12 text-blue-500">
                    <FacebookIcon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                      Facebook
                    </div>
                    <div className="truncate text-xs sm:text-sm font-semibold text-slate-900 dark:text-zinc-100">
                      {formatHandleLabel(remoteConfig.devFacebook)}
                    </div>
                  </div>
                </div>
                <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              </a>
            )}

            {githubHref && (
              <a
                href={githubHref}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="dev-link-github"
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-500/15 text-slate-700 dark:text-zinc-200">
                    <GitHubIcon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                      GitHub
                    </div>
                    <div className="truncate text-xs sm:text-sm font-semibold text-slate-900 dark:text-zinc-100">
                      {formatHandleLabel(remoteConfig.devGithub)}
                    </div>
                  </div>
                </div>
                <ArrowUpRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              </a>
            )}

            {remoteConfig.devEmail && (
              <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                <a
                  href={`mailto:${remoteConfig.devEmail}`}
                  className="flex items-center gap-3 min-w-0 flex-1"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-500">
                    <Mail className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-zinc-400">
                      Email
                    </div>
                    <div className="truncate text-xs sm:text-sm font-semibold text-slate-900 dark:text-zinc-100">
                      {remoteConfig.devEmail}
                    </div>
                  </div>
                </a>

                <button
                  type="button"
                  onClick={() => void handleCopyEmail()}
                  data-testid="dev-copy-email"
                  className={`inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition-colors ${
                    isMaterial
                      ? 'border border-[var(--mat-border)]'
                      : 'border border-slate-200/80 dark:border-white/[0.12] bg-white/70 dark:bg-white/[0.06] text-slate-800 dark:text-zinc-100 hover:bg-white dark:hover:bg-white/[0.12]'
                  }`}
                  style={
                    isMaterial
                      ? { backgroundColor: 'var(--mat-container)', color: 'var(--mat-on-container)' }
                      : undefined
                  }
                >
                  {copiedEmail ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          {/* Studio & Platform Footer */}
          <div className="mt-4 flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-zinc-400 px-1">
            <span>{remoteConfig.devStudio}</span>
            <span>{remoteConfig.devFooterLabel}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
