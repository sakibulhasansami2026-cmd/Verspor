import { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Check,
  Copy,
  Cpu,
  Globe,
  Info,
  Mail,
  Sliders,
  Sparkles,
  Usb,
  User,
  Volume2,
  X,
} from 'lucide-react';
import { buildSocialHref, type AppRemoteConfig } from '../core/appUpdates';
import type { AppStyle } from '../core/types';

interface DeveloperCreditModalProps {
  open: boolean;
  remoteConfig: AppRemoteConfig;
  appStyle: AppStyle;
  accentColor: string;
  onClose: () => void;
}

type AboutTab = 'guide' | 'info' | 'developer';

function InstagramIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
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
  const [activeTab, setActiveTab] = useState<AboutTab>('guide');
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
      aria-labelledby="about-modal-title"
      data-testid="about-app-modal"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4 py-6 backdrop-blur-md"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-[30px] border border-white/15 bg-zinc-950/90 text-white shadow-2xl backdrop-blur-3xl"
        style={{
          background:
            'linear-gradient(180deg, rgba(28, 32, 44, 0.88) 0%, rgba(14, 16, 22, 0.94) 100%)',
        }}
      >
        {/* Top Header Bar */}
        <div className="relative shrink-0 px-5 pt-3 pb-2.5">
          <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-white/25" />
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 id="about-modal-title" className="text-[19px] font-semibold text-white tracking-tight">
                About Verspor Hi-Fi
              </h2>
              <p className="text-[12px] text-white/55 tabular-nums">
                v{remoteConfig.latestVersionName || '2.6.0'} · Build {remoteConfig.latestVersionCode || '2604'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white/80 hover:bg-white/20 transition-colors"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Segmented Switcher */}
          <div className="mt-3.5 flex rounded-full bg-black/35 p-1">
            <button
              type="button"
              onClick={() => setActiveTab('guide')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-full py-1.5 text-[13px] font-semibold transition-all ${
                activeTab === 'guide'
                  ? 'bg-white/15 text-white shadow-sm'
                  : 'text-white/55 hover:text-white/80'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Guide</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('info')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-full py-1.5 text-[13px] font-semibold transition-all ${
                activeTab === 'info'
                  ? 'bg-white/15 text-white shadow-sm'
                  : 'text-white/55 hover:text-white/80'
              }`}
            >
              <Info className="h-3.5 w-3.5" aria-hidden="true" />
              <span>App Info</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('developer')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-full py-1.5 text-[13px] font-semibold transition-all ${
                activeTab === 'developer'
                  ? 'bg-white/15 text-white shadow-sm'
                  : 'text-white/55 hover:text-white/80'
              }`}
            >
              <User className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Developer</span>
            </button>
          </div>
        </div>

        {/* Scrollable Tab Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {/* TAB 1: GUIDE */}
          {activeTab === 'guide' && (
            <div className="space-y-3.5">
              <div className="rounded-[22px] bg-white/[0.06] p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-[15px] font-semibold text-[#0a84ff]">
                  <Usb className="h-4 w-4" />
                  <span>Bit-Perfect Direct USB DAC</span>
                </div>
                <p className="text-[13px] leading-relaxed text-white/70">
                  Connect any external USB-C DAC or amp. Verspor automatically activates direct
                  hardware mode, locks the exact native sample rate (up to 384 kHz & DSD), and
                  bypasses phone mixer resampling.
                </p>
              </div>

              <div className="rounded-[22px] bg-white/[0.06] p-4 space-y-2">
                <div className="flex items-center gap-2 text-[15px] font-semibold text-emerald-400">
                  <Sparkles className="h-4 w-4" />
                  <span>Touch & Gestures in Now Playing</span>
                </div>
                <ul className="space-y-1 text-[13px] leading-relaxed text-white/70 list-disc list-inside">
                  <li><strong className="text-white">Tap Cover:</strong> Show synchronized karaoke lyrics (.lrc).</li>
                  <li><strong className="text-white">Double-Tap Cover:</strong> Play or pause playback.</li>
                  <li><strong className="text-white">Swipe Cover Left / Right:</strong> Skip to next or previous track.</li>
                  <li><strong className="text-white">Bottom Seeker:</strong> Drag hairline scrubber to smoothly seek with exact timecode.</li>
                </ul>
              </div>

              <div className="rounded-[22px] bg-white/[0.06] p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-[15px] font-semibold text-amber-400">
                  <Cpu className="h-4 w-4" />
                  <span>Audio Info & Authenticity Spectrum Check</span>
                </div>
                <p className="text-[13px] leading-relaxed text-white/70">
                  Tap the <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-[11px] text-white">≈ Lossless</code> badge
                  under the seeker in Now Playing to open detailed audio telemetry. Tap <strong className="text-white">&ldquo;Check&rdquo;</strong> to run a live spectrum analysis that verifies whether your file is genuine lossless or a lossy MP3 transcode.
                </p>
              </div>

              <div className="rounded-[22px] bg-white/[0.06] p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-[15px] font-semibold text-indigo-400">
                  <Sliders className="h-4 w-4" />
                  <span>Permanent Lyrics & Artwork Embedding</span>
                </div>
                <p className="text-[13px] leading-relaxed text-white/70">
                  Open the Tag Editor via the <code className="rounded bg-white/10 px-1 py-0.5 font-mono text-[11px] text-white">···</code> menu in Now Playing. You can embed synced .lrc lyrics and album covers permanently into your music files right from your phone without re-encoding!
                </p>
              </div>

              <div className="rounded-[22px] bg-white/[0.06] p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-[15px] font-semibold text-sky-400">
                  <Volume2 className="h-4 w-4" />
                  <span>Smart Audio Focus & Notification Ducking</span>
                </div>
                <p className="text-[13px] leading-relaxed text-white/70">
                  Verspor integrates seamlessly with Android: when you open a video in Facebook or YouTube, playback pauses automatically. When notifications chime, it gently ducks the volume so you hear every alert.
                </p>
              </div>
            </div>
          )}

          {/* TAB 2: APP INFO */}
          {activeTab === 'info' && (
            <div className="space-y-3.5">
              <div className="flex items-center gap-4 rounded-[22px] bg-white/[0.06] p-4">
                <div className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl bg-zinc-900 border border-white/15">
                  <img
                    src="/assets/aistudio/Verspor_Hi-Fi_67aded97.png"
                    alt="Verspor Hi-Fi Logo"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div>
                  <h3 className="text-[17px] font-bold text-white">Verspor Hi-Fi</h3>
                  <p className="text-[12px] text-white/55">FLAC-First Lossless Studio Player</p>
                  <div className="mt-1 inline-flex items-center rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-400">
                    Bit-Perfect Direct USB Engine
                  </div>
                </div>
              </div>

              <div className="overflow-hidden rounded-[22px] bg-white/[0.06] divide-y divide-white/[0.07] text-[14px]">
                <div className="flex items-center justify-between px-4 py-3">
                  <span className="text-white/60">Version</span>
                  <span className="font-mono text-white/90">v{remoteConfig.latestVersionName || '2.6.0'}</span>
                </div>
                <div className="flex items-center justify-between px-4 py-3">
                  <span className="text-white/60">Build Code</span>
                  <span className="font-mono text-white/90">{remoteConfig.latestVersionCode || '2604'}</span>
                </div>
                <div className="flex items-center justify-between px-4 py-3">
                  <span className="text-white/60">Audio Engine</span>
                  <span className="text-right text-white/90">Verspor PCM 32-bit Float</span>
                </div>
                <div className="flex items-center justify-between px-4 py-3">
                  <span className="text-white/60">Hardware USB Driver</span>
                  <span className="text-right text-white/90">Direct UAC2 Passthrough</span>
                </div>
                <div className="flex items-center justify-between px-4 py-3">
                  <span className="text-white/60">Supported Codecs</span>
                  <span className="text-right text-white/90">FLAC, WAV, ALAC, DSD, OPUS, MP3</span>
                </div>
                <div className="flex items-center justify-between px-4 py-3">
                  <span className="text-white/60">Target Android</span>
                  <span className="text-right text-white/90">Android 15 (API 35)</span>
                </div>
                <div className="flex items-center justify-between px-4 py-3">
                  <span className="text-white/60">Privacy Policy</span>
                  <span className="text-right text-emerald-400 font-medium">100% Offline & Local-First</span>
                </div>
              </div>

              <div className="rounded-[22px] bg-white/[0.06] p-4 text-[13px] leading-relaxed text-white/65">
                Verspor Hi-Fi does not collect, transmit, or monetize any user data, track history, or library contents. All tags, lyrics, spectrum analysis, and DSP calculations execute 100% locally on your device.
              </div>
            </div>
          )}

          {/* TAB 3: DEVELOPER */}
          {activeTab === 'developer' && (
            <div className="space-y-4">
              {/* Profile Card */}
              <div className="relative overflow-hidden rounded-[24px] bg-white/[0.06] border border-white/10">
                <div
                  className="h-28 w-full"
                  style={
                    hasCustomBanner
                      ? undefined
                      : {
                          background: `linear-gradient(135deg, rgba(16,20,32,0.95) 0%, ${accentColor}40 50%, rgba(99,102,241,0.30) 100%)`,
                        }
                  }
                >
                  {hasCustomBanner && (
                    <img
                      src={remoteConfig.devBannerUrl}
                      alt=""
                      onError={() => setBannerError(true)}
                      className="h-full w-full object-cover"
                    />
                  )}
                </div>

                <div className="relative px-5 pb-5">
                  <div className="flex items-end justify-between gap-3">
                    <div className="-mt-10 h-20 w-20 shrink-0 overflow-hidden rounded-2xl border-4 border-zinc-900 bg-zinc-950 shadow-xl">
                      <img
                        src={hasCustomAvatar ? remoteConfig.devAvatarUrl : '/assets/aistudio/Verspor_Hi-Fi_67aded97.png'}
                        alt={remoteConfig.devName}
                        onError={() => setAvatarError(true)}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    {remoteConfig.devStudio && (
                      <span className="mb-1 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold text-[#0a84ff]">
                        {remoteConfig.devStudio}
                      </span>
                    )}
                  </div>

                  <div className="mt-3 space-y-1">
                    <h3 className="text-xl font-bold text-white tracking-tight">
                      {remoteConfig.devName || 'Sakibul Hasan Sami'}
                    </h3>
                    <p className="text-[13px] font-medium text-white/65">
                      <span className="text-[#0a84ff]">{remoteConfig.devRole || 'Lead Developer & Audio Architect'}</span>
                      {remoteConfig.devStudio && (
                        <>
                          <span className="mx-1.5 text-white/30">·</span>
                          <span>{remoteConfig.devStudio}</span>
                        </>
                      )}
                    </p>
                    {remoteConfig.devBio && (
                      <p className="pt-1.5 text-[13px] leading-relaxed text-white/70">
                        {remoteConfig.devBio}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Social Links & Contact */}
              <div className="overflow-hidden rounded-[22px] bg-white/[0.06] divide-y divide-white/[0.07]">
                {remoteConfig.devEmail && (
                  <div className="flex items-center justify-between gap-3 px-4 py-3">
                    <a
                      href={`mailto:${remoteConfig.devEmail}`}
                      className="flex items-center gap-3 min-w-0 flex-1"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
                        <Mail className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[11px] text-white/50">Email</div>
                        <div className="truncate text-[13px] font-semibold text-white">
                          {remoteConfig.devEmail}
                        </div>
                      </div>
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleCopyEmail()}
                      className="inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-full bg-white/10 px-3 text-[12px] font-semibold text-white hover:bg-white/20 transition-colors"
                    >
                      {copiedEmail ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {websiteHref && (
                  <a
                    href={websiteHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-white/[0.04] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400">
                        <Globe className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[11px] text-white/50">Website</div>
                        <div className="truncate text-[13px] font-semibold text-white">
                          {formatHandleLabel(remoteConfig.devWebsiteUrl)}
                        </div>
                      </div>
                    </div>
                    <ArrowUpRight className="h-4 w-4 text-white/40" />
                  </a>
                )}

                {facebookHref && (
                  <a
                    href={facebookHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-white/[0.04] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-500/15 text-blue-400">
                        <FacebookIcon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[11px] text-white/50">Facebook</div>
                        <div className="truncate text-[13px] font-semibold text-white">
                          {formatHandleLabel(remoteConfig.devFacebook)}
                        </div>
                      </div>
                    </div>
                    <ArrowUpRight className="h-4 w-4 text-white/40" />
                  </a>
                )}

                {instagramHref && (
                  <a
                    href={instagramHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-white/[0.04] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-pink-500/15 text-pink-400">
                        <InstagramIcon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[11px] text-white/50">Instagram</div>
                        <div className="truncate text-[13px] font-semibold text-white">
                          {formatHandleLabel(remoteConfig.devInstagram)}
                        </div>
                      </div>
                    </div>
                    <ArrowUpRight className="h-4 w-4 text-white/40" />
                  </a>
                )}

                {githubHref && (
                  <a
                    href={githubHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-white/[0.04] transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-500/20 text-white">
                        <GitHubIcon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[11px] text-white/50">GitHub</div>
                        <div className="truncate text-[13px] font-semibold text-white">
                          {formatHandleLabel(remoteConfig.devGithub)}
                        </div>
                      </div>
                    </div>
                    <ArrowUpRight className="h-4 w-4 text-white/40" />
                  </a>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Alias export for backward compatibility
export const AboutAppModal = DeveloperCreditModal;
