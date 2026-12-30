export type BiometricSource = 'apple_watch' | 'sheets' | 'csv' | 'manual';

export interface BiometricRecord {
  date: string;
  hrvMs: number;
  hrv30dAvg: number;
  rhrBpm: number;
  rhr30dAvg: number;
  sleepHours: number;
  source?: BiometricSource;
}

export function normalizeIsoDateString(raw: string): string | null {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  return match?.[1] ?? null;
}

/**
 * Merges biometric records from multiple sources (Apple Watch, Google Sheets, CSV, manual)
 * keyed by YYYY-MM-DD date, sorted chronologically. Incoming records update same-day dates.
 */
export function mergeBiometricRecords(
  existing: BiometricRecord[],
  incoming: BiometricRecord[]
): BiometricRecord[] {
  const byDate = new Map<string, BiometricRecord>();
  for (const r of existing) {
    const d = normalizeIsoDateString(r.date);
    if (!d) continue;
    byDate.set(d, { ...r, date: d });
  }
  for (const r of incoming) {
    const d = normalizeIsoDateString(r.date);
    if (!d) continue;
    byDate.set(d, { ...r, date: d });
  }
  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Computes rolling 30-day HRV and RHR averages for a new entry given existing records.
 */
export function computeRollingBaselineForDate(
  records: BiometricRecord[],
  targetDate: string,
  fallbackHrv: number,
  fallbackRhr: number
): { hrv30dAvg: number; rhr30dAvg: number } {
  const prior = records
    .filter((r) => r.date <= targetDate)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-30);

  if (prior.length === 0) {
    return {
      hrv30dAvg: Math.round(fallbackHrv * 10) / 10,
      rhr30dAvg: Math.round(fallbackRhr * 10) / 10,
    };
  }
  if (prior.length < 7) {
    const latest = prior[prior.length - 1];
    return {
      hrv30dAvg: latest.hrv30dAvg || fallbackHrv,
      rhr30dAvg: latest.rhr30dAvg || fallbackRhr,
    };
  }

  const hrvAvg = prior.reduce((acc, r) => acc + r.hrvMs, 0) / prior.length;
  const rhrAvg = prior.reduce((acc, r) => acc + r.rhrBpm, 0) / prior.length;
  return {
    hrv30dAvg: Math.round(hrvAvg * 10) / 10,
    rhr30dAvg: Math.round(rhrAvg * 10) / 10,
  };
}

export type ReadinessTier = 'optimal' | 'good' | 'caution' | 'recovery';

export interface ReadinessAssessment {
  record: BiometricRecord;
  score: number;
  tier: ReadinessTier;
  tierLabel: string;
  suggestedIntensity: string;
  recommendation: string;
  hrvScore: number;
  hrvDeltaPct: number;
  rhrScore: number;
  rhrDeltaBpm: number;
  sleepScore: number;
  sleepFormatted: string;
  factors: string[];
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function formatSleepHours(hours: number): string {
  const safe = Math.max(0, hours);
  const wholeHours = Math.floor(safe);
  const mins = Math.round((safe - wholeHours) * 60);
  if (mins === 60) {
    return `${wholeHours + 1}:00 ש׳`;
  }
  return `${wholeHours}:${String(mins).padStart(2, '0')} ש׳`;
}

export function formatHebrewDate(isoDate: string): string {
  const parts = isoDate.trim().split('-');
  if (parts.length === 3) {
    const [year, month, day] = parts;
    return `${day}.${month}.${year}`;
  }
  return isoDate;
}

/**
 * Computes a 0-100 workout readiness score from daily watch biometrics
 * against personal 30-day baselines:
 *  - HRV vs 30d average (45% weight)
 *  - Resting HR vs 30d average (30% weight)
 *  - Sleep duration vs 7.5-8h target (25% weight)
 */
export function assessReadiness(record: BiometricRecord): ReadinessAssessment {
  const safeHrvAvg = record.hrv30dAvg > 0 ? record.hrv30dAvg : record.hrvMs;
  const safeRhrAvg = record.rhr30dAvg > 0 ? record.rhr30dAvg : record.rhrBpm;

  // 1. HRV score (45%)
  const hrvRatio = safeHrvAvg > 0 ? record.hrvMs / safeHrvAvg : 1;
  const hrvDeltaPct = Math.round((hrvRatio - 1) * 100);
  let hrvScore: number;
  if (hrvRatio >= 1) {
    hrvScore = clamp(88 + (hrvRatio - 1) * 80, 88, 100);
  } else {
    // Drops progressively below personal baseline
    hrvScore = clamp(88 - (1 - hrvRatio) * 142, 8, 88);
  }
  hrvScore = Math.round(hrvScore);

  // 2. RHR score (30%) — lower or equal to baseline is optimal
  const rhrDeltaBpm = Math.round((record.rhrBpm - safeRhrAvg) * 10) / 10;
  let rhrScore: number;
  if (rhrDeltaBpm <= 0) {
    rhrScore = clamp(92 + Math.abs(rhrDeltaBpm) * 4, 92, 100);
  } else {
    rhrScore = clamp(92 - rhrDeltaBpm * 5.5, 10, 92);
  }
  rhrScore = Math.round(rhrScore);

  // 3. Sleep duration score (25%) — optimal around 7.5–8.5h
  let sleepScore: number;
  if (record.sleepHours >= 7.5) {
    sleepScore = clamp(95 + (record.sleepHours - 7.5) * 10, 95, 100);
  } else if (record.sleepHours >= 7.0) {
    sleepScore = 86 + ((record.sleepHours - 7.0) / 0.5) * 9;
  } else if (record.sleepHours >= 6.0) {
    sleepScore = 62 + ((record.sleepHours - 6.0) / 1.0) * 24;
  } else {
    sleepScore = clamp(62 - (6.0 - record.sleepHours) * 22, 12, 62);
  }
  sleepScore = Math.round(sleepScore);

  const score = clamp(
    Math.round(hrvScore * 0.45 + rhrScore * 0.3 + sleepScore * 0.25),
    0,
    100
  );

  // Determine physiological tier and next-workout coaching guidance
  let tier: ReadinessTier;
  let tierLabel: string;
  let suggestedIntensity: string;
  let recommendation: string;

  if (score >= 80) {
    tier = 'optimal';
    tierLabel = 'מוכנות שיא';
    suggestedIntensity = '100% עצימות מלאה';
    recommendation =
      'התאוששות מצוינת — ניתן לבצע את האימון הבא במלואו ואף לנסות העלאה הדרגתית במשקלים.';
  } else if (score >= 60) {
    tier = 'good';
    tierLabel = 'מוכנות טובה';
    suggestedIntensity = 'אימון סדיר כמתוכנן';
    recommendation =
      'הגוף מוכן לאימון מלא לפי התוכנית. שמור על זמני המנוחה המוגדרים והקפד על טכניקה נקייה.';
  } else if (score >= 40) {
    tier = 'caution';
    tierLabel = 'עומס מצטבר';
    suggestedIntensity = 'הפחת 15%–20% מהעומס';
    recommendation =
      'ניכרים סימני עייפות. מומלץ להוריד סט אחד מתרגילים מורכבים או להפחית משקלים ולהאריך מנוחות ב-15 שנ׳.';
  } else {
    tier = 'recovery';
    tierLabel = 'מומלץ התאוששות';
    suggestedIntensity = 'התאוששות / הורדת עומס חדה';
    recommendation =
      'עומס פיזיולוגי גבוה (ירידה חדה ב-HRV או עלייה בדופק מנוחה). מומלץ יום מנוחה, מוביליטי או אימון קליל בלבד.';
  }

  // Build concise factual factor signals
  const factors: string[] = [];
  if (hrvDeltaPct <= -15) {
    factors.push(`HRV נמוך ב-${Math.abs(hrvDeltaPct)}% מהממוצע החודשי`);
  } else if (hrvDeltaPct >= 5) {
    factors.push(`HRV גבוה ב-+${hrvDeltaPct}% מהממוצע החודשי`);
  } else {
    factors.push('HRV בטווח התקין של הממוצע החודשי');
  }

  if (rhrDeltaBpm >= 4) {
    factors.push(`דופק מנוחה גבוה ב-+${Math.round(rhrDeltaBpm)} פל״ד מהבסיס`);
  } else if (rhrDeltaBpm <= -2) {
    factors.push(`דופק מנוחה נמוך ב-${Math.abs(Math.round(rhrDeltaBpm))} פל״ד (התאוששות חזקה)`);
  } else {
    factors.push('דופק מנוחה יציב בקו הבסיס');
  }

  if (record.sleepHours < 6.5) {
    factors.push(`שינה קצרה מהיעד (${formatSleepHours(record.sleepHours)})`);
  } else if (record.sleepHours >= 7.2) {
    factors.push(`משך שינה מיטבי (${formatSleepHours(record.sleepHours)})`);
  } else {
    factors.push(`שינה סבירה (${formatSleepHours(record.sleepHours)})`);
  }

  return {
    record,
    score,
    tier,
    tierLabel,
    suggestedIntensity,
    recommendation,
    hrvScore,
    hrvDeltaPct,
    rhrScore,
    rhrDeltaBpm,
    sleepScore,
    sleepFormatted: formatSleepHours(record.sleepHours),
    factors,
  };
}

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/\s+/g, '_');
}

function parseNumber(raw: string | number | undefined): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

/**
 * Parses a 2D table (from Google Sheets API or CSV) into sorted BiometricRecord[].
 */
export function parseBiometricRows(rows: (string | number)[][]): BiometricRecord[] {
  if (!rows || rows.length < 2) return [];

  const headerRow = rows[0].map((cell) => normalizeHeader(String(cell ?? '')));

  const findCol = (candidates: string[]): number =>
    headerRow.findIndex((h) => candidates.some((c) => h === c || h.includes(c)));

  const dateCol = findCol(['date', 'תאריך']);
  const hrvCol = findCol(['hrv_ms', 'hrv']);
  const hrvAvgCol = findCol(['hrv_30d_avg', 'hrv_30d', 'hrv_avg']);
  const rhrCol = findCol(['rhr_bpm', 'rhr', 'resting_hr', 'דופק']);
  const rhrAvgCol = findCol(['rhr_30d_avg', 'rhr_30d', 'rhr_avg']);
  const sleepCol = findCol(['sleep_hours', 'sleep', 'שינה']);

  // Fallback to positional mapping if headers are standard 6-column format
  const idxDate = dateCol >= 0 ? dateCol : 0;
  const idxHrv = hrvCol >= 0 ? hrvCol : 1;
  const idxHrvAvg = hrvAvgCol >= 0 ? hrvAvgCol : 2;
  const idxRhr = rhrCol >= 0 ? rhrCol : 3;
  const idxRhrAvg = rhrAvgCol >= 0 ? rhrAvgCol : 4;
  const idxSleep = sleepCol >= 0 ? sleepCol : 5;

  const records: BiometricRecord[] = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length === 0) continue;

    const dateVal = String(row[idxDate] ?? '').trim();
    const hrvMs = parseNumber(row[idxHrv]);
    const rhrBpm = parseNumber(row[idxRhr]);
    const sleepHours = parseNumber(row[idxSleep]);

    if (!dateVal || hrvMs === null || rhrBpm === null || sleepHours === null) {
      continue;
    }

    const hrv30dAvg = parseNumber(row[idxHrvAvg]) ?? hrvMs;
    const rhr30dAvg = parseNumber(row[idxRhrAvg]) ?? rhrBpm;

    records.push({
      date: dateVal,
      hrvMs,
      hrv30dAvg,
      rhrBpm,
      rhr30dAvg,
      sleepHours,
    });
  }

  return records.sort((a, b) => a.date.localeCompare(b.date));
}

export function parseBiometricCsv(csvText: string): BiometricRecord[] {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const rows = lines.map((line) => line.split(',').map((cell) => cell.trim()));
  return parseBiometricRows(rows);
}
