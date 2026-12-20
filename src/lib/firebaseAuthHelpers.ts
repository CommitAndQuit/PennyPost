export interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
  measurementId?: string;
  oAuthClientId?: string;
  recaptchaSiteKey?: string;
}

export type FirebaseEnvOverrides = Partial<
  Record<
    | 'VITE_FIREBASE_API_KEY'
    | 'VITE_FIREBASE_AUTH_DOMAIN'
    | 'VITE_FIREBASE_PROJECT_ID'
    | 'VITE_FIREBASE_APP_ID'
    | 'VITE_FIREBASE_STORAGE_BUCKET'
    | 'VITE_FIREBASE_MESSAGING_SENDER_ID'
    | 'VITE_FIREBASE_FIRESTORE_DATABASE_ID',
    string
  >
>;

/** Merges optional VITE_FIREBASE_* env overrides onto the default firebase-applet-config.json values. */
export function resolveFirebaseConfig(
  baseConfig: FirebaseAppletConfig,
  env: FirebaseEnvOverrides = {}
): FirebaseAppletConfig {
  const pick = (override: string | undefined, fallback: string) => {
    const trimmed = override?.trim();
    return trimmed ? trimmed : fallback;
  };

  return {
    ...baseConfig,
    apiKey: pick(env.VITE_FIREBASE_API_KEY, baseConfig.apiKey),
    authDomain: pick(env.VITE_FIREBASE_AUTH_DOMAIN, baseConfig.authDomain),
    projectId: pick(env.VITE_FIREBASE_PROJECT_ID, baseConfig.projectId),
    appId: pick(env.VITE_FIREBASE_APP_ID, baseConfig.appId),
    storageBucket: pick(env.VITE_FIREBASE_STORAGE_BUCKET, baseConfig.storageBucket),
    messagingSenderId: pick(
      env.VITE_FIREBASE_MESSAGING_SENDER_ID,
      baseConfig.messagingSenderId
    ),
    firestoreDatabaseId: pick(
      env.VITE_FIREBASE_FIRESTORE_DATABASE_ID,
      baseConfig.firestoreDatabaseId
    ),
  };
}

function extractFirebaseErrorCode(error: unknown): string | null {
  if (error && typeof error === 'object' && 'code' in error && typeof error.code === 'string') {
    return error.code;
  }
  if (error instanceof Error) {
    const match = error.message.match(/\((auth\/[a-z0-9-]+)\)/i);
    if (match?.[1]) return match[1].toLowerCase();
  }
  return null;
}

/** Converts Firebase Auth error codes into actionable messages, especially for localhost setups. */
export function formatFirebaseAuthError(error: unknown, origin?: string): string {
  const code = extractFirebaseErrorCode(error);
  const currentOrigin = origin || (typeof window !== 'undefined' ? window.location.origin : '');

  switch (code) {
    case 'auth/unauthorized-domain':
      return `Origin${currentOrigin ? ` (${currentOrigin})` : ''} is not authorized in Firebase Auth. Open http://localhost:3000 or add this host under Firebase Console → Authentication → Settings → Authorized domains.`;
    case 'auth/operation-not-allowed':
      return 'Google Sign-In is disabled in Firebase Console. Enable the Google provider under Authentication → Sign-in method.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google Sign-In was cancelled before completion. If Google showed an access-blocked screen, add your Gmail under OAuth consent screen → Test users.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Google/Firebase Auth. Check your connection and retry.';
    case 'auth/invalid-api-key':
      return 'Invalid Firebase API key. Check firebase-applet-config.json or your VITE_FIREBASE_API_KEY in .env.local.';
    default:
      return error instanceof Error ? error.message : 'Google sign-in failed.';
  }
}

function cleanHumanName(candidate: unknown): string | null {
  if (typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed === 'On-Device Sandbox' || trimmed.includes('@')) {
    return null;
  }
  return trimmed;
}

/** Resolves a user's real display name from Firebase User, providerData, or Google OAuth profile claims. */
export function resolveGoogleDisplayName(params: {
  displayName?: string | null;
  providerData?: ReadonlyArray<{ displayName?: string | null }> | null;
  additionalProfile?: Record<string, unknown> | null;
}): string | null {
  const direct = cleanHumanName(params.displayName);
  if (direct) return direct;

  if (Array.isArray(params.providerData)) {
    for (const provider of params.providerData) {
      const fromProvider = cleanHumanName(provider?.displayName);
      if (fromProvider) return fromProvider;
    }
  }

  const profile = params.additionalProfile;
  if (profile && typeof profile === 'object') {
    const fullName = cleanHumanName(profile.name);
    if (fullName) return fullName;

    const given = cleanHumanName(profile.given_name);
    const family = cleanHumanName(profile.family_name);
    if (given && family) return `${given} ${family}`;
    if (given) return given;
  }

  return null;
}

/** Extracts a personalized first name for the greeting header, defaulting to "User" when unavailable. */
export function getGreetingFirstName(displayName?: string | null): string {
  const cleaned = cleanHumanName(displayName);
  if (!cleaned) return 'User';
  const firstToken = cleaned.split(/\s+/)[0];
  if (!firstToken) return 'User';
  return firstToken.charAt(0).toUpperCase() + firstToken.slice(1);
}

