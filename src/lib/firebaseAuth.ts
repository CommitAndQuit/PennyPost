import { initializeApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import rawFirebaseConfig from '../../firebase-applet-config.json';
import {
  formatFirebaseAuthError,
  resolveFirebaseConfig,
  type FirebaseEnvOverrides,
} from './firebaseAuthHelpers';

// Read-only Gmail scope for syncing transactions from a dedicated expense email account
export const SCOPES = ['https://www.googleapis.com/auth/gmail.readonly'] as const;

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

export function getCachedGmailAccessToken(): string | null {
  return cachedGmailAccessToken;
}

export function clearCachedGmailAccessToken(): void {
  cachedGmailAccessToken = null;
}

export function initFirebaseAuth(
  onUserSignedIn: (user: User, idToken: string, gmailAccessToken: string | null) => void,
  onUserSignedOut: () => void
): () => void {
  const redirectReady = getRedirectResult(auth)
    .then((result) => {
      if (result) {
        const credential = GoogleAuthProvider.credentialFromResult(result);
        if (credential?.accessToken) {
          cachedGmailAccessToken = credential.accessToken;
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

function buildGoogleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of SCOPES) {
    provider.addScope(scope);
  }
  // Always show account chooser so users can pick their dedicated expense Gmail account
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

export async function signInWithGoogleForGmailSync(): Promise<{
  user: User;
  idToken: string;
  gmailAccessToken: string;
}> {
  isSigningIn = true;
  const provider = buildGoogleProvider();
  try {
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Google did not return a Gmail read-only access token. Please try again.');
    }

    cachedGmailAccessToken = credential.accessToken;
    const idToken = await result.user.getIdToken();

    return {
      user: result.user,
      idToken,
      gmailAccessToken: credential.accessToken,
    };
  } catch (err: unknown) {
    const code =
      err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
        ? err.code
        : null;
    if (code === 'auth/popup-blocked') {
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
