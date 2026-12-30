import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Activity,
  ArrowRight,
  Check,
  HeartPulse,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  Sheet,
  Upload,
  Watch,
} from 'lucide-react';
import {
  disconnectSheetsSession,
  extractSpreadsheetId,
  fetchFirstSheetBiometrics,
  googleSignIn,
  initAuth,
  SheetsApiError,
} from '../services/googleSheetsAuth';
import type { UserReadinessSettings } from '../services/workoutStorage';
import {
  assessReadiness,
  computeRollingBaselineForDate,
  formatHebrewDate,
  parseBiometricCsv,
  type BiometricRecord,
  type ReadinessAssessment,
  type ReadinessTier,
} from '../utils/readiness';
import { AppleWatchSyncTab } from './AppleWatchSyncTab';

type SyncTab = 'apple_watch' | 'sheets' | 'manual' | 'csv';

export interface ReadinessSummary {
  score: number;
  tier: ReadinessTier;
  tierLabel: string;
  date: string;
}

interface ReadinessPanelProps {
  records: BiometricRecord[];
  settings: UserReadinessSettings;
  cloudUser: User | null;
  onSignInCloud: () => Promise<void>;
  onMergeRecords: (
    incoming: BiometricRecord[],
    settingsPatch?: Partial<UserReadinessSettings>
  ) => void;
  onBackToWorkouts?: () => void;
}

function getTierStyles(tier: ReadinessTier) {
  switch (tier) {
    case 'optimal':
      return { text: 'text-[#c8ff2e]', stroke: '#c8ff2e' };
    case 'good':
      return { text: 'text-[#64d2ff]', stroke: '#64d2ff' };
    case 'caution':
      return { text: 'text-[#ff9f0a]', stroke: '#ff9f0a' };
    case 'recovery':
      return { text: 'text-[#ff375f]', stroke: '#ff375f' };
  }
}

function getMetricBarColor(score: number): string {
  if (score >= 80) return 'bg-[#c8ff2e]';
  if (score >= 60) return 'bg-[#64d2ff]';
  if (score >= 40) return 'bg-[#ff9f0a]';
  return 'bg-[#ff375f]';
}

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatSourceLabel(source?: BiometricRecord['source']): string {
  switch (source) {
    case 'apple_watch':
      return 'Apple Watch';
    case 'sheets':
      return 'Google Sheets';
    case 'csv':
      return 'CSV';
    case 'manual':
      return 'הזנה ידנית';
    default:
      return 'נתוני מוכנות';
  }
}

export function ReadinessPanel({
  records,
  settings,
  cloudUser,
  onSignInCloud,
  onMergeRecords,
  onBackToWorkouts,
}: ReadinessPanelProps) {
  const [syncTab, setSyncTab] = useState<SyncTab>('sheets');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  // Google Sheets OAuth & Sync State
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [sheetsUser, setSheetsUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [sheetInput, setSheetInput] = useState<string>(settings.googleSheetInput || '');
  const [isSyncingSheet, setIsSyncingSheet] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  // Quick Manual Entry State
  const [manualDate, setManualDate] = useState<string>(() => getTodayIsoDate());
  const [manualHrv, setManualHrv] = useState<string>('65');
  const [manualRhr, setManualRhr] = useState<string>('54');
  const [manualSleep, setManualSleep] = useState<string>('7.5');
  const [manualSavedNotice, setManualSavedNotice] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setSheetInput(settings.googleSheetInput || '');
  }, [settings.googleSheetInput]);

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, token) => {
        setSheetsUser(signedInUser);
        setAccessToken(token);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
      },
      () => {
        setSheetsUser(null);
        setAccessToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, []);

  const syncFromGoogleSheet = useCallback(
    async (rawSheet: string, tokenToUse: string) => {
      const sheetId = extractSpreadsheetId(rawSheet);
      if (!sheetId) {
        setSyncError('נא להדביק קישור תקין ל-Google Sheets או מזהה גיליון.');
        return;
      }

      setIsSyncingSheet(true);
      setSyncError(null);
      setSyncNotice(null);

      try {
        const result = await fetchFirstSheetBiometrics(sheetId, tokenToUse);
        if (result.records.length === 0) {
          setSyncError(
            `הגיליון "${result.spreadsheetTitle}" (${result.firstSheetTitle}) נטען אך לא נמצאו בו שורות תקינות של HRV, דופק מנוחה ושינה.`
          );
          return;
        }

        const tagged: BiometricRecord[] = result.records.map((r) => ({
          ...r,
          source: 'sheets',
        }));

        onMergeRecords(tagged, {
          googleSheetInput: rawSheet.trim(),
          googleSheetTitle: `${result.spreadsheetTitle} (${result.firstSheetTitle})`,
          lastSyncedAt: result.syncedAt.toISOString(),
        });
        setSelectedDate(tagged[tagged.length - 1].date);
        setSyncNotice(
          `סונכרנו ומוזגו ${tagged.length} ימי מדידה מהגיליון "${result.spreadsheetTitle}".`
        );
      } catch (err) {
        if (err instanceof SheetsApiError && err.status === 401) {
          setAccessToken(null);
          setNeedsAuth(true);
          setAuthNotice(err.message);
        } else {
          setSyncError(
            err instanceof Error ? err.message : 'אירעה שגיאה בסנכרון מול Google Sheets.'
          );
        }
      } finally {
        setIsSyncingSheet(false);
      }
    },
    [onMergeRecords]
  );

  const handleGoogleLogin = async () => {
    setIsLoggingIn(true);
    setAuthNotice(null);
    setSyncError(null);
    try {
      const result = await googleSignIn();
      setSheetsUser(result.user);
      setAccessToken(result.accessToken);
      setNeedsAuth(false);

      if (sheetInput.trim()) {
        void syncFromGoogleSheet(sheetInput, result.accessToken);
      }
    } catch {
      setAuthNotice('ההתחברות בוטלה או נחסמה. ודא שחלונות קופצים מאושרים ונסה שוב.');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogoutSheets = () => {
    disconnectSheetsSession();
    setSheetsUser(null);
    setAccessToken(null);
    setNeedsAuth(true);
    setSyncError(null);
    setSyncNotice(null);
  };

  const handleCsvUpload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseBiometricCsv(text);
      if (parsed.length === 0) {
        setSyncError('קובץ ה-CSV לא הכיל עמודות מזוהות (date, hrv_ms, RHR_bpm, Sleep_hours).');
        return;
      }
      setSyncError(null);
      const tagged: BiometricRecord[] = parsed.map((r) => ({ ...r, source: 'csv' }));
      onMergeRecords(tagged, { lastSyncedAt: new Date().toISOString() });
      setSelectedDate(tagged[tagged.length - 1].date);
      setSyncNotice(`יובאו ומוזגו ${tagged.length} ימי מדידה מקובץ ${file.name}.`);
    } catch {
      setSyncError('לא ניתן לקרוא את קובץ ה-CSV שנבחר.');
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const hrvMs = Number(manualHrv.replace(',', '.'));
    const rhrBpm = Number(manualRhr.replace(',', '.'));
    const sleepHours = Number(manualSleep.replace(',', '.'));

    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(manualDate) ||
      !Number.isFinite(hrvMs) ||
      hrvMs < 5 ||
      hrvMs > 300 ||
      !Number.isFinite(rhrBpm) ||
      rhrBpm < 25 ||
      rhrBpm > 180 ||
      !Number.isFinite(sleepHours) ||
      sleepHours < 0 ||
      sleepHours > 24
    ) {
      setSyncError('בדוק את הערכים: HRV (5–300), דופק מנוחה (25–180), שינה (0–24 שעות).');
      return;
    }

    setSyncError(null);
    const baseline = computeRollingBaselineForDate(records, manualDate, hrvMs, rhrBpm);
    const entry: BiometricRecord = {
      date: manualDate,
      hrvMs: Math.round(hrvMs * 10) / 10,
      hrv30dAvg: baseline.hrv30dAvg,
      rhrBpm: Math.round(rhrBpm * 10) / 10,
      rhr30dAvg: baseline.rhr30dAvg,
      sleepHours: Math.round(sleepHours * 100) / 100,
      source: 'manual',
    };

    onMergeRecords([entry], { lastSyncedAt: new Date().toISOString() });
    setSelectedDate(manualDate);
    setManualSavedNotice(`מדדי ${formatHebrewDate(manualDate)} נשמרו בהצלחה.`);
    window.setTimeout(() => setManualSavedNotice(null), 3000);
  };

  const assessments: ReadinessAssessment[] = useMemo(
    () => records.map((rec) => assessReadiness(rec)),
    [records]
  );

  const activeIndex = useMemo(() => {
    if (assessments.length === 0) return -1;
    if (!selectedDate) return assessments.length - 1;
    const found = assessments.findIndex((a) => a.record.date === selectedDate);
    return found >= 0 ? found : assessments.length - 1;
  }, [assessments, selectedDate]);

  const activeAssessment = activeIndex >= 0 ? assessments[activeIndex] : null;
  const previousAssessment = activeIndex > 0 ? assessments[activeIndex - 1] : null;
  const dayDelta =
    activeAssessment && previousAssessment
      ? activeAssessment.score - previousAssessment.score
      : null;

  const hasSheetConnected = Boolean(
    settings.googleSheetInput || records.some((r) => r.source === 'sheets')
  );
  const hasWatchConnected = Boolean(
    settings.appleWatchEnabled || records.some((r) => r.source === 'apple_watch')
  );

  // Apple Watch Style Concentric 3-Ring Geometry
  const size = 212;
  const rOuter = 94;
  const rMiddle = 76;
  const rInner = 58;
  const cOuter = 2 * Math.PI * rOuter;
  const cMiddle = 2 * Math.PI * rMiddle;
  const cInner = 2 * Math.PI * rInner;

  const tierStyles = activeAssessment
    ? getTierStyles(activeAssessment.tier)
    : getTierStyles('good');

  const recentAssessments = assessments.slice(-7);

  return (
    <div className="space-y-6">
      {/* Studio Readiness Hero Card */}
      <section
        aria-label="מדד מוכנות והתאוששות"
        className="bg-[#0e0f12] border border-white/[0.08] rounded-[28px] p-6 sm:p-8 space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs font-semibold text-zinc-400">
              {activeAssessment
                ? `${formatSourceLabel(activeAssessment.record.source)} · ${formatHebrewDate(activeAssessment.record.date)}`
                : 'מדד התאוששות אישי'}
            </div>
            <h1 className="mt-1 text-2xl sm:text-3xl font-black text-white tracking-tight">
              מוכנות והתאוששות
            </h1>
          </div>

          {onBackToWorkouts && (
            <button
              type="button"
              onClick={onBackToWorkouts}
              className="min-h-[44px] px-5 py-2 rounded-full bg-white hover:bg-zinc-200 active:scale-[0.98] text-black text-sm font-extrabold flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap"
            >
              <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>חזור לאימונים</span>
            </button>
          )}
        </div>

        {isSyncingSheet && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-pulse">
            <div className="lg:col-span-5 h-52 rounded-2xl bg-white/[0.05]" />
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="h-44 rounded-2xl bg-white/[0.05]" />
              <div className="h-44 rounded-2xl bg-white/[0.05]" />
              <div className="h-44 rounded-2xl bg-white/[0.05]" />
            </div>
          </div>
        )}

        {/* Clean Multi-User Empty State (never displays another user's private CSV) */}
        {!isSyncingSheet && !activeAssessment && (
          <div className="rounded-2xl bg-black/70 border border-white/[0.08] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div className="space-y-2 max-w-xl">
              <div className="text-base sm:text-lg font-extrabold text-white">
                חבר את מדדי ההתאוששות האישיים שלך
              </div>
              <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
                המדד האישי שלך מבוסס על HRV, דופק מנוחה ושעות שינה מול ממוצע 30 יום. תוכל לחבר למטה
                גיליון <strong className="text-white">Google Sheets</strong> אישי,{' '}
                <strong className="text-white">Apple Watch</strong>, שניהם יחד (הנתונים מתמזגים לפי
                תאריך), או להזין מדד יומי ידנית.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setSyncTab('sheets')}
                className="min-h-[44px] px-4 py-2 rounded-full bg-[#c8ff2e] hover:bg-[#d7ff62] text-black text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
              >
                <Sheet className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>חבר Google Sheet</span>
              </button>
              <button
                type="button"
                onClick={() => setSyncTab('apple_watch')}
                className="min-h-[44px] px-4 py-2 rounded-full bg-white/[0.09] hover:bg-white/[0.15] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <Watch className="w-4 h-4 text-[#c8ff2e] shrink-0" aria-hidden="true" />
                <span>חבר Apple Watch</span>
              </button>
              <button
                type="button"
                onClick={() => setSyncTab('manual')}
                className="min-h-[44px] px-4 py-2 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>הזנה מהירה</span>
              </button>
            </div>
          </div>
        )}

        {!isSyncingSheet && activeAssessment && (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
              {/* Apple Watch Concentric 3-Ring Gauge + Recommendation */}
              <div className="lg:col-span-6 flex flex-col sm:flex-row items-center sm:items-start gap-6">
                <div className="relative flex items-center justify-center shrink-0">
                  <svg
                    width={size}
                    height={size}
                    viewBox={`0 0 ${size} ${size}`}
                    className="-rotate-90"
                    aria-hidden="true"
                  >
                    <circle
                      cx={size / 2}
                      cy={size / 2}
                      r={rOuter}
                      fill="none"
                      stroke="rgba(255,255,255,0.08)"
                      strokeWidth="12"
                    />
                    <circle
                      cx={size / 2}
                      cy={size / 2}
                      r={rOuter}
                      fill="none"
                      stroke={tierStyles.stroke}
                      strokeWidth="12"
                      strokeLinecap="round"
                      strokeDasharray={cOuter}
                      strokeDashoffset={cOuter * (1 - activeAssessment.score / 100)}
                      className="transition-[stroke-dashoffset,stroke] duration-500 ease-out"
                    />

                    <circle
                      cx={size / 2}
                      cy={size / 2}
                      r={rMiddle}
                      fill="none"
                      stroke="rgba(100,210,255,0.12)"
                      strokeWidth="10"
                    />
                    <circle
                      cx={size / 2}
                      cy={size / 2}
                      r={rMiddle}
                      fill="none"
                      stroke="#64d2ff"
                      strokeWidth="10"
                      strokeLinecap="round"
                      strokeDasharray={cMiddle}
                      strokeDashoffset={cMiddle * (1 - activeAssessment.hrvScore / 100)}
                      className="transition-[stroke-dashoffset] duration-500 ease-out"
                    />

                    <circle
                      cx={size / 2}
                      cy={size / 2}
                      r={rInner}
                      fill="none"
                      stroke="rgba(200,255,46,0.12)"
                      strokeWidth="10"
                    />
                    <circle
                      cx={size / 2}
                      cy={size / 2}
                      r={rInner}
                      fill="none"
                      stroke="#c8ff2e"
                      strokeWidth="10"
                      strokeLinecap="round"
                      strokeDasharray={cInner}
                      strokeDashoffset={cInner * (1 - activeAssessment.sleepScore / 100)}
                      className="transition-[stroke-dashoffset] duration-500 ease-out"
                    />
                  </svg>

                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="font-mono tabular-nums text-4xl font-black text-white leading-none">
                      {activeAssessment.score}
                    </span>
                    <span className="mt-1 text-[11px] font-semibold text-zinc-400">
                      מוכנות
                    </span>
                  </div>
                </div>

                <div className="text-center sm:text-right min-w-0 pt-1">
                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-2.5 gap-y-1">
                    <span className={`text-xl font-black ${tierStyles.text}`}>
                      {activeAssessment.tierLabel}
                    </span>
                    <span aria-hidden="true" className="text-zinc-700">
                      ·
                    </span>
                    <span className="text-sm font-bold text-white">
                      {activeAssessment.suggestedIntensity}
                    </span>
                  </div>

                  <p className="mt-3 text-sm sm:text-base text-zinc-300 leading-relaxed">
                    {activeAssessment.recommendation}
                  </p>

                  {dayDelta !== null && (
                    <div className="mt-3 text-xs font-mono tabular-nums font-semibold">
                      <span
                        className={
                          dayDelta > 0
                            ? 'text-[#c8ff2e]'
                            : dayDelta < 0
                              ? 'text-[#ff375f]'
                              : 'text-zinc-400'
                        }
                      >
                        {dayDelta > 0 ? `+${dayDelta}` : dayDelta} נק׳ מהיום הקודם
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* 3 Biometric Signals */}
              <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-3 gap-5 pt-5 lg:pt-0 border-t lg:border-t-0 lg:border-r border-white/[0.07] lg:pr-6">
                {/* HRV */}
                <div className="flex flex-col justify-between gap-2.5">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span className="flex items-center gap-1.5 font-bold text-white">
                      <Activity className="w-3.5 h-3.5 text-[#64d2ff]" aria-hidden="true" />
                      HRV
                    </span>
                    <span
                      dir="ltr"
                      className={`font-mono tabular-nums font-bold ${
                        activeAssessment.hrvDeltaPct <= -15
                          ? 'text-[#ff375f]'
                          : activeAssessment.hrvDeltaPct >= 0
                            ? 'text-[#c8ff2e]'
                            : 'text-[#ff9f0a]'
                      }`}
                    >
                      {activeAssessment.hrvDeltaPct > 0
                        ? `+${activeAssessment.hrvDeltaPct}%`
                        : `${activeAssessment.hrvDeltaPct}%`}
                    </span>
                  </div>

                  <div dir="ltr" className="text-right font-mono tabular-nums text-2xl font-black text-white">
                    {activeAssessment.record.hrvMs.toFixed(1)}{' '}
                    <span className="text-xs font-medium text-zinc-400">ms</span>
                  </div>

                  <div className="h-1.5 w-full bg-white/[0.08] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${getMetricBarColor(activeAssessment.hrvScore)}`}
                      style={{ width: `${activeAssessment.hrvScore}%` }}
                    />
                  </div>

                  <div className="text-[11px] text-zinc-400 font-mono tabular-nums">
                    ממוצע 30 יום: {activeAssessment.record.hrv30dAvg.toFixed(1)} ms
                  </div>
                </div>

                {/* RHR */}
                <div className="flex flex-col justify-between gap-2.5 sm:border-r sm:border-white/[0.07] sm:pr-4">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span className="flex items-center gap-1.5 font-bold text-white">
                      <HeartPulse className="w-3.5 h-3.5 text-[#ff375f]" aria-hidden="true" />
                      דופק מנוחה
                    </span>
                    <span
                      dir="ltr"
                      className={`font-mono tabular-nums font-bold ${
                        activeAssessment.rhrDeltaBpm >= 5
                          ? 'text-[#ff375f]'
                          : activeAssessment.rhrDeltaBpm <= 0
                            ? 'text-[#c8ff2e]'
                            : 'text-[#ff9f0a]'
                      }`}
                    >
                      {activeAssessment.rhrDeltaBpm > 0
                        ? `+${Math.round(activeAssessment.rhrDeltaBpm)}`
                        : Math.round(activeAssessment.rhrDeltaBpm)}{' '}
                      bpm
                    </span>
                  </div>

                  <div dir="ltr" className="text-right font-mono tabular-nums text-2xl font-black text-white">
                    {Math.round(activeAssessment.record.rhrBpm)}{' '}
                    <span className="text-xs font-medium text-zinc-400">bpm</span>
                  </div>

                  <div className="h-1.5 w-full bg-white/[0.08] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${getMetricBarColor(activeAssessment.rhrScore)}`}
                      style={{ width: `${activeAssessment.rhrScore}%` }}
                    />
                  </div>

                  <div className="text-[11px] text-zinc-400 font-mono tabular-nums">
                    ממוצע 30 יום: {Math.round(activeAssessment.record.rhr30dAvg)} bpm
                  </div>
                </div>

                {/* Sleep */}
                <div className="flex flex-col justify-between gap-2.5 sm:border-r sm:border-white/[0.07] sm:pr-4">
                  <div className="flex items-center justify-between text-xs text-zinc-400">
                    <span className="flex items-center gap-1.5 font-bold text-white">
                      <Moon className="w-3.5 h-3.5 text-[#c8ff2e]" aria-hidden="true" />
                      שינה
                    </span>
                    <span className="font-mono tabular-nums font-bold text-zinc-300">
                      {activeAssessment.sleepScore}/100
                    </span>
                  </div>

                  <div className="font-mono tabular-nums text-2xl font-black text-white">
                    {activeAssessment.sleepFormatted}
                  </div>

                  <div className="h-1.5 w-full bg-white/[0.08] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${getMetricBarColor(activeAssessment.sleepScore)}`}
                      style={{ width: `${activeAssessment.sleepScore}%` }}
                    />
                  </div>

                  <div className="text-[11px] text-zinc-400 font-mono tabular-nums">
                    יעד מיטבי: 7:30 ש׳
                  </div>
                </div>
              </div>
            </div>

            {/* Recent Days Switcher */}
            {recentAssessments.length > 1 && (
              <div className="pt-5 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-semibold text-zinc-400">
                  השוואת ימים אחרונים ({recentAssessments.length}):
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {recentAssessments.map((item) => {
                    const isSelected = item.record.date === activeAssessment.record.date;
                    const styles = getTierStyles(item.tier);
                    return (
                      <button
                        key={item.record.date}
                        type="button"
                        onClick={() => setSelectedDate(item.record.date)}
                        aria-pressed={isSelected}
                        className={`min-h-[38px] px-3.5 py-1.5 rounded-full border text-xs font-mono tabular-nums flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e] ${
                          isSelected
                            ? 'bg-white/[0.12] border-white/30 text-white font-bold'
                            : 'bg-black border-white/[0.08] text-zinc-400 hover:text-white hover:border-white/20'
                        }`}
                      >
                        <span>{formatHebrewDate(item.record.date)}</span>
                        <span aria-hidden="true" className="text-zinc-600">
                          ·
                        </span>
                        <span className={`font-bold ${styles.text}`}>{item.score}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {/* Personal Data Sources Studio Card (supports Google Sheet, Apple Watch, BOTH, Manual, CSV) */}
      <section
        aria-label="מקורות נתונים אישיים"
        className="bg-[#0e0f12] border border-white/[0.08] rounded-[28px] p-6 sm:p-8 space-y-5"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/[0.07]">
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-white">
              מקורות נתונים אישיים
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-zinc-400">
              <span>ניתן לחבר Google Sheet, Apple Watch או שניהם יחד</span>
              {(hasSheetConnected || hasWatchConnected) && (
                <>
                  <span aria-hidden="true" className="text-zinc-700">
                    ·
                  </span>
                  <span className="text-[#c8ff2e] font-semibold">
                    מחובר:{' '}
                    {[
                      hasSheetConnected ? 'Google Sheets' : null,
                      hasWatchConnected ? 'Apple Watch' : null,
                    ]
                      .filter(Boolean)
                      .join(' + ')}
                  </span>
                </>
              )}
            </div>
          </div>

          <div
            role="tablist"
            aria-label="בחירת מקור נתונים"
            className="inline-grid grid-cols-4 gap-1 p-1 bg-black border border-white/[0.08] rounded-full shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={syncTab === 'sheets'}
              onClick={() => setSyncTab('sheets')}
              className={`min-h-[36px] px-3 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                syncTab === 'sheets'
                  ? 'bg-[#c8ff2e] text-black'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Google Sheet
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={syncTab === 'apple_watch'}
              onClick={() => setSyncTab('apple_watch')}
              className={`min-h-[36px] px-3 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                syncTab === 'apple_watch'
                  ? 'bg-[#c8ff2e] text-black'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Apple Watch
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={syncTab === 'manual'}
              onClick={() => setSyncTab('manual')}
              className={`min-h-[36px] px-3 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                syncTab === 'manual'
                  ? 'bg-[#c8ff2e] text-black'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              הזנה ידנית
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={syncTab === 'csv'}
              onClick={() => setSyncTab('csv')}
              className={`min-h-[36px] px-3 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                syncTab === 'csv'
                  ? 'bg-[#c8ff2e] text-black'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              CSV
            </button>
          </div>
        </div>

        {syncTab === 'apple_watch' && (
          <AppleWatchSyncTab
            cloudUser={cloudUser}
            onSignInCloud={onSignInCloud}
            onRecordsSynced={(syncedRecords, syncedAt) => {
              if (syncedRecords.length > 0) {
                const tagged: BiometricRecord[] = syncedRecords.map((r) => ({
                  ...r,
                  source: 'apple_watch',
                }));
                onMergeRecords(tagged, {
                  appleWatchEnabled: true,
                  lastSyncedAt: syncedAt ?? new Date().toISOString(),
                });
                setSelectedDate(tagged[tagged.length - 1].date);
              }
            }}
          />
        )}

        {syncTab === 'sheets' && (
          <>
            {isCheckingAuth ? (
              <div className="h-11 rounded-full bg-white/[0.05] animate-pulse" />
            ) : needsAuth ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <Sheet className="w-4 h-4 text-[#30d158] shrink-0" aria-hidden="true" />
                    <span>חבר את גיליון ה-Google Sheets האישי שלך</span>
                  </div>
                  <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
                    התחבר עם Google כדי לקרוא את הגיליון האישי שלך (עמודות:{' '}
                    <code dir="ltr" className="font-mono text-zinc-300">
                      date, hrv_ms, RHR_bpm, Sleep_hours
                    </code>
                    ). הנתונים נשמרים בחשבונך הפרטי ומתמזגים גם עם Apple Watch.
                  </p>
                  {authNotice && (
                    <p className="mt-1.5 text-xs text-[#ff9f0a] font-medium">{authNotice}</p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleGoogleLogin}
                  disabled={isLoggingIn}
                  className="min-h-[44px] px-5 py-2 rounded-full bg-white hover:bg-zinc-100 active:scale-[0.98] text-[#1f1f1f] text-sm font-bold flex items-center justify-center gap-2.5 transition-all cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e]"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                  </svg>
                  <span>{isLoggingIn ? 'מתחבר...' : 'התחבר ל-Google Sheets'}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
                  <div className="flex items-center gap-2 min-w-0">
                    <Sheet className="w-4 h-4 text-[#30d158] shrink-0" aria-hidden="true" />
                    <span className="font-semibold text-zinc-200 truncate">
                      מחובר ל-Google Sheets ({sheetsUser?.email})
                      {settings.googleSheetTitle ? ` · ${settings.googleSheetTitle}` : ''}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleLogoutSheets}
                    className="min-h-[34px] px-3 py-1 rounded-full hover:bg-white/[0.08] text-zinc-400 hover:text-white flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>התנתק</span>
                  </button>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (accessToken) {
                      void syncFromGoogleSheet(sheetInput, accessToken);
                    }
                  }}
                  className="flex flex-col sm:flex-row gap-2.5"
                >
                  <input
                    type="text"
                    dir="ltr"
                    value={sheetInput}
                    onChange={(e) => setSheetInput(e.target.value)}
                    placeholder="הדבק קישור ל-Google Sheet האישי שלך או מזהה גיליון"
                    className="flex-1 min-h-[44px] px-4 py-2 rounded-full bg-black border border-white/[0.12] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#c8ff2e]"
                  />
                  <button
                    type="submit"
                    disabled={isSyncingSheet || !sheetInput.trim()}
                    className="min-h-[44px] px-5 py-2 rounded-full bg-[#c8ff2e] hover:bg-[#d7ff62] disabled:bg-white/[0.06] disabled:text-zinc-600 text-black text-sm font-extrabold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RefreshCw
                      className={`w-4 h-4 shrink-0 ${isSyncingSheet ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>
                      {isSyncingSheet
                        ? 'מסנכרן...'
                        : hasSheetConnected
                          ? 'רענן מהגיליון'
                          : 'סנכרן גיליון'}
                    </span>
                  </button>
                </form>

                {syncNotice && <p className="text-xs text-[#c8ff2e] font-medium">{syncNotice}</p>}
                {syncError && <p className="text-xs text-[#ff375f] font-medium">{syncError}</p>}
              </div>
            )}
          </>
        )}

        {syncTab === 'manual' && (
          <form onSubmit={handleManualSubmit} className="space-y-4">
            <div className="text-xs text-zinc-400 leading-relaxed">
              אין לך שעון חכם או גיליון? הזן את מדדי הבוקר שלך ישירות — המערכת תחשב ממוצע 30 יום
              אוטומטית ותשמור אותם בחשבונך.
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <label className="space-y-1 text-xs text-zinc-400">
                <span className="font-semibold text-zinc-300 block">תאריך</span>
                <input
                  type="date"
                  dir="ltr"
                  value={manualDate}
                  onChange={(e) => setManualDate(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-2xl bg-black border border-white/[0.12] text-sm font-mono text-white focus:outline-none focus:border-[#c8ff2e]"
                />
              </label>
              <label className="space-y-1 text-xs text-zinc-400">
                <span className="font-semibold text-zinc-300 block">HRV (ms)</span>
                <input
                  type="number"
                  step="0.1"
                  min="5"
                  max="300"
                  dir="ltr"
                  value={manualHrv}
                  onChange={(e) => setManualHrv(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-2xl bg-black border border-white/[0.12] text-sm font-mono text-white focus:outline-none focus:border-[#c8ff2e]"
                />
              </label>
              <label className="space-y-1 text-xs text-zinc-400">
                <span className="font-semibold text-zinc-300 block">דופק מנוחה (bpm)</span>
                <input
                  type="number"
                  step="1"
                  min="25"
                  max="180"
                  dir="ltr"
                  value={manualRhr}
                  onChange={(e) => setManualRhr(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-2xl bg-black border border-white/[0.12] text-sm font-mono text-white focus:outline-none focus:border-[#c8ff2e]"
                />
              </label>
              <label className="space-y-1 text-xs text-zinc-400">
                <span className="font-semibold text-zinc-300 block">שעות שינה</span>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="24"
                  dir="ltr"
                  value={manualSleep}
                  onChange={(e) => setManualSleep(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-2xl bg-black border border-white/[0.12] text-sm font-mono text-white focus:outline-none focus:border-[#c8ff2e]"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                {manualSavedNotice && (
                  <p className="text-xs text-[#c8ff2e] font-semibold inline-flex items-center gap-1.5">
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{manualSavedNotice}</span>
                  </p>
                )}
                {syncError && <p className="text-xs text-[#ff375f] font-medium">{syncError}</p>}
              </div>
              <button
                type="submit"
                className="min-h-[42px] px-5 py-2 rounded-full bg-[#c8ff2e] hover:bg-[#d7ff62] text-black text-sm font-extrabold inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>שמור מדד יומי</span>
              </button>
            </div>
          </form>
        )}

        {syncTab === 'csv' && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-sm font-bold text-white">ייבוא מקומי מקובץ CSV</div>
              <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
                העלה קובץ CSV עם העמודות{' '}
                <code dir="ltr" className="font-mono text-zinc-300">
                  date, hrv_ms, HRV_30d_avg, RHR_bpm, RHR_30d_avg, Sleep_hours
                </code>
                .
              </p>
              {syncNotice && <p className="mt-1.5 text-xs text-[#c8ff2e] font-medium">{syncNotice}</p>}
              {syncError && (
                <p className="mt-1.5 text-xs text-[#ff375f] font-medium">{syncError}</p>
              )}
            </div>

            <div className="shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => {
                  void handleCsvUpload(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[44px] px-5 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-sm font-bold text-white flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>בחר קובץ CSV</span>
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
