import { initializeApp } from 'firebase/app';
import {
  getAdditionalUserInfo,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import rawFirebaseConfig from '../../firebase-applet-config.json';
import {
  formatFirebaseAuthError,
  resolveFirebaseConfig,
  resolveGoogleDisplayName,
  type FirebaseEnvOverrides,
} from './firebaseAuthHelpers';

// Profile, email, and read-only Gmail scopes for syncing transactions and personalizing user greeting
export const SCOPES = [
  'profile',
  'email',
  'https://www.googleapis.com/auth/gmail.readonly',
] as const;

const envOverrides: FirebaseEnvOverrides =
  (import.meta as { env?: FirebaseEnvOverrides }).env ?? {};
const firebaseConfig = resolveFirebaseConfig(rawFirebaseConfig, envOverrides);

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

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

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}

// Strictly in-memory OAuth access token cache (never written to localStorage/sessionStorage)
let cachedGmailAccessToken: string | null = null;
let isSigningIn = false;

const PENDING_SYNC_AFTER_REDIRECT_KEY = 'pennypost_pending_sync_after_redirect';

export function markPendingSyncAfterRedirect(): void {
  try {
    sessionStorage.setItem(PENDING_SYNC_AFTER_REDIRECT_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

export function consumePendingSyncAfterRedirect(): boolean {
  try {
    const val = sessionStorage.getItem(PENDING_SYNC_AFTER_REDIRECT_KEY);
    if (val === '1') {
      sessionStorage.removeItem(PENDING_SYNC_AFTER_REDIRECT_KEY);
      return true;
    }
  } catch {
    // ignore storage errors
  }
  return false;
}

export function getCachedGmailAccessToken(): string | null {
  return cachedGmailAccessToken;
}

export function clearCachedGmailAccessToken(): void {
  cachedGmailAccessToken = null;
}

async function fetchGoogleUserInfoName(accessToken: string): Promise<string | null> {
  try {
    const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Record<string, unknown>;
    return resolveGoogleDisplayName({ additionalProfile: data });
  } catch {
    return null;
  }
}

export function initFirebaseAuth(
  onUserSignedIn: (user: User, idToken: string, gmailAccessToken: string | null) => void,
  onUserSignedOut: () => void
): () => void {
  const redirectReady = getRedirectResult(auth)
    .then(async (result) => {
      if (result) {
        const credential = GoogleAuthProvider.credentialFromResult(result);
        if (credential?.accessToken) {
          cachedGmailAccessToken = credential.accessToken;
        }
        const additionalInfo = getAdditionalUserInfo(result);
        let resolvedName = resolveGoogleDisplayName({
          displayName: result.user.displayName,
          providerData: result.user.providerData,
          additionalProfile: additionalInfo?.profile ?? null,
        });
        if (!resolvedName && credential?.accessToken) {
          resolvedName = await fetchGoogleUserInfoName(credential.accessToken);
        }
        if (resolvedName && !result.user.displayName) {
          await updateProfile(result.user, { displayName: resolvedName }).catch(() => {});
        }
      }
    })
    .catch(() => {
      // Redirect errors are surfaced on explicit sign-in attempts
    });

  return onAuthStateChanged(auth, async (user) => {
    await redirectReady;
    if (user) {
      try {
        const idToken = await user.getIdToken();
        onUserSignedIn(user, idToken, cachedGmailAccessToken);
      } catch {
        cachedGmailAccessToken = null;
        if (!isSigningIn) onUserSignedOut();
      }
    } else {
      cachedGmailAccessToken = null;
      if (!isSigningIn) onUserSignedOut();
    }
  });
}

function buildGoogleProvider(options?: {
  selectAccount?: boolean;
  loginHint?: string | null;
}): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of SCOPES) {
    provider.addScope(scope);
  }
  const params: Record<string, string> = {};
  if (options?.loginHint) {
    params.login_hint = options.loginHint;
  }
  if (options?.selectAccount !== false) {
    params.prompt = 'select_account';
  }
  if (Object.keys(params).length > 0) {
    provider.setCustomParameters(params);
  }
  return provider;
}

export async function signInWithGoogleForGmailSync(options?: {
  selectAccount?: boolean;
  loginHint?: string | null;
  syncAfterRedirect?: boolean;
}): Promise<{
  user: User;
  idToken: string;
  gmailAccessToken: string;
  displayName: string | null;
}> {
  isSigningIn = true;
  const provider = buildGoogleProvider(options);
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google did not return a Gmail read-only access token. Please try again.');
    }

    cachedGmailAccessToken = credential.accessToken;
    const additionalInfo = getAdditionalUserInfo(result);
    let resolvedName = resolveGoogleDisplayName({
      displayName: result.user.displayName,
      providerData: result.user.providerData,
      additionalProfile: additionalInfo?.profile ?? null,
    });
    if (!resolvedName) {
      resolvedName = await fetchGoogleUserInfoName(credential.accessToken);
    }
    if (resolvedName && !result.user.displayName) {
      await updateProfile(result.user, { displayName: resolvedName }).catch(() => {});
    }

    const idToken = await result.user.getIdToken();

    return {
      user: result.user,
      idToken,
      gmailAccessToken: credential.accessToken,
      displayName: resolvedName,
    };
  } catch (err: unknown) {
    const code =
      err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
        ? err.code
        : null;
    if (code === 'auth/popup-blocked') {
      if (options?.syncAfterRedirect) {
        markPendingSyncAfterRedirect();
      }
      await signInWithRedirect(auth, provider);
      return new Promise(() => {});
    }
    throw new Error(formatFirebaseAuthError(err));
  } finally {
    isSigningIn = false;
  }
}

export async function signOutFirebase(): Promise<void> {
  cachedGmailAccessToken = null;
  await auth.signOut();
}
