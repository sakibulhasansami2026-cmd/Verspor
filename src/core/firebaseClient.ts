import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Unsubscribe,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  APP_OWNER_EMAIL,
  isOwnerAdminEmail,
  sanitizeRemoteConfig,
  type AppRemoteConfig,
} from './appUpdates';
import type { PersistedState } from './persistence';
import type { DspSettings, EqPreset, ThemeSettings } from './types';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;
export async function testFirestoreConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration (client is offline).');
    }
  }
}

export function subscribeFirebaseAuth(callback: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, callback);
}

export function formatFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const message = error instanceof Error ? error.message : String(error ?? '');
  const host = typeof window !== 'undefined' ? window.location.hostname : '';

  if (code === 'auth/popup-blocked' || message.includes('auth/popup-blocked')) {
    return 'Google Sign-In popup was blocked by your browser or embedded view. Allow popups or copy the Admin link into Chrome/Safari.';
  }
  if (
    code === 'auth/popup-closed-by-user' ||
    code === 'auth/cancelled-popup-request' ||
    message.includes('auth/popup-closed-by-user')
  ) {
    return 'Sign-in window was closed before completing login. Tap Continue with Google to try again.';
  }
  if (code === 'auth/unauthorized-domain' || message.includes('auth/unauthorized-domain')) {
    return `This domain (${host || 'current host'}) is not allowlisted in Firebase Auth Authorized Domains yet. Add it in Firebase Console or open from an authorized URL.`;
  }
  if (
    code === 'auth/operation-not-supported-in-this-environment' ||
    message.includes('auth/operation-not-supported-in-this-environment')
  ) {
    return 'Google Sign-In popup is not supported inside this embedded WebView. Copy the Admin link and open it in a regular browser.';
  }
  if (code === 'auth/network-request-failed' || message.includes('auth/network-request-failed')) {
    return 'Network error while reaching Google Sign-In. Check your internet connection and try again.';
  }
  return message || 'Google Sign-In could not be completed. Please try again.';
}

export async function signInOwnerWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signInCloudBackupUser(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

const PUBLIC_CONFIG_PATH = 'appConfig/public';

export async function fetchPublicAppConfig(): Promise<AppRemoteConfig | null> {
  try {
    const snap = await getDoc(doc(db, 'appConfig', 'public'));
    if (!snap.exists()) return null;
    const raw = snap.data() as Record<string, unknown>;
    const updatedAtIso =
      raw.updatedAt instanceof Timestamp ? raw.updatedAt.toDate().toISOString() : undefined;
    return sanitizeRemoteConfig({ ...raw, updatedAtIso });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.toLowerCase().includes('offline') || msg.toLowerCase().includes('network')) {
      return null;
    }
    handleFirestoreError(error, OperationType.GET, PUBLIC_CONFIG_PATH);
  }
}

export async function publishPublicAppConfig(
  draft: AppRemoteConfig,
  user: User
): Promise<AppRemoteConfig> {
  if (!isOwnerAdminEmail(user.email, user.emailVerified)) {
    throw new Error(`Only verified owner (${APP_OWNER_EMAIL}) may publish remote settings.`);
  }
  const clean = sanitizeRemoteConfig(draft);
  const safeAppStyle = clean.defaultAppStyle === 'material' ? 'material' : 'mornye';
  const payload = {
    latestVersionName: clean.latestVersionName,
    latestVersionCode: clean.latestVersionCode,
    apkDownloadUrl: clean.apkDownloadUrl,
    releaseNotes: clean.releaseNotes,
    mandatoryUpdate: clean.mandatoryUpdate,
    enableOnlineLyrics: clean.enableOnlineLyrics,
    enableUsbDacMode: clean.enableUsbDacMode,
    enableEqualizer: clean.enableEqualizer,
    enableUpdatePrompt: clean.enableUpdatePrompt,
    announcementBanner: clean.announcementBanner,
    defaultThemeMode: clean.defaultThemeMode,
    defaultAppStyle: safeAppStyle,
    defaultGlassClarityPct: clean.defaultGlassClarityPct,
    defaultAccentColor: clean.defaultAccentColor,
    devName: clean.devName,
    devRole: clean.devRole,
    devStudio: clean.devStudio,
    devBio: clean.devBio,
    devAvatarUrl: clean.devAvatarUrl,
    devBannerUrl: clean.devBannerUrl,
    devWebsiteUrl: clean.devWebsiteUrl,
    devInstagram: clean.devInstagram,
    devFacebook: clean.devFacebook,
    devGithub: clean.devGithub,
    devEmail: clean.devEmail,
    devFooterLabel: clean.devFooterLabel,
    updatedByEmail: user.email,
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'appConfig', 'public'), payload);
    return {
      ...clean,
      defaultAppStyle: safeAppStyle,
      updatedByEmail: user.email ?? APP_OWNER_EMAIL,
      updatedAtIso: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, PUBLIC_CONFIG_PATH);
  }
}

export interface CloudBackupPayloadResult {
  playlists: { id: string; name: string; trackIds: string[] }[];
  eqPresets: EqPreset[];
  theme: Partial<ThemeSettings>;
  dsp: Partial<DspSettings>;
  trackRatings: { trackId: string; rating: number; lyricsOffsetMs: number }[];
  updatedAtIso: string;
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? Math.round(val) : fallback;
  return Math.max(min, Math.min(max, n));
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : fallback;
  return Math.max(min, Math.min(max, n));
}

function normalizeBandGains(gains: unknown): number[] {
  const arr = Array.isArray(gains) ? gains : [];
  return Array.from({ length: 10 }, (_, idx) => clampNum(arr[idx], -12, 12, 0));
}

export async function saveUserCloudBackup(
  user: User,
  state: PersistedState
): Promise<{ updatedAtIso: string; playlistCount: number; presetCount: number }> {
  const path = `userBackups/${user.uid}`;
  const docRef = doc(db, 'userBackups', user.uid);

  const playlists = state.savedCustomPlaylists.slice(0, 40).map((pl, idx) => ({
    id: String(pl.id || `pl-${idx}`).slice(0, 80),
    name: String(pl.name || 'Playlist').trim().slice(0, 80) || 'Playlist',
    trackIds: Array.isArray(pl.trackIds)
      ? pl.trackIds.slice(0, 500).map((id) => String(id).slice(0, 160))
      : [],
  }));

  const customPresets = state.eqPresets
    .filter((p) => p.isCustom)
    .slice(0, 40)
    .map((p, idx) => ({
      id: String(p.id || `custom-${idx}`).slice(0, 80),
      name: String(p.name || 'Custom EQ').trim().slice(0, 80) || 'Custom EQ',
      gains: normalizeBandGains(p.gains),
    }));

  const trackRatings = Object.entries(state.trackOverrides)
    .filter(([, ov]) => (ov.rating ?? 0) > 0 || (ov.lyricsOffsetMs ?? 0) !== 0)
    .slice(0, 300)
    .map(([trackId, ov]) => ({
      trackId: String(trackId).slice(0, 160),
      rating: clampInt(ov.rating, 0, 5, 0),
      lyricsOffsetMs: clampInt(ov.lyricsOffsetMs, -60000, 60000, 0),
    }));

  const rawTheme = state.librarySettings.theme;
  const accentHex = /^#[0-9a-fA-F]{6}$/.test(rawTheme.accentColor)
    ? rawTheme.accentColor
    : '#3b82f6';
  const theme = {
    mode: rawTheme.mode,
    appStyle: rawTheme.appStyle,
    materialPaletteId: rawTheme.materialPaletteId,
    accentColor: accentHex,
    dynamicFromArt: Boolean(rawTheme.dynamicFromArt),
    glassIntensityPct: clampInt(rawTheme.glassIntensityPct, 0, 100, 72),
    glassClarityPct: clampInt(rawTheme.glassClarityPct, 0, 100, 82),
    glassOutlines: Boolean(rawTheme.glassOutlines),
    alwaysUseBlur: Boolean(rawTheme.alwaysUseBlur),
    useSystemFont: Boolean(rawTheme.useSystemFont),
    heroAnimations: Boolean(rawTheme.heroAnimations),
    animationSpeedPct: clampInt(rawTheme.animationSpeedPct, 50, 150, 100),
    interfaceScalePct: clampInt(rawTheme.interfaceScalePct, 85, 115, 100),
    backgroundStyle: rawTheme.backgroundStyle ?? 'ambient',
    wallpaperDimPct: clampInt(rawTheme.wallpaperDimPct, 0, 95, 45),
    playerLayout: rawTheme.playerLayout ?? 'immersive-blur',
  };

  const rawDsp = state.dsp;
  const dsp = {
    pureMode: Boolean(rawDsp.pureMode),
    eqEnabled: Boolean(rawDsp.eqEnabled),
    eqMode: rawDsp.eqMode === 'parametric' ? 'parametric' : 'graphic',
    equalizerEngine: rawDsp.equalizerEngine === 'system' ? 'system' : 'studio',
    activePresetId: String(rawDsp.activePresetId || 'flat').slice(0, 80),
    activeAutoEqProfileId: String(rawDsp.activeAutoEqProfileId || '').slice(0, 80),
    bandGains: normalizeBandGains(rawDsp.bandGains),
    preampDb: clampNum(rawDsp.preampDb, -18, 12, 0),
    autoPreamp: Boolean(rawDsp.autoPreamp),
    bassBoostDb: clampNum(rawDsp.bassBoostDb, 0, 15, 0),
    virtualizerPct: clampNum(rawDsp.virtualizerPct, 0, 100, 0),
    crossfeedPct: clampNum(rawDsp.crossfeedPct, 0, 100, 0),
    channelSwap: Boolean(rawDsp.channelSwap),
    monoMode: Boolean(rawDsp.monoMode),
    loudnessEnabled: Boolean(rawDsp.loudnessEnabled),
    limiterEnabled: Boolean(rawDsp.limiterEnabled),
    balance: clampNum(rawDsp.balance, -1, 1, 0),
    replayGainMode: rawDsp.replayGainMode,
    resamplerQuality: rawDsp.resamplerQuality,
    crossfadeSec: clampNum(rawDsp.crossfadeSec, 0, 15, 0),
    playbackSpeed: clampNum(rawDsp.playbackSpeed, 0.5, 2.0, 1.0),
    pitchSemitones: clampNum(rawDsp.pitchSemitones, -12, 12, 0),
    reverbPreset:
      rawDsp.reverbPreset === 'studio' ||
      rawDsp.reverbPreset === 'concert-hall' ||
      rawDsp.reverbPreset === 'cathedral' ||
      rawDsp.reverbPreset === 'slowed-reverb'
        ? rawDsp.reverbPreset
        : 'off',
    reverbWetPct: clampNum(rawDsp.reverbWetPct, 0, 60, 0),
  };

  try {
    const existingSnap = await getDoc(docRef);
    const mutableFields = {
      backupVersion: 1,
      playlists,
      eqPresets: customPresets,
      theme,
      dsp,
      trackRatings,
      updatedAt: serverTimestamp(),
    };
    if (existingSnap.exists()) {
      await updateDoc(docRef, mutableFields);
    } else {
      await setDoc(docRef, {
        ownerId: user.uid,
        ...mutableFields,
        createdAt: serverTimestamp(),
      });
    }
    return {
      updatedAtIso: new Date().toISOString(),
      playlistCount: playlists.length,
      presetCount: customPresets.length,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadUserCloudBackup(user: User): Promise<CloudBackupPayloadResult | null> {
  const path = `userBackups/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'userBackups', user.uid));
    if (!snap.exists()) return null;
    const raw = snap.data() as Record<string, unknown>;
    const updatedAtIso =
      raw.updatedAt instanceof Timestamp ? raw.updatedAt.toDate().toISOString() : new Date().toISOString();
    const rawPlaylists = Array.isArray(raw.playlists) ? raw.playlists : [];
    const playlists = rawPlaylists
      .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
      .map((p, idx) => ({
        id: String(p.id || `pl-${idx}`),
        name: String(p.name || 'Playlist'),
        trackIds: Array.isArray(p.trackIds) ? p.trackIds.map((id) => String(id)) : [],
      }));

    const rawPresets = Array.isArray(raw.eqPresets) ? raw.eqPresets : [];
    const eqPresets: EqPreset[] = rawPresets
      .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === 'object'))
      .map((p, idx) => ({
        id: String(p.id || `custom-${idx}`),
        name: String(p.name || 'Custom EQ'),
        gains: normalizeBandGains(p.gains),
        isCustom: true,
      }));

    const rawRatings = Array.isArray(raw.trackRatings) ? raw.trackRatings : [];
    const trackRatings = rawRatings
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
      .map((r) => ({
        trackId: String(r.trackId || ''),
        rating: clampInt(r.rating, 0, 5, 0),
        lyricsOffsetMs: clampInt(r.lyricsOffsetMs, -60000, 60000, 0),
      }))
      .filter((r) => r.trackId.length > 0);

    const rawTheme =
      raw.theme && typeof raw.theme === 'object' ? (raw.theme as Partial<ThemeSettings>) : {};
    const rawDsp = raw.dsp && typeof raw.dsp === 'object' ? (raw.dsp as Record<string, unknown>) : {};
    const parsedDsp: Partial<DspSettings> = {
      ...(rawDsp as Partial<DspSettings>),
      activeAutoEqProfileId:
        typeof rawDsp.activeAutoEqProfileId === 'string' && rawDsp.activeAutoEqProfileId
          ? rawDsp.activeAutoEqProfileId
          : null,
    };

    return {
      playlists,
      eqPresets,
      theme: rawTheme,
      dsp: parsedDsp,
      trackRatings,
      updatedAtIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}
