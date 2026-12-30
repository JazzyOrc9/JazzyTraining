import {
  GoogleAuthProvider,
  browserPopupRedirectResolver,
  inMemoryPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import { parseBiometricRows, type BiometricRecord } from '../utils/readiness';
import { auth, isPersistenceInternalError, signOutFirebase } from './firebase';

export const SCOPES = ['https://www.googleapis.com/auth/spreadsheets.readonly'];

const provider = new GoogleAuthProvider();
SCOPES.forEach((scope) => provider.addScope(scope));
provider.setCustomParameters({ prompt: 'select_account' });

// In-memory token cache ONLY (never stored in localStorage or sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
};

export const googleSignIn = async (): Promise<{ user: User; accessToken: string }> => {
  try {
    isSigningIn = true;
    let result;
    try {
      result = await signInWithPopup(auth, provider, browserPopupRedirectResolver);
    } catch (err) {
      if (isPersistenceInternalError(err)) {
        await setPersistence(auth, inMemoryPersistence);
        result = await signInWithPopup(auth, provider, browserPopupRedirectResolver);
      } else {
        throw err;
      }
    }
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('לא התקבל אסימון גישה מ-Google. נסה להתחבר שוב.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = (): string | null => cachedAccessToken;

export const disconnectSheetsSession = (): void => {
  cachedAccessToken = null;
};

export const logoutGoogle = async (): Promise<void> => {
  cachedAccessToken = null;
  await signOutFirebase();
};

export function extractSpreadsheetId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // Match standard Google Sheets URL: /spreadsheets/d/{ID}/...
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch?.[1]) {
    return urlMatch[1];
  }

  // Raw spreadsheet ID (usually 25-60 alphanumeric/dash/underscore chars)
  if (/^[a-zA-Z0-9-_]{15,}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

export class SheetsApiError extends Error {
  public readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export interface SheetSyncResult {
  spreadsheetTitle: string;
  firstSheetTitle: string;
  records: BiometricRecord[];
  syncedAt: Date;
}

/**
 * Dynamically inspects spreadsheet metadata to find the FIRST sheet tab name
 * (never assumes "Sheet1") and fetches its biometric rows.
 */
export async function fetchFirstSheetBiometrics(
  spreadsheetId: string,
  accessToken: string
): Promise<SheetSyncResult> {
  const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}?fields=properties.title,sheets.properties.title`;

  const metaRes = await fetch(metaUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (metaRes.status === 401) {
    cachedAccessToken = null;
    throw new SheetsApiError('פג תוקף ההתחברות ל-Google. יש להתחבר מחדש.', 401);
  }
  if (metaRes.status === 403) {
    throw new SheetsApiError('אין הרשאת קריאה לגיליון זה. ודא שהתחברת עם החשבון הנכון.', 403);
  }
  if (metaRes.status === 404) {
    throw new SheetsApiError('הגיליון לא נמצא. בדוק שהקישור או מזהה הגיליון תקינים.', 404);
  }
  if (!metaRes.ok) {
    throw new SheetsApiError(`שגיאה בטעינת פרטי הגיליון (${metaRes.status}).`, metaRes.status);
  }

  const metaJson = (await metaRes.json()) as {
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  };

  const spreadsheetTitle = metaJson.properties?.title || 'Google Sheet';
  const firstSheetTitle = metaJson.sheets?.[0]?.properties?.title;

  if (!firstSheetTitle) {
    throw new SheetsApiError('לא נמצא גיליון ראשון בקובץ שנבחר.', 400);
  }

  const escapedTitle = firstSheetTitle.replace(/'/g, "''");
  const range = encodeURIComponent(`'${escapedTitle}'!A1:Z500`);
  const valuesUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    spreadsheetId
  )}/values/${range}`;

  const valuesRes = await fetch(valuesUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (valuesRes.status === 401) {
    cachedAccessToken = null;
    throw new SheetsApiError('פג תוקף ההתחברות ל-Google. יש להתחבר מחדש.', 401);
  }
  if (!valuesRes.ok) {
    throw new SheetsApiError(`שגיאה בקריאת נתוני הגיליון (${valuesRes.status}).`, valuesRes.status);
  }

  const valuesJson = (await valuesRes.json()) as { values?: string[][] };
  const records = parseBiometricRows(valuesJson.values ?? []);

  return {
    spreadsheetTitle,
    firstSheetTitle,
    records,
    syncedAt: new Date(),
  };
}
