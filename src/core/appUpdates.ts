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
  updatedByEmail?: string;
  updatedAtIso?: string;
}

export const DEFAULT_REMOTE_CONFIG: AppRemoteConfig = {
  latestVersionName: '1.0.0',
  latestVersionCode: 1,
  apkDownloadUrl: '',
  releaseNotes: 'Initial Vesper Hi-Fi lossless audio & USB DAC release.',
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

export function isOwnerAdminEmail(
  email: string | null | undefined,
  emailVerified: boolean | null | undefined
): boolean {
  if (!email || emailVerified !== true) return false;
  return email.trim().toLowerCase() === APP_OWNER_EMAIL.toLowerCase();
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

  const appStyles: AppStyle[] = ['mornye', 'material'];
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
    updatedByEmail: typeof src.updatedByEmail === 'string' ? src.updatedByEmail : undefined,
    updatedAtIso: typeof src.updatedAtIso === 'string' ? src.updatedAtIso : undefined,
  };
}
