import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatFirebaseAuthError,
  resolveFirebaseConfig,
  type FirebaseAppletConfig,
} from './firebaseAuthHelpers';

const BASE_CONFIG: FirebaseAppletConfig = {
  projectId: 'base-proj',
  appId: '1:123:web:abc',
  apiKey: 'base-key',
  authDomain: 'base-proj.firebaseapp.com',
  firestoreDatabaseId: 'base-db',
  storageBucket: 'base-proj.firebasestorage.app',
  messagingSenderId: '123',
};

test('resolveFirebaseConfig preserves base config when env overrides are unset or blank', () => {
  const resolved = resolveFirebaseConfig(BASE_CONFIG, {
    VITE_FIREBASE_API_KEY: '   ',
    VITE_FIREBASE_PROJECT_ID: undefined,
  });
  assert.deepEqual(resolved, BASE_CONFIG);
});

test('resolveFirebaseConfig applies non-empty VITE_FIREBASE_* overrides', () => {
  const resolved = resolveFirebaseConfig(BASE_CONFIG, {
    VITE_FIREBASE_API_KEY: 'local-key',
    VITE_FIREBASE_AUTH_DOMAIN: 'local-proj.firebaseapp.com',
    VITE_FIREBASE_PROJECT_ID: 'local-proj',
    VITE_FIREBASE_FIRESTORE_DATABASE_ID: '(default)',
  });

  assert.equal(resolved.apiKey, 'local-key');
  assert.equal(resolved.authDomain, 'local-proj.firebaseapp.com');
  assert.equal(resolved.projectId, 'local-proj');
  assert.equal(resolved.firestoreDatabaseId, '(default)');
  assert.equal(resolved.appId, '1:123:web:abc');
});

test('formatFirebaseAuthError gives actionable localhost guidance for common auth codes', () => {
  const domainMsg = formatFirebaseAuthError(
    { code: 'auth/unauthorized-domain' },
    'http://127.0.0.1:3000'
  );
  assert.match(domainMsg, /http:\/\/127\.0\.0\.1:3000/);
  assert.match(domainMsg, /http:\/\/localhost:3000/);
  assert.match(domainMsg, /Authorized domains/);

  const disabledMsg = formatFirebaseAuthError(
    new Error('Firebase: Error (auth/operation-not-allowed).')
  );
  assert.match(disabledMsg, /Sign-in method/);

  const cancelledMsg = formatFirebaseAuthError({ code: 'auth/popup-closed-by-user' });
  assert.match(cancelledMsg, /Test users/);
});
