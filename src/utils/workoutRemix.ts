import type {
  ExerciseBlock,
  WorkoutCategoryId,
  WorkoutProgram,
  WorkoutSetSpec,
} from '../data/workoutPlan.ts';

export type RemixStyleId =
  | 'same_spirit'
  | 'dumbbells_bodyweight'
  | 'stability_core'
  | 'higher_intensity';

export interface RemixStyleOption {
  id: RemixStyleId;
  label: string;
  description: string;
  promptGuidance: string;
}

export const REMIX_STYLES: RemixStyleOption[] = [
  {
    id: 'same_spirit',
    label: 'ברוח זהה',
    description: 'אותם דפוסי תנועה, שרירים ונפח — תרגילים חדשים ומרעננים',
    promptGuidance:
      'Keep the exact same movement patterns, equipment accessibility, set/rep scheme, and training intensity, replacing every exercise with a fresh biomechanically equivalent variation.',
  },
  {
    id: 'dumbbells_bodyweight',
    label: 'דאמבלים ומשקל גוף',
    description: 'וריאציה גמישה שלא תלויה במוט או במכשיר תפוס',
    promptGuidance:
      'Keep the same training spirit, target muscles, and set/rep volume, but favor dumbbells, kettlebells, bands, or bodyweight variations without requiring a barbell rack.',
  },
  {
    id: 'stability_core',
    label: 'דגש יציבות ושליטה',
    description: 'תרגילים חד-צדדיים, עצירות (Tempo/Pause) ושליטת ליבה',
    promptGuidance:
      'Keep the same muscle groups and workout spirit, prioritizing unilateral control, stability challenges, eccentric/pause variations, and anti-rotation core work.',
  },
  {
    id: 'higher_intensity',
    label: 'אתגר עצימות',
    description: 'וריאציות מעט תובעניות יותר באותה מסגרת זמן',
    promptGuidance:
      'Keep the same workout structure and movement patterns, selecting slightly more challenging mechanical variations (e.g. deficit, elevated, tempo, or loaded alternatives) while staying safe and realistic.',
  },
];

export interface RemixApiResponse {
  title: string;
  remixRationale: string;
  exercises: ExerciseBlock[];
}

const VALID_ID_REGEX = /[^a-zA-Z0-9_-]/g;

export function sanitizeDocumentId(raw: string, fallbackPrefix = 'id'): string {
  const cleaned = raw.replace(VALID_ID_REGEX, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  if (!cleaned) {
    return `${fallbackPrefix}-${Date.now()}`;
  }
  return cleaned.slice(0, 120);
}

/**
 * Collapses a workout's flat WorkoutSetSpec[] back into compact ExerciseBlock[]
 * preserving unilateral structure, set count, rep count, and rest timings.
 */
export function summarizeWorkoutToBlocks(workout: WorkoutProgram): ExerciseBlock[] {
  if (Array.isArray(workout.exercises) && workout.exercises.length > 0) {
    return workout.exercises.map((ex, idx) => ({
      ...ex,
      exerciseIndex: idx + 1,
    }));
  }

  const grouped = new Map<number, WorkoutSetSpec[]>();
  for (const s of workout.sets) {
    const arr = grouped.get(s.exerciseIndex) ?? [];
    arr.push(s);
    grouped.set(s.exerciseIndex, arr);
  }

  const blocks: ExerciseBlock[] = [];
  const sortedKeys = Array.from(grouped.keys()).sort((a, b) => a - b);

  for (const exIdx of sortedKeys) {
    const groupSets = grouped.get(exIdx) ?? [];
    if (groupSets.length === 0) continue;

    const first = groupSets[0];
    const last = groupSets[groupSets.length - 1];
    const hasSide = groupSets.some((s) => Boolean(s.side));
    const sideType: 'leg' | 'arm' | undefined = hasSide
      ? groupSets.some((s) => s.side?.includes('יד'))
        ? 'arm'
        : 'leg'
      : undefined;

    const nonSwitchRests = groupSets.filter((s) => s.restAfter > 5).map((s) => s.restAfter);
    const primaryRest = nonSwitchRests[0] ?? first.restAfter ?? 60;
    const lastRest = last.restAfter ?? primaryRest;

    blocks.push({
      exerciseIndex: blocks.length + 1,
      exerciseName: first.exerciseName,
      sets: first.totalSets,
      reps: first.reps,
      restAfter: primaryRest,
      lastSetRestAfter: lastRest !== primaryRest ? lastRest : undefined,
      unilateral: hasSide,
      sideType,
      isCore: groupSets.some((s) => Boolean(s.isCore)) || undefined,
    });
  }

  return blocks;
}

/**
 * Deterministically expands compact ExerciseBlock[] into full WorkoutSetSpec[]
 * ready for buildWorkoutSteps() and the voice coach timer engine.
 */
export function expandExerciseBlocksToSets(blocks: ExerciseBlock[]): WorkoutSetSpec[] {
  const result: WorkoutSetSpec[] = [];

  blocks.forEach((block, idx) => {
    const exerciseIndex = idx + 1;
    const totalSets = Math.max(1, Math.min(10, Math.round(block.sets) || 3));
    const reps = Math.max(1, Math.min(100, Math.round(block.reps) || 10));
    const restAfter = Math.max(5, Math.min(300, Math.round(block.restAfter) || 60));
    const lastSetRest =
      typeof block.lastSetRestAfter === 'number' && Number.isFinite(block.lastSetRestAfter)
        ? Math.max(5, Math.min(300, Math.round(block.lastSetRestAfter)))
        : restAfter;
    const exerciseName = block.exerciseName.trim().slice(0, 120);

    if (block.unilateral) {
      const rightLabel = block.sideType === 'arm' ? ('יד ימין' as const) : ('רגל ימין' as const);
      const leftLabel = block.sideType === 'arm' ? ('יד שמאל' as const) : ('רגל שמאל' as const);

      for (let i = 0; i < totalSets; i++) {
        const setNumber = i + 1;
        const isLastSet = i === totalSets - 1;
        result.push({
          exerciseIndex,
          exerciseName,
          side: rightLabel,
          setNumber,
          totalSets,
          name: `${exerciseName} — ${rightLabel} (סט ${setNumber}/${totalSets})`,
          reps,
          restAfter: 5,
          isCore: block.isCore || undefined,
        });
        result.push({
          exerciseIndex,
          exerciseName,
          side: leftLabel,
          setNumber,
          totalSets,
          name: `${exerciseName} — ${leftLabel} (סט ${setNumber}/${totalSets})`,
          reps,
          restAfter: isLastSet ? lastSetRest : restAfter,
          isCore: block.isCore || undefined,
        });
      }
    } else {
      for (let i = 0; i < totalSets; i++) {
        const setNumber = i + 1;
        const isLastSet = i === totalSets - 1;
        result.push({
          exerciseIndex,
          exerciseName,
          setNumber,
          totalSets,
          name: `${exerciseName} (סט ${setNumber}/${totalSets})`,
          reps,
          restAfter: isLastSet ? lastSetRest : restAfter,
          isCore: block.isCore || undefined,
        });
      }
    }
  });

  return result;
}

export function buildSubtitleFromSets(exerciseCount: number, sets: WorkoutSetSpec[]): string {
  const rests = sets.map((s) => s.restAfter).filter((r) => r > 5);
  const minRest = rests.length > 0 ? Math.min(...rests) : 30;
  const maxRest = rests.length > 0 ? Math.max(...rests) : 90;
  const restText = minRest === maxRest ? `מנוחה ${minRest} שנ׳` : `מנוחות ${minRest}–${maxRest} שנ׳`;
  return `${exerciseCount} תרגילים · ${sets.length} סטים · ${restText}`;
}

export function validateAndNormalizeRemixResponse(
  raw: unknown,
  sourceBlocks: ExerciseBlock[]
): RemixApiResponse | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const title = typeof obj.title === 'string' ? obj.title.trim().slice(0, 160) : '';
  const remixRationale =
    typeof obj.remixRationale === 'string' ? obj.remixRationale.trim().slice(0, 400) : '';
  const rawExercises = Array.isArray(obj.exercises) ? obj.exercises : [];

  if (!title || rawExercises.length === 0) return null;

  const normalized: ExerciseBlock[] = [];
  const seenNames = new Set<string>();

  for (let i = 0; i < Math.min(rawExercises.length, 25); i++) {
    const item = rawExercises[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const ex = item as Record<string, unknown>;
    const exerciseName =
      typeof ex.exerciseName === 'string' ? ex.exerciseName.trim().slice(0, 120) : '';
    if (!exerciseName) continue;

    const dedupeKey = exerciseName.replace(/\s+/g, ' ').toLowerCase();
    if (seenNames.has(dedupeKey)) continue;
    seenNames.add(dedupeKey);

    const sourceMatch = sourceBlocks[normalized.length] ?? sourceBlocks[i];
    const setsNum =
      typeof ex.sets === 'number' && Number.isFinite(ex.sets)
        ? Math.max(1, Math.min(10, Math.round(ex.sets)))
        : (sourceMatch?.sets ?? 3);
    const repsNum =
      typeof ex.reps === 'number' && Number.isFinite(ex.reps)
        ? Math.max(1, Math.min(100, Math.round(ex.reps)))
        : (sourceMatch?.reps ?? 10);
    const restNum =
      typeof ex.restAfter === 'number' && Number.isFinite(ex.restAfter)
        ? Math.max(10, Math.min(240, Math.round(ex.restAfter)))
        : (sourceMatch?.restAfter ?? 60);
    const unilateral =
      typeof ex.unilateral === 'boolean' ? ex.unilateral : Boolean(sourceMatch?.unilateral);
    const sideType: 'leg' | 'arm' | undefined = unilateral
      ? ex.sideType === 'arm'
        ? 'arm'
        : ex.sideType === 'leg'
          ? 'leg'
          : (sourceMatch?.sideType ?? 'leg')
      : undefined;

    const isCore =
      typeof ex.isCore === 'boolean' ? ex.isCore : Boolean(sourceMatch?.isCore);

    normalized.push({
      exerciseIndex: normalized.length + 1,
      exerciseName,
      originalExerciseName:
        typeof ex.originalExerciseName === 'string' && ex.originalExerciseName.trim()
          ? ex.originalExerciseName.trim().slice(0, 120)
          : sourceMatch?.exerciseName,
      swapReason:
        typeof ex.swapReason === 'string' && ex.swapReason.trim()
          ? ex.swapReason.trim().slice(0, 180)
          : undefined,
      sets: setsNum,
      reps: repsNum,
      restAfter: restNum,
      lastSetRestAfter: sourceMatch?.lastSetRestAfter,
      unilateral,
      sideType,
      isCore: isCore || undefined,
    });
  }

  if (normalized.length === 0) return null;

  return {
    title,
    remixRationale:
      remixRationale || 'וריאציה מרעננת עם תרגילים חדשים ששומרת על דפוסי התנועה והעצימות המקורית.',
    exercises: normalized,
  };
}

export function assignUniqueRemixTitle(
  rawTitle: string,
  existingTitlesInCategory: string[],
  nextWorkoutNumber: number
): string {
  const safeNum = Math.max(2, Math.round(nextWorkoutNumber) || 2);
  let cleaned = rawTitle.trim().replace(/\s+/g, ' ');
  if (!cleaned) {
    cleaned = 'רמיקס אימון';
  }

  const withoutOldPrefix = cleaned.replace(/^אימון\s+\d+\s*[—\-–:]\s*/u, '').trim();
  const baseBody = withoutOldPrefix || cleaned;

  const startsWithTarget = new RegExp(`^אימון\\s+${safeNum}\\b`, 'u').test(cleaned);
  const candidate = startsWithTarget ? cleaned : `אימון ${safeNum} — ${baseBody}`;

  const existingNormalized = new Set(
    existingTitlesInCategory.map((t) => t.trim().toLowerCase())
  );

  if (!existingNormalized.has(candidate.toLowerCase())) {
    return candidate.slice(0, 160);
  }

  let variant = 2;
  while (existingNormalized.has(`${candidate} (${variant})`.toLowerCase())) {
    variant += 1;
  }
  return `${candidate} (${variant})`.slice(0, 160);
}

/**
 * Collects exercise names already used by saved remixes in a category so
 * successive remixes generate genuinely fresh exercise variations.
 */
export function collectCategoryExerciseHistory(
  programsInCategory: WorkoutProgram[],
  maxItems = 24
): string[] {
  const seen = new Set<string>();
  const remixes = programsInCategory.filter((p) => p.isRemix).slice().reverse();
  for (const program of remixes) {
    const names =
      Array.isArray(program.exercises) && program.exercises.length > 0
        ? program.exercises.map((e) => e.exerciseName)
        : program.sets.map((s) => s.exerciseName);
    for (const name of names) {
      const trimmed = name.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        if (seen.size >= maxItems) return Array.from(seen);
      }
    }
  }
  return Array.from(seen);
}

export function buildRemixedWorkoutProgram(params: {
  sourceWorkout: WorkoutProgram;
  remix: RemixApiResponse;
  focusStyle?: string;
  id?: string;
  createdAt?: string;
  existingTitlesInCategory?: string[];
  nextWorkoutNumber?: number;
}): WorkoutProgram {
  const { sourceWorkout, remix, focusStyle, existingTitlesInCategory, nextWorkoutNumber } = params;
  const sets = expandExerciseBlocksToSets(remix.exercises);
  const id = sanitizeDocumentId(
    params.id ??
      `remix-${sourceWorkout.categoryId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    'remix'
  );

  const finalTitle =
    typeof nextWorkoutNumber === 'number'
      ? assignUniqueRemixTitle(
          remix.title,
          existingTitlesInCategory ?? [],
          nextWorkoutNumber
        )
      : remix.title.slice(0, 160);

  return {
    id,
    categoryId: sourceWorkout.categoryId as WorkoutCategoryId,
    title: finalTitle,
    subtitle: buildSubtitleFromSets(remix.exercises.length, sets).slice(0, 200),
    exerciseCount: remix.exercises.length,
    sets,
    isRemix: true,
    remixedFromId: sourceWorkout.id,
    remixedFromTitle: sourceWorkout.title.slice(0, 160),
    remixRationale: remix.remixRationale.slice(0, 400),
    focusStyle: focusStyle?.slice(0, 80),
    exercises: remix.exercises,
    createdAt: params.createdAt ?? new Date().toISOString(),
  };
}
