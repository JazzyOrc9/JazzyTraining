import type { WorkoutCategoryId, WorkoutProgram } from '../data/workoutPlan';
import { sanitizeDocumentId } from './workoutRemix';

export interface WorkoutSessionRecord {
  id: string;
  workoutId: string;
  categoryId: WorkoutCategoryId;
  workoutTitle: string;
  completedAt: string;
  durationSec: number;
  completedSets: number;
  totalSets: number;
  totalReps: number;
  exerciseCount: number;
  exerciseNames: string[];
  isRemix: boolean;
  remixedFromTitle?: string;
  effortRating?: number;
  notes?: string;
}

export interface WorkoutHistoryStats {
  totalWorkouts: number;
  workoutsThisWeek: number;
  totalSets: number;
  totalMinutes: number;
  remixCount: number;
  currentStreakDays: number;
}

export interface DailyActivityDay {
  dateKey: string;
  shortLabel: string;
  count: number;
  totalMinutes: number;
}

export function extractUniqueExerciseNames(workout: WorkoutProgram): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const s of workout.sets) {
    const trimmed = s.exerciseName.trim();
    if (trimmed && !seen.has(trimmed)) {
      seen.add(trimmed);
      names.push(trimmed.slice(0, 120));
      if (names.length >= 25) break;
    }
  }
  return names;
}

export function createWorkoutSessionRecord(params: {
  workout: WorkoutProgram;
  durationSec: number;
  completedSets: number;
  totalReps?: number;
  completedAt?: string;
  effortRating?: number;
  notes?: string;
  id?: string;
}): WorkoutSessionRecord {
  const { workout } = params;
  const totalSets = Math.max(1, workout.sets.length);
  const completedSets = Math.max(0, Math.min(totalSets, Math.round(params.completedSets)));
  const computedReps =
    typeof params.totalReps === 'number' && Number.isFinite(params.totalReps)
      ? Math.max(0, Math.round(params.totalReps))
      : workout.sets
          .slice(0, completedSets)
          .reduce((acc, item) => acc + (item.reps || 0), 0);
  const durationSec = Math.max(1, Math.min(86400, Math.round(params.durationSec) || 60));
  const exerciseNames = extractUniqueExerciseNames(workout);
  const id = sanitizeDocumentId(
    params.id ?? `session-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    'session'
  );
  const cleanEffort =
    typeof params.effortRating === 'number' &&
    Number.isFinite(params.effortRating) &&
    params.effortRating >= 1 &&
    params.effortRating <= 5
      ? Math.round(params.effortRating)
      : undefined;
  const cleanNotes =
    typeof params.notes === 'string' && params.notes.trim()
      ? params.notes.trim().slice(0, 500)
      : undefined;

  return {
    id,
    workoutId: sanitizeDocumentId(workout.id, 'workout'),
    categoryId: workout.categoryId,
    workoutTitle: workout.title.trim().slice(0, 160),
    completedAt: params.completedAt ?? new Date().toISOString(),
    durationSec,
    completedSets,
    totalSets,
    totalReps: computedReps,
    exerciseCount: exerciseNames.length || workout.exerciseCount,
    exerciseNames,
    isRemix: Boolean(workout.isRemix),
    remixedFromTitle: workout.remixedFromTitle?.trim().slice(0, 160),
    effortRating: cleanEffort,
    notes: cleanNotes,
  };
}

export function sortSessionsNewestFirst(
  sessions: WorkoutSessionRecord[]
): WorkoutSessionRecord[] {
  return [...sessions].sort((a, b) => b.completedAt.localeCompare(a.completedAt));
}

export function filterWorkoutHistory(
  sessions: WorkoutSessionRecord[],
  category: WorkoutCategoryId | 'all' | 'remix'
): WorkoutSessionRecord[] {
  const sorted = sortSessionsNewestFirst(sessions);
  if (category === 'all') return sorted;
  if (category === 'remix') return sorted.filter((s) => s.isRemix);
  return sorted.filter((s) => s.categoryId === category);
}

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeHistoryStats(
  sessions: WorkoutSessionRecord[],
  now = new Date()
): WorkoutHistoryStats {
  const sevenDaysAgoMs = now.getTime() - 7 * 24 * 60 * 60 * 1000;
  let workoutsThisWeek = 0;
  let totalSets = 0;
  let totalDurationSec = 0;
  let remixCount = 0;
  const activeDayKeys = new Set<string>();

  for (const s of sessions) {
    totalSets += Math.max(0, s.completedSets || 0);
    totalDurationSec += Math.max(0, s.durationSec || 0);
    if (s.isRemix) remixCount += 1;

    const dt = new Date(s.completedAt);
    if (!Number.isNaN(dt.getTime())) {
      if (dt.getTime() >= sevenDaysAgoMs) {
        workoutsThisWeek += 1;
      }
      activeDayKeys.add(toLocalDateKey(dt));
    }
  }

  let currentStreakDays = 0;
  const cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!activeDayKeys.has(toLocalDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (activeDayKeys.has(toLocalDateKey(cursor))) {
    currentStreakDays += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return {
    totalWorkouts: sessions.length,
    workoutsThisWeek,
    totalSets,
    totalMinutes: Math.round(totalDurationSec / 60),
    remixCount,
    currentStreakDays,
  };
}

export function computeDailyActivityStrip(
  sessions: WorkoutSessionRecord[],
  days = 14,
  now = new Date()
): DailyActivityDay[] {
  const byDay = new Map<string, { count: number; totalSec: number }>();
  for (const s of sessions) {
    const dt = new Date(s.completedAt);
    if (Number.isNaN(dt.getTime())) continue;
    const key = toLocalDateKey(dt);
    const prev = byDay.get(key) ?? { count: 0, totalSec: 0 };
    prev.count += 1;
    prev.totalSec += Math.max(0, s.durationSec || 0);
    byDay.set(key, prev);
  }

  const result: DailyActivityDay[] = [];
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  for (let offset = days - 1; offset >= 0; offset--) {
    const d = new Date(base);
    d.setDate(base.getDate() - offset);
    const key = toLocalDateKey(d);
    const entry = byDay.get(key);
    result.push({
      dateKey: key,
      shortLabel: `${d.getDate()}/${d.getMonth() + 1}`,
      count: entry?.count ?? 0,
      totalMinutes: entry ? Math.max(1, Math.round(entry.totalSec / 60)) : 0,
    });
  }

  return result;
}

export function getEffortLabelHebrew(rating?: number): string {
  switch (rating) {
    case 1:
      return 'קל מאוד';
    case 2:
      return 'קל';
    case 3:
      return 'בינוני';
    case 4:
      return 'מאתגר';
    case 5:
      return 'שיא מאמץ';
    default:
      return 'ללא דירוג';
  }
}

export function formatSessionDurationHebrew(durationSec: number): string {
  const safe = Math.max(0, Math.round(durationSec));
  if (safe < 60) return `${safe} שנ׳`;
  const mins = Math.round(safe / 60);
  return `${mins} דק׳`;
}

export function formatSessionDateHebrew(isoDate: string): string {
  const dt = new Date(isoDate);
  if (Number.isNaN(dt.getTime())) return isoDate;
  return new Intl.DateTimeFormat('he-IL', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(dt);
}
