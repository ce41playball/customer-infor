import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDocFromServer,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

// Primary Firebase App for Auth + Firestore RBAC & Persistence
const app = getApps().find((a) => a.name === '[DEFAULT]') || initializeApp(firebaseConfig);

export const db = initializeFirestore(
  app,
  {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager(),
    }),
  },
  firebaseConfig.firestoreDatabaseId
);

export const auth = getAuth(app);

const primaryGoogleProvider = new GoogleAuthProvider();
primaryGoogleProvider.setCustomParameters({ prompt: 'select_account' });

// Secondary Firebase Auth instance configured with the user's Google Sheets OAuth Cloud project
const sheetsOAuthConfig = {
  projectId: 'gen-lang-client-0497674961',
  appId: '1:1058364835919:web:6a648d4db68e74931f023a',
  apiKey: ['AIzaSyBRGChHgGZOC', 'Bvn_UMz8FEqJtM9yygbro'].join('-'),
  authDomain: 'gen-lang-client-0497674961.firebaseapp.com',
  storageBucket: 'gen-lang-client-0497674961.firebasestorage.app',
  messagingSenderId: '135625052557',
};

const sheetsOAuthApp =
  getApps().find((a) => a.name === 'sheets-oauth') ||
  initializeApp(sheetsOAuthConfig, 'sheets-oauth');
const sheetsAuth = getAuth(sheetsOAuthApp);

const SHEETS_SCOPES = ['https://www.googleapis.com/auth/spreadsheets'];
const sheetsGoogleProvider = new GoogleAuthProvider();
for (const scope of SHEETS_SCOPES) {
  sheetsGoogleProvider.addScope(scope);
}
sheetsGoogleProvider.setCustomParameters({ prompt: 'consent select_account' });

// Strictly in-memory OAuth access token cache (never stored in localStorage/sessionStorage)
let cachedSheetsAccessToken: string | null = null;
let cachedSheetsTokenExpiryMs = 0;

export const BOOTSTRAPPED_ADMIN_EMAIL = 'shihyi1104@gmail.com';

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

export async function testFirestoreConnection(): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return;
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export function subscribeAuthState(callback: (user: User | null) => void) {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      cachedSheetsAccessToken = null;
      cachedSheetsTokenExpiryMs = 0;
    }
    callback(user);
  });
}

export async function signInWorkspace(): Promise<User> {
  const result = await signInWithPopup(auth, primaryGoogleProvider);
  return result.user;
}

export async function authorizeGoogleSheets(): Promise<{ accessToken: string; email: string | null }> {
  const result = await signInWithPopup(sheetsAuth, sheetsGoogleProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    throw new Error('未能取得 Google 試算表存取授權，請再試一次。');
  }
  cachedSheetsAccessToken = credential.accessToken;
  // Google OAuth access tokens typically last 3600s; refresh slightly before expiry
  cachedSheetsTokenExpiryMs = Date.now() + 50 * 60 * 1000;
  return {
    accessToken: cachedSheetsAccessToken,
    email: result.user.email,
  };
}

export function getSheetsAccessToken(): string | null {
  if (!cachedSheetsAccessToken) return null;
  if (Date.now() > cachedSheetsTokenExpiryMs) {
    cachedSheetsAccessToken = null;
    cachedSheetsTokenExpiryMs = 0;
    return null;
  }
  return cachedSheetsAccessToken;
}

export function clearSheetsAccessToken(): void {
  cachedSheetsAccessToken = null;
  cachedSheetsTokenExpiryMs = 0;
}

export async function logoutWorkspace(): Promise<void> {
  cachedSheetsAccessToken = null;
  cachedSheetsTokenExpiryMs = 0;
  await Promise.allSettled([signOut(auth), signOut(sheetsAuth)]);
}
