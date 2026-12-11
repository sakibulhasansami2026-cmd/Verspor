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
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  APP_OWNER_EMAIL,
  isOwnerAdminEmail,
  sanitizeRemoteConfig,
  type AppRemoteConfig,
} from './appUpdates';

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

export async function signInOwnerWithGoogle(): Promise<User> {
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
    defaultAppStyle: clean.defaultAppStyle,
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
      updatedByEmail: user.email ?? APP_OWNER_EMAIL,
      updatedAtIso: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, PUBLIC_CONFIG_PATH);
  }
}
