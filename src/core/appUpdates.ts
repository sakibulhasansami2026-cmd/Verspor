import type { AppStyle, ThemeMode } from './types';

export const APP_OWNER_EMAIL = 'sakibulhasansami2026@gmail.com';

export interface InstalledAppVersion {
  versionName: string;
  versionCode: number;
  packageName: string;
  isNativeApk: boolean;
}

export const DEFAULT_WEB_VERSION: InstalledAppVersion = {
  versionName: '1.0.0',
  versionCode: 1,
  packageName: 'com.vesper.hifi.web',
  isNativeApk: false,
};

export interface AppRemoteConfig {
  latestVersionName: string;
  latestVersionCode: number;
  apkDownloadUrl: string;
  releaseNotes: string;
  mandatoryUpdate: boolean;
  enableOnlineLyrics: boolean;
  enableUsbDacMode: boolean;
  enableEqualizer: boolean;
  enableUpdatePrompt: boolean;
  announcementBanner: string;
  defaultThemeMode: ThemeMode;
  defaultAppStyle: AppStyle;
  defaultGlassClarityPct: number;
  defaultAccentColor: string;
  devName: string;
  devRole: string;
  devStudio: string;
  devBio: string;
  devAvatarUrl: string;
  devBannerUrl: string;
  devWebsiteUrl: string;
  devInstagram: string;
  devFacebook: string;
  devGithub: string;
  devEmail: string;
  devFooterLabel: string;
  updatedByEmail?: string;
  updatedAtIso?: string;
}

export const DEFAULT_REMOTE_CONFIG: AppRemoteConfig = {
  latestVersionName: '1.0.0',
  latestVersionCode: 1,
  apkDownloadUrl: '',
  releaseNotes: 'Initial Verspor Hi-Fi lossless audio & USB DAC release.',
  mandatoryUpdate: false,
  enableOnlineLyrics: true,
  enableUsbDacMode: true,
  enableEqualizer: true,
  enableUpdatePrompt: true,
  announcementBanner: '',
  defaultThemeMode: 'amoled',
  defaultAppStyle: 'mornye',
  defaultGlassClarityPct: 86,
  defaultAccentColor: '#3b82f6',
  devName: 'Sakibul Hasan Sami',
  devRole: 'App Creator & Developer',
  devStudio: 'S-71 Studio',
  devBio: 'Crafted at S-71 Studio for bit-perfect lossless music playback across Android & Web.',
  devAvatarUrl: '',
  devBannerUrl: '',
  devWebsiteUrl: 'https://mdsakibul863.github.io',
  devInstagram: 'sakibulhasansami99',
  devFacebook: 'sakibulhasansami99',
  devGithub: 'mdsakibul863',
  devEmail: 'mdsakibul863@gmail.com',
  devFooterLabel: 'Web & Android App',
};

const SEMVER_PATTERN = /^[0-9]+\.[0-9]+\.[0-9]+(-[a-zA-Z0-9.]+)?$/;
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export function isValidSemver(versionName: string): boolean {
  return SEMVER_PATTERN.test(versionName.trim());
}

export function compareSemver(a: string, b: string): number {
  const cleanA = a.trim().split('-')[0].split('.').map((n) => Number.parseInt(n, 10) || 0);
  const cleanB = b.trim().split('-')[0].split('.').map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(cleanA.length, cleanB.length, 3);
  for (let i = 0; i < len; i += 1) {
    const va = cleanA[i] ?? 0;
    const vb = cleanB[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function isNewerAppVersion(
  installedCode: number,
  installedName: string,
  latestCode: number,
  latestName: string
): boolean {
  if (Number.isFinite(latestCode) && latestCode > installedCode) {
    return true;
  }
  if (Number.isFinite(latestCode) && latestCode < installedCode) {
    return false;
  }
  return compareSemver(latestName, installedName) > 0;
}

export function isValidHttpsApkUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  if (trimmed.length > 1024) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

export function normalizeApkDownloadUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  return isValidHttpsApkUrl(trimmed) ? trimmed : '';
}

export function isValidMediaOrWebUrl(rawUrl: string, allowRelativeAssets = false): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  if (trimmed.length > 1024) return false;
  if (allowRelativeAssets && trimmed.startsWith('/assets/') && !trimmed.includes('..')) {
    return true;
  }
  return isValidHttpsApkUrl(trimmed);
}

export function normalizeSafeUrl(rawUrl: unknown, fallback: string, allowRelativeAssets = false): string {
  if (typeof rawUrl !== 'string') return fallback;
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  return isValidMediaOrWebUrl(trimmed, allowRelativeAssets) ? trimmed.slice(0, 1024) : '';
}

export function normalizeSocialHandle(raw: unknown, fallback: string, maxLen = 120): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().replace(/^@+/, '');
  if (!trimmed) return '';
  if (/^(javascript|data|vbscript):/i.test(trimmed)) return '';
  return trimmed.slice(0, maxLen);
}

export function buildSocialHref(
  platform: 'website' | 'instagram' | 'facebook' | 'github',
  rawValue: string
): string | null {
  const trimmed = rawValue.trim();
  if (!trimmed) return null;
  if (platform === 'website') {
    return isValidHttpsApkUrl(trimmed) ? trimmed : null;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return isValidHttpsApkUrl(trimmed) ? trimmed : null;
  }
  const cleanHandle = trimmed.replace(/^@+/, '').replace(/^\/+/, '');
  if (!cleanHandle) return null;
  if (platform === 'instagram') return `https://instagram.com/${encodeURIComponent(cleanHandle)}`;
  if (platform === 'facebook') return `https://facebook.com/${encodeURIComponent(cleanHandle)}`;
  return `https://github.com/${encodeURIComponent(cleanHandle)}`;
}

export function isOwnerAdminEmail(
  email: string | null | undefined,
  emailVerified: boolean | null | undefined
): boolean {
  if (!email || emailVerified !== true) return false;
  return email.trim().toLowerCase() === APP_OWNER_EMAIL.toLowerCase();
}

export function isAdminRouteLocation(loc: {
  pathname: string;
  hash?: string;
  search?: string;
}): boolean {
  const cleanPath = (loc.pathname || '').replace(/\/+$/, '').toLowerCase();
  if (cleanPath === '/admin' || cleanPath.endsWith('/admin')) {
    return true;
  }
  const cleanHash = (loc.hash || '').replace(/\/+$/, '').toLowerCase();
  if (cleanHash === '#/admin' || cleanHash === '#admin' || cleanHash.startsWith('#/admin?')) {
    return true;
  }
  const rawSearch = (loc.search || '').trim();
  if (rawSearch) {
    const params = new URLSearchParams(rawSearch.startsWith('?') ? rawSearch.slice(1) : rawSearch);
    const adminParam = params.get('admin')?.toLowerCase();
    const routeParam = params.get('route')?.toLowerCase();
    if (adminParam === '1' || adminParam === 'true' || routeParam === 'admin') {
      return true;
    }
  }
  return false;
}

export function sanitizeRemoteConfig(
  raw: Partial<AppRemoteConfig> | Record<string, unknown> | null | undefined
): AppRemoteConfig {
  const src = (raw ?? {}) as Record<string, unknown>;
  const rawName = typeof src.latestVersionName === 'string' ? src.latestVersionName.trim() : '';
  const latestVersionName = isValidSemver(rawName)
    ? rawName.slice(0, 32)
    : DEFAULT_REMOTE_CONFIG.latestVersionName;

  const parsedCode =
    typeof src.latestVersionCode === 'number'
      ? Math.round(src.latestVersionCode)
      : Number.parseInt(String(src.latestVersionCode ?? '1'), 10);
  const latestVersionCode = Number.isFinite(parsedCode)
    ? Math.max(1, Math.min(999999, parsedCode))
    : DEFAULT_REMOTE_CONFIG.latestVersionCode;

  const apkDownloadUrl =
    typeof src.apkDownloadUrl === 'string'
      ? normalizeApkDownloadUrl(src.apkDownloadUrl).slice(0, 1024)
      : '';

  const releaseNotes =
    typeof src.releaseNotes === 'string'
      ? src.releaseNotes.trim().slice(0, 2000)
      : DEFAULT_REMOTE_CONFIG.releaseNotes;

  const announcementBanner =
    typeof src.announcementBanner === 'string'
      ? src.announcementBanner.trim().slice(0, 280)
      : '';

  const themeModes: ThemeMode[] = ['system', 'dark', 'amoled', 'light'];
  const defaultThemeMode = themeModes.includes(src.defaultThemeMode as ThemeMode)
    ? (src.defaultThemeMode as ThemeMode)
    : DEFAULT_REMOTE_CONFIG.defaultThemeMode;

  const appStyles: AppStyle[] = [
    'mornye',
    'material',
    'warm-tube',
    'obsidian-studio',
    'nordic-paper',
    'midnight-matcha',
    'walkman-retro',
  ];
  const defaultAppStyle = appStyles.includes(src.defaultAppStyle as AppStyle)
    ? (src.defaultAppStyle as AppStyle)
    : DEFAULT_REMOTE_CONFIG.defaultAppStyle;

  const rawClarity =
    typeof src.defaultGlassClarityPct === 'number'
      ? Math.round(src.defaultGlassClarityPct)
      : Number.parseInt(String(src.defaultGlassClarityPct ?? DEFAULT_REMOTE_CONFIG.defaultGlassClarityPct), 10);
  const defaultGlassClarityPct = Number.isFinite(rawClarity)
    ? Math.max(0, Math.min(100, rawClarity))
    : DEFAULT_REMOTE_CONFIG.defaultGlassClarityPct;

  const rawColor = typeof src.defaultAccentColor === 'string' ? src.defaultAccentColor.trim() : '';
  const defaultAccentColor = HEX_COLOR_PATTERN.test(rawColor)
    ? rawColor
    : DEFAULT_REMOTE_CONFIG.defaultAccentColor;

  const devName =
    typeof src.devName === 'string' && src.devName.trim()
      ? src.devName.trim().slice(0, 80)
      : DEFAULT_REMOTE_CONFIG.devName;

  const devRole =
    typeof src.devRole === 'string'
      ? src.devRole.trim().slice(0, 80)
      : DEFAULT_REMOTE_CONFIG.devRole;

  const devStudio =
    typeof src.devStudio === 'string'
      ? src.devStudio.trim().slice(0, 80)
      : DEFAULT_REMOTE_CONFIG.devStudio;

  const devBio =
    typeof src.devBio === 'string'
      ? src.devBio.trim().slice(0, 400)
      : DEFAULT_REMOTE_CONFIG.devBio;

  const devAvatarUrl = normalizeSafeUrl(src.devAvatarUrl, DEFAULT_REMOTE_CONFIG.devAvatarUrl, true);
  const devBannerUrl = normalizeSafeUrl(src.devBannerUrl, DEFAULT_REMOTE_CONFIG.devBannerUrl, true);
  const devWebsiteUrl = normalizeSafeUrl(src.devWebsiteUrl, DEFAULT_REMOTE_CONFIG.devWebsiteUrl, false);
  const devInstagram = normalizeSocialHandle(src.devInstagram, DEFAULT_REMOTE_CONFIG.devInstagram, 120);
  const devFacebook = normalizeSocialHandle(src.devFacebook, DEFAULT_REMOTE_CONFIG.devFacebook, 120);
  const devGithub = normalizeSocialHandle(src.devGithub, DEFAULT_REMOTE_CONFIG.devGithub, 120);

  const devEmail =
    typeof src.devEmail === 'string'
      ? src.devEmail.trim().slice(0, 160)
      : DEFAULT_REMOTE_CONFIG.devEmail;

  const devFooterLabel =
    typeof src.devFooterLabel === 'string'
      ? src.devFooterLabel.trim().slice(0, 80)
      : DEFAULT_REMOTE_CONFIG.devFooterLabel;

  return {
    latestVersionName,
    latestVersionCode,
    apkDownloadUrl,
    releaseNotes,
    mandatoryUpdate: Boolean(src.mandatoryUpdate),
    enableOnlineLyrics: src.enableOnlineLyrics === undefined ? true : Boolean(src.enableOnlineLyrics),
    enableUsbDacMode: src.enableUsbDacMode === undefined ? true : Boolean(src.enableUsbDacMode),
    enableEqualizer: src.enableEqualizer === undefined ? true : Boolean(src.enableEqualizer),
    enableUpdatePrompt: src.enableUpdatePrompt === undefined ? true : Boolean(src.enableUpdatePrompt),
    announcementBanner,
    defaultThemeMode,
    defaultAppStyle,
    defaultGlassClarityPct,
    defaultAccentColor,
    devName,
    devRole,
    devStudio,
    devBio,
    devAvatarUrl,
    devBannerUrl,
    devWebsiteUrl,
    devInstagram,
    devFacebook,
    devGithub,
    devEmail,
    devFooterLabel,
    updatedByEmail: typeof src.updatedByEmail === 'string' ? src.updatedByEmail : undefined,
    updatedAtIso: typeof src.updatedAtIso === 'string' ? src.updatedAtIso : undefined,
  };
}
