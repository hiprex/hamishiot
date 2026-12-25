import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export interface GoogleUser {
  email: string;
  displayName: string | null;
  photoURL: string | null;
}

export const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.events',
] as const;

const firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
const firebaseAuth = getAuth(firebaseApp);

const provider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({ prompt: 'select_account' });

function cleanGoogleClientId(clientId?: string | null): string {
  return (clientId || '').trim().replace(/^["']|["']$/g, '').trim();
}

export function isValidGoogleClientId(clientId?: string | null): boolean {
  const cleaned = cleanGoogleClientId(clientId);
  return /^[0-9]+-[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/i.test(cleaned);
}

const initialClientId = cleanGoogleClientId(
  firebaseConfig.oAuthClientId || import.meta.env.VITE_GOOGLE_CLIENT_ID || ''
);

// Keep OAuth access token strictly in memory (never localStorage/sessionStorage)
let configuredGoogleClientId: string = isValidGoogleClientId(initialClientId)
  ? initialClientId
  : '';
let configuredGoogleError: string | null = null;
let cachedAccessToken: string | null = null;
let cachedUser: GoogleUser | null = null;
let isSigningIn = false;

type AuthListener = {
  onSuccess?: (user: GoogleUser, token: string) => void;
  onFailure?: () => void;
};
const listeners = new Set<AuthListener>();

function mapFirebaseUser(user: User): GoogleUser {
  return {
    email: (user.email || '').trim().toLowerCase(),
    displayName: user.displayName?.trim() || null,
    photoURL: user.photoURL?.trim() || null,
  };
}

let authStateSubscribed = false;
function ensureAuthListener(): void {
  if (authStateSubscribed || typeof window === 'undefined') return;
  authStateSubscribed = true;

  onAuthStateChanged(firebaseAuth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        const mapped = cachedUser ?? mapFirebaseUser(user);
        cachedUser = mapped;
        listeners.forEach((l) => l.onSuccess?.(mapped, cachedAccessToken!));
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        cachedUser = null;
        listeners.forEach((l) => l.onFailure?.());
      }
    } else {
      cachedAccessToken = null;
      cachedUser = null;
      listeners.forEach((l) => l.onFailure?.());
    }
  });
}

export function setGoogleClientId(clientId?: string | null): void {
  const trimmed = cleanGoogleClientId(clientId);
  if (isValidGoogleClientId(trimmed)) {
    configuredGoogleClientId = trimmed;
    configuredGoogleError = null;
  } else if (isValidGoogleClientId(firebaseConfig.oAuthClientId)) {
    configuredGoogleClientId = cleanGoogleClientId(firebaseConfig.oAuthClientId);
  }
}

export function setGoogleConfigError(errMsg?: string | null): void {
  if (isValidGoogleClientId(configuredGoogleClientId)) {
    configuredGoogleError = null;
    return;
  }
  configuredGoogleError = errMsg?.trim() || null;
}

export function getGoogleConfigError(): string | null {
  return configuredGoogleError;
}

export function getGoogleClientId(): string {
  return configuredGoogleClientId;
}

export function initGoogleAuth(
  onAuthSuccess?: (user: GoogleUser, token: string) => void,
  onAuthFailure?: () => void
) {
  ensureAuthListener();

  const entry: AuthListener = { onSuccess: onAuthSuccess, onFailure: onAuthFailure };
  listeners.add(entry);

  if (cachedUser && cachedAccessToken) {
    onAuthSuccess?.(cachedUser, cachedAccessToken);
  } else {
    onAuthFailure?.();
  }

  return () => {
    listeners.delete(entry);
  };
}

export async function googleSignIn(options?: {
  forceConsent?: boolean;
}): Promise<{
  user: GoogleUser;
  accessToken: string;
} | null> {
  if (typeof window === 'undefined') {
    throw new Error('Google OAuth זמין בדפדפן בלבד.');
  }

  ensureAuthListener();

  try {
    isSigningIn = true;
    let activeProvider = provider;
    if (options?.forceConsent) {
      activeProvider = new GoogleAuthProvider();
      for (const scope of SCOPES) {
        activeProvider.addScope(scope);
      }
      activeProvider.setCustomParameters({ prompt: 'consent select_account' });
    }
    const result = await signInWithPopup(firebaseAuth, activeProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('לא התקבל אסימון גישה מ-Google.');
    }

    const mappedUser = mapFirebaseUser(result.user);
    cachedAccessToken = credential.accessToken;
    cachedUser = mappedUser;
    listeners.forEach((l) => l.onSuccess?.(mappedUser, cachedAccessToken!));

    return { user: mappedUser, accessToken: cachedAccessToken };
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';

    if (
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request' ||
      code === 'auth/user-cancelled'
    ) {
      return null;
    }

    if (code === 'auth/popup-blocked') {
      throw new Error('חלון ההתחברות נחסם על ידי הדפדפן (popup).');
    }

    if (err instanceof Error) {
      throw err;
    }
    throw new Error('שגיאה בהתחברות עם Google.');
  } finally {
    isSigningIn = false;
  }
}

export function getGoogleAccessToken(): string | null {
  return cachedAccessToken;
}

export function clearGoogleAccessToken(): void {
  cachedAccessToken = null;
  cachedUser = null;
  listeners.forEach((l) => l.onFailure?.());
}

export async function googleSignOut(): Promise<void> {
  cachedAccessToken = null;
  cachedUser = null;
  listeners.forEach((l) => l.onFailure?.());
  await signOut(firebaseAuth).catch(() => undefined);
}
