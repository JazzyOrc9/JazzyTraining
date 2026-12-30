import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { Check, Copy, KeyRound, LogIn, RefreshCw, Sparkles, Watch } from 'lucide-react';
import type { BiometricRecord } from '../utils/readiness';

interface AppleHealthStatus {
  authenticated: boolean;
  configured: boolean;
  source: 'env' | 'personal' | 'signed_token' | 'none';
  endpointUrl: string;
  recordCount: number;
  lastSyncedAt: string | null;
  supportsPersistentToken?: boolean;
}

interface AppleWatchSyncTabProps {
  cloudUser: User | null;
  onSignInCloud: () => Promise<void>;
  onRecordsSynced: (records: BiometricRecord[], lastSyncedAt: string | null) => void;
}

const SAMPLE_SHORTCUT_JSON = `{
  "hrv_ms": 68.5,
  "rhr_bpm": 46,
  "sleep_hours": 7.5
}`;

function generateStrongSyncKey(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let out = 'jt_';
  for (let i = 0; i < bytes.length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function AppleWatchSyncTab({
  cloudUser,
  onSignInCloud,
  onRecordsSynced,
}: AppleWatchSyncTabProps) {
  const [status, setStatus] = useState<AppleHealthStatus | null>(null);
  const [isLoadingStatus, setIsLoadingStatus] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);

  const [newSecret, setNewSecret] = useState('');
  const [showRotateForm, setShowRotateForm] = useState(false);
  const [isSavingSecret, setIsSavingSecret] = useState(false);
  const [isGeneratingToken, setIsGeneratingToken] = useState(false);
  const [secretError, setSecretError] = useState<string | null>(null);
  const [lastSavedSecret, setLastSavedSecret] = useState<string | null>(null);

  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [refreshNotice, setRefreshNotice] = useState<string | null>(null);

  const getAuthHeaders = useCallback(async (): Promise<Record<string, string>> => {
    if (!cloudUser) return {};
    const token = await cloudUser.getIdToken();
    return { Authorization: `Bearer ${token}` };
  }, [cloudUser]);

  const loadStatus = useCallback(async () => {
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/apple-health/status', { headers });
      if (!res.ok) return;
      const data = (await res.json()) as AppleHealthStatus;
      setStatus(data);
    } catch {
      // Ignore transient network errors
    } finally {
      setIsLoadingStatus(false);
    }
  }, [getAuthHeaders]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setRefreshError(null);
    try {
      await onSignInCloud();
    } catch {
      setRefreshError('ההתחברות בוטלה או נחסמה. נסה שוב.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleGeneratePersistentToken = async () => {
    if (!cloudUser) return;
    setIsGeneratingToken(true);
    setSecretError(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/apple-health/generate-token', {
        method: 'POST',
        headers,
      });
      const json = (await res.json()) as { ok?: boolean; token?: string; error?: string };
      if (!res.ok || !json.token) {
        setSecretError(json.error || 'לא ניתן היה להנפיק מפתח סנכרון אישי.');
        return;
      }
      setLastSavedSecret(json.token);
      setShowRotateForm(false);
      await loadStatus();
    } catch {
      setSecretError('שגיאת תקשורת מול השרת.');
    } finally {
      setIsGeneratingToken(false);
    }
  };

  const handleSetupSecret = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cloudUser) return;
    const trimmed = newSecret.trim();
    if (trimmed.length < 10) {
      setSecretError('הזן מפתח סנכרון אישי של לפחות 10 תווים (או לחץ "צור מפתח").');
      return;
    }

    setIsSavingSecret(true);
    setSecretError(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/apple-health/setup-secret', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({ secret: trimmed }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        setSecretError(json.error || 'לא ניתן היה לשמור את מפתח הסנכרון.');
        return;
      }
      setLastSavedSecret(trimmed);
      setNewSecret('');
      setShowRotateForm(false);
      await loadStatus();
    } catch {
      setSecretError('שגיאת תקשורת מול השרת.');
    } finally {
      setIsSavingSecret(false);
    }
  };

  const handleRefresh = async () => {
    if (!cloudUser) return;
    setIsRefreshing(true);
    setRefreshError(null);
    setRefreshNotice(null);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch('/api/apple-health', { headers });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error || 'לא ניתן היה למשוך נתונים מהשרת.');
      }
      const data = (await res.json()) as {
        records: BiometricRecord[];
        lastSyncedAt: string | null;
      };
      if (data.records.length === 0) {
        setRefreshNotice('עדיין לא התקבלו נתונים חדשים מהאייפון שלך. הפעל את הקיצור באייפון ולחץ שוב.');
      } else {
        onRecordsSynced(data.records, data.lastSyncedAt);
        setRefreshNotice(`נטענו ומוזגו ${data.records.length} ימי מדידה מ-Apple Watch.`);
      }
      await loadStatus();
    } catch (err) {
      setRefreshError(err instanceof Error ? err.message : 'שגיאה ברענון נתוני Apple Watch.');
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleCopy = async (text: string, which: 'url' | 'json' | 'key') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'url') {
        setCopiedUrl(true);
        window.setTimeout(() => setCopiedUrl(false), 2000);
      } else if (which === 'json') {
        setCopiedJson(true);
        window.setTimeout(() => setCopiedJson(false), 2000);
      } else {
        setCopiedKey(true);
        window.setTimeout(() => setCopiedKey(false), 2000);
      }
    } catch {
      // Ignore clipboard restrictions
    }
  };

  const endpointUrl =
    status?.endpointUrl ||
    (typeof window !== 'undefined' ? `${window.location.origin}/api/apple-health` : '/api/apple-health');

  if (isLoadingStatus) {
    return <div className="h-24 rounded-2xl bg-white/[0.04] animate-pulse" />;
  }

  if (!cloudUser) {
    return (
      <div className="p-5 rounded-2xl bg-black border border-white/[0.09] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Watch className="w-4 h-4 text-[#c8ff2e] shrink-0" aria-hidden="true" />
            <span>סנכרון אישי מ-Apple Watch</span>
          </div>
          <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
            התחבר עם Google כדי לקבל מפתח סנכרון פרטי משלך ל-Apple Shortcuts או Health Auto Export — הנתונים נשמרים בחשבונך הפרטי בלבד ומסתנכרנים יחד עם Google Sheets אם תרצה.
          </p>
          {refreshError && <p className="mt-1.5 text-xs text-[#ff375f] font-medium">{refreshError}</p>}
        </div>

        <button
          type="button"
          onClick={() => void handleSignIn()}
          disabled={isSigningIn}
          className="min-h-[44px] px-5 py-2 rounded-full bg-[#c8ff2e] hover:bg-[#d7ff62] disabled:opacity-60 text-black text-sm font-extrabold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{isSigningIn ? 'מתחבר...' : 'התחבר עם Google'}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Watch className="w-4 h-4 text-[#c8ff2e] shrink-0" aria-hidden="true" />
            <span>סנכרון אישי מ-Apple Watch ({cloudUser.email})</span>
          </div>
          <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
            אוטומציית בוקר ב-Apple Shortcuts או Health Auto Export שולחת HRV, דופק מנוחה ושינה לחשבונך האישי, והם מתמזגים אוטומטית עם נתוני Google Sheets או הזנה ידנית.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {status?.configured && (
            <button
              type="button"
              onClick={() => setShowRotateForm((v) => !v)}
              className="min-h-[42px] px-3.5 py-2 rounded-full bg-white/[0.07] hover:bg-white/[0.13] text-zinc-200 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
            >
              {showRotateForm ? 'סגור' : 'החלף מפתח'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleRefresh()}
            disabled={isRefreshing}
            className="min-h-[42px] px-4 py-2 rounded-full bg-[#c8ff2e] hover:bg-[#d7ff62] disabled:opacity-60 text-black text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RefreshCw
              className={`w-4 h-4 shrink-0 ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{isRefreshing ? 'מרענן...' : 'רענן מהשעון'}</span>
          </button>
        </div>
      </div>

      {/* Personal Sync Key Setup / Rotation */}
      {(!status?.configured || showRotateForm) && (
        <div className="p-4 rounded-2xl bg-black border border-white/[0.09] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#ff9f0a]">
              <KeyRound className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                {status?.configured
                  ? 'החלפת מפתח הסנכרון האישי'
                  : 'שלב 1: הנפק מפתח סנכרון אישי לשעון שלך'}
              </span>
            </div>

            {status?.supportsPersistentToken && (
              <button
                type="button"
                disabled={isGeneratingToken}
                onClick={() => void handleGeneratePersistentToken()}
                className="min-h-[36px] px-4 py-1.5 rounded-full bg-[#c8ff2e] hover:bg-[#d7ff62] disabled:opacity-60 text-black text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {isGeneratingToken ? 'מנפיק מפתח...' : 'הנפק מפתח אישי קבוע (מומלץ)'}
                </span>
              </button>
            )}
          </div>
          <p className="text-xs text-zinc-400 leading-relaxed">
            המפתח הקבוע חתום אישית לחשבון שלך (ועמיד בפני הפעלה מחדש של השרת) כך שרק האייפון שלך יוכל לדחוף נתונים לחשבונך.
          </p>
          <form onSubmit={handleSetupSecret} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              dir="ltr"
              value={newSecret}
              onChange={(e) => setNewSecret(e.target.value)}
              placeholder="או הזן מפתח מותאם אישית (10+ תווים)"
              className="flex-1 min-h-[42px] px-4 py-2 rounded-full bg-[#0e0f12] border border-white/[0.12] text-sm font-mono text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#c8ff2e]"
            />
            <button
              type="button"
              onClick={() => setNewSecret(generateStrongSyncKey())}
              className="min-h-[42px] px-3.5 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              אקראי
            </button>
            <button
              type="submit"
              disabled={isSavingSecret || newSecret.trim().length < 10}
              className="min-h-[42px] px-5 py-2 rounded-full bg-white hover:bg-zinc-200 disabled:bg-white/[0.06] disabled:text-zinc-600 text-black text-sm font-extrabold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {isSavingSecret ? 'שומר...' : 'שמור מפתח'}
            </button>
          </form>
          {secretError && <p className="text-xs text-[#ff375f] font-medium">{secretError}</p>}
        </div>
      )}

      {lastSavedSecret && (
        <div className="p-3.5 rounded-2xl bg-[#30d158]/10 border border-[#30d158]/30 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[#8ff0a4] space-y-0.5 min-w-0">
            <div className="font-bold">המפתח נשמר! העתק אותו עכשיו לכותרת Authorization באייפון:</div>
            <code dir="ltr" className="font-mono text-white block truncate">
              Bearer {lastSavedSecret}
            </code>
          </div>
          <button
            type="button"
            onClick={() => void handleCopy(`Bearer ${lastSavedSecret}`, 'key')}
            className="min-h-[36px] px-3.5 py-1.5 rounded-full bg-[#30d158] text-black text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            {copiedKey ? (
              <>
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>הועתק</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>העתק Header</span>
              </>
            )}
          </button>
        </div>
      )}

      {/* Endpoint URL + Copy */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs text-zinc-400">
          <span className="font-semibold text-zinc-300">כתובת הסנכרון לאייפון (POST):</span>
          {status?.configured && (
            <span className="text-[#30d158] font-medium">
              {status.source === 'env' ? 'מאובטח דרך Secrets' : 'מפתח אישי פעיל'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <code
            dir="ltr"
            className="flex-1 min-h-[42px] px-4 py-2.5 rounded-full bg-black border border-white/[0.09] text-xs font-mono text-zinc-200 truncate flex items-center"
          >
            {endpointUrl}
          </code>
          <button
            type="button"
            onClick={() => void handleCopy(endpointUrl, 'url')}
            className="min-h-[42px] px-4 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-bold text-white flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {copiedUrl ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#c8ff2e]" aria-hidden="true" />
                <span>הועתק</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>העתק</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Quick 4-step iPhone Shortcuts Guide + JSON Template */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-2">
        <ol className="lg:col-span-7 space-y-1.5 text-xs text-zinc-300 leading-relaxed list-decimal list-inside">
          <li>
            באייפון, פתח <strong className="text-white">קיצורים (Shortcuts)</strong> ←{' '}
            <strong className="text-white">אוטומציה</strong> ← כל בוקר (למשל 07:30 או בעת השכמה).
          </li>
          <li>
            שלוף מ-<strong className="text-white">בריאות (Find Health Samples)</strong> את הערך האחרון של:{' '}
            <span className="text-[#64d2ff]">HRV (ms)</span>,{' '}
            <span className="text-[#ff375f]">Resting Heart Rate</span> ו-
            <span className="text-[#c8ff2e]">שעות שינה</span>.
          </li>
          <li>
            הוסף פעולת <strong className="text-white">Get Contents of URL</strong> לכתובת שלמעלה, בשיטת{' '}
            <code className="font-mono text-white">POST</code> וגוף <code className="font-mono text-white">JSON</code>.
          </li>
          <li>
            הוסף כותרת (Header):{' '}
            <code dir="ltr" className="font-mono text-[#c8ff2e]">
              Authorization: Bearer &lt;המפתח שלך&gt;
            </code>{' '}
            (תומך גם בפורמט של <strong className="text-white">Health Auto Export</strong>).
          </li>
        </ol>

        <div className="lg:col-span-5 flex flex-col justify-between gap-2 p-4 rounded-2xl bg-black border border-white/[0.08]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-zinc-400">דוגמת JSON לקיצור</span>
            <button
              type="button"
              onClick={() => void handleCopy(SAMPLE_SHORTCUT_JSON, 'json')}
              className="text-[11px] font-bold text-[#c8ff2e] hover:text-[#d7ff62] flex items-center gap-1 cursor-pointer"
            >
              {copiedJson ? (
                <>
                  <Check className="w-3 h-3" aria-hidden="true" />
                  <span>הועתק</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" aria-hidden="true" />
                  <span>העתק JSON</span>
                </>
              )}
            </button>
          </div>
          <pre
            dir="ltr"
            className="text-[11px] font-mono text-zinc-300 overflow-x-auto leading-relaxed"
          >
            {SAMPLE_SHORTCUT_JSON}
          </pre>
        </div>
      </div>

      {refreshNotice && <p className="text-xs text-[#c8ff2e] font-medium">{refreshNotice}</p>}
      {refreshError && <p className="text-xs text-[#ff375f] font-medium">{refreshError}</p>}
    </div>
  );
}
