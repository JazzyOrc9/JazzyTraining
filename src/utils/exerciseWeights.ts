export interface ExerciseWeightRecord {
  exerciseKey: string;
  exerciseName: string;
  lastWeightKg: number;
  lastReps: number;
  bestWeightKg: number;
  sessionsCount: number;
  lastLoggedAt: string;
}

export type ExerciseProgressionTier =
  | 'heavy_lower_compound'
  | 'heavy_upper_compound'
  | 'unilateral_dumbbell'
  | 'isolation_small_muscle'
  | 'bodyweight_optional_load';

export interface ExerciseWeightProfile {
  tier: ExerciseProgressionTier;
  tierLabelHebrew: string;
  incrementKg: number;
  stepKg: number;
  isBodyweightFriendly: boolean;
  defaultEstimateHintKg: number;
}

export interface ProgressiveOverloadSuggestion {
  exerciseKey: string;
  exerciseName: string;
  previousWeightKg: number;
  previousReps: number;
  suggestedWeightKg: number;
  suggestedReps: number;
  weightDeltaKg: number;
  repsDelta: number;
  profile: ExerciseWeightProfile;
}

function simpleHashHex(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Generates a deterministic, Firestore-safe document ID (`^[a-zA-Z0-9_-]+$`, max 96 chars)
 * for any exercise name (built-in English or AI-remixed/Hebrew).
 */
export function normalizeExerciseWeightKey(exerciseName: string): string {
  const cleaned = exerciseName.trim().toLowerCase();
  const asciiSlug = cleaned
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 72);

  if (asciiSlug.length >= 3) {
    // Include short hash if original had non-ASCII chars so Hebrew-only names never collide
    const hasNonAscii = /[^\x20-\x7E]/.test(cleaned);
    if (!hasNonAscii) {
      return `ex_${asciiSlug}`.slice(0, 96);
    }
    return `ex_${asciiSlug.slice(0, 60)}_${simpleHashHex(cleaned)}`.slice(0, 96);
  }

  return `ex_${simpleHashHex(cleaned || 'exercise')}`;
}

export function roundWeightKg(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const clamped = Math.max(0, Math.min(500, value));
  return Math.round(clamped * 4) / 4; // nearest 0.25 kg
}

export function formatWeightKg(weightKg: number): string {
  const rounded = roundWeightKg(weightKg);
  if (Number.isInteger(rounded)) return String(rounded);
  return String(Number(rounded.toFixed(2)));
}

/**
 * Determines an exercise-specific progressive overload increment based on biomechanics,
 * muscle mass recruited, equipment type, and current working load.
 */
export function getExerciseWeightProfile(
  exerciseName: string,
  currentWeightKg?: number
): ExerciseWeightProfile {
  const name = exerciseName.toLowerCase();
  const weight = typeof currentWeightKg === 'number' && Number.isFinite(currentWeightKg)
    ? Math.max(0, currentWeightKg)
    : undefined;

  // 1. Bodyweight-primary movements (can still track 0 kg bodyweight or added vest/plate/DB)
  const isBodyweightPrimary =
    /\b(burpees?|box\s*jumps?|plank|ab\s*wheel|dead\s*bug|toes[-\s]*to[-\s]*bar|v[-\s]*ups?|mountain\s*climbers?|hollow\s*hold|push[-\s]*ups?|jumping\s*jacks?|sit[-\s]*ups?|bicycle\s*crunch)\b/.test(
      name
    );
  if (isBodyweightPrimary) {
    const incrementKg = weight !== undefined && weight > 0 ? 1 : 2;
    return {
      tier: 'bodyweight_optional_load',
      tierLabelHebrew: 'משקל גוף / תוספת עומס',
      incrementKg,
      stepKg: 1,
      isBodyweightFriendly: true,
      defaultEstimateHintKg: 0,
    };
  }

  // 2. Small muscle / isolation / core-cable / shoulder-isolation exercises
  const isIsolation =
    /\b(lateral\s*raises?|front\s*raises?|rear\s*delt|face\s*pulls?|band\s*pull[-\s]*aparts?|bicep|hammer\s*curl|preacher\s*curl|tricep|pushdown|skull\s*crusher|calf\s*raises?|hamstring\s*curl|leg\s*curl|leg\s*extension|pallof|core\s*rotation|cable\s*fly|chest\s*fly|pec\s*deck|shrugs?|wrist)\b/.test(
      name
    );
  if (isIsolation) {
    // Calves & leg curls/extensions handle slightly larger jumps once load is moderate
    const isLowerIsolation = /\b(calf|hamstring\s*curl|leg\s*curl|leg\s*extension)\b/.test(name);
    const incrementKg = isLowerIsolation
      ? weight !== undefined && weight >= 20
        ? 2.5
        : 2
      : weight !== undefined && weight >= 14
        ? 2
        : 1;
    return {
      tier: 'isolation_small_muscle',
      tierLabelHebrew: 'תרגיל מבודד / שרירים קטנים',
      incrementKg,
      stepKg: incrementKg >= 2 ? 1 : 0.5,
      isBodyweightFriendly: false,
      defaultEstimateHintKg: isLowerIsolation ? 12 : 8,
    };
  }

  // 2.5. Kettlebell-specific compound & core exercises (standard KB jumps are 2–4 kg)
  const isKettlebellExercise = /\bkettlebell\b/.test(name);
  if (isKettlebellExercise) {
    const isKbCore = /\b(halo|russian\s*twist|windmill|turkish|carry|core)\b/.test(name);
    if (isKbCore) {
      return {
        tier: 'isolation_small_muscle',
        tierLabelHebrew: 'תרגיל ליבה עם קטלבל',
        incrementKg: 2,
        stepKg: 2,
        isBodyweightFriendly: false,
        defaultEstimateHintKg: 8,
      };
    }
    const isKbHeavyLower = /\b(goblet\s*squat|swing|deadlift|rdl)\b/.test(name);
    return {
      tier: isKbHeavyLower ? 'heavy_lower_compound' : 'unilateral_dumbbell',
      tierLabelHebrew: isKbHeavyLower ? 'תרגיל קטלבל כבד (רגליים / אגן)' : 'תרגיל קטלבל בינוני (כוח ושליטה)',
      incrementKg: isKbHeavyLower && weight !== undefined && weight >= 20 ? 4 : 2,
      stepKg: 2,
      isBodyweightFriendly: false,
      defaultEstimateHintKg: isKbHeavyLower ? 16 : 12,
    };
  }

  // 3. Unilateral lower/upper or dumbbell-driven compound exercises
  const isUnilateralOrDumbbellCompound =
    /\b(bulgarian|split\s*squat|lunges?|step[-\s]*ups?|single[-\s]*arm|single[-\s]*leg|one[-\s]*arm|overhead\s*dumbbell|dumbbell\s*shoulder|arnold\s*press|incline\s*dumbbell|dumbbell\s*chest|bent[-\s]*over\s*dumbbell|dumbbell\s*snatch|goblet\s*squat\s*\/\s*barbell)\b/.test(
      name
    );
  if (isUnilateralOrDumbbellCompound) {
    // Standard gym dumbbell jumps are typically +2 kg per dumbbell (or +2.5 kg when heavier)
    const incrementKg = weight !== undefined && weight >= 30 ? 2.5 : 2;
    return {
      tier: 'unilateral_dumbbell',
      tierLabelHebrew: 'תרגיל חד-צדדי / משקולות יד',
      incrementKg,
      stepKg: 1,
      isBodyweightFriendly: false,
      defaultEstimateHintKg: 12,
    };
  }

  // 4. Heavy lower-body bilateral compounds (Squat, Deadlift, RDL, Hip Thrust, Leg Press)
  const isHeavyLower =
    /\b(back\s*squat|barbell\s*squat|front\s*squat|deadlift|rdl|hip\s*thrust|glute\s*bridge|leg\s*press|hack\s*squat|good\s*morning)\b/.test(
      name
    );
  if (isHeavyLower) {
    // Barbell/machine heavy lower lifts progress cleanly by +5 kg at >= 30 kg, or +2.5 kg at lighter starting weights
    const incrementKg = weight !== undefined && weight < 30 ? 2.5 : 5;
    return {
      tier: 'heavy_lower_compound',
      tierLabelHebrew: 'תרגיל כוח מורכב לפלג גוף תחתון',
      incrementKg,
      stepKg: 2.5,
      isBodyweightFriendly: false,
      defaultEstimateHintKg: 40,
    };
  }

  // 5. Heavy upper-body & full-body compounds (Bench Press, Pull-Ups/Lat Pulldown, Rows, Thrusters, OHP)
  const isHeavyUpperOrFull =
    /\b(bench\s*press|chest\s*press|pull[-\s]*ups?|chin[-\s]*ups?|lat\s*pulldown|ring\s*rows?|barbell\s*row|seated\s*row|cable\s*row|row|overhead\s*press|shoulder\s*press|military\s*press|push\s*press|thrusters?|clean|snatch|dips?)\b/.test(
      name
    );
  if (isHeavyUpperOrFull) {
    return {
      tier: 'heavy_upper_compound',
      tierLabelHebrew: 'תרגיל מורכב לפלג גוף עליון / כוח מתפרץ',
      incrementKg: 2.5,
      stepKg: 2.5,
      isBodyweightFriendly: /\b(pull[-\s]*ups?|chin[-\s]*ups?|ring\s*rows?|dips?)\b/.test(name),
      defaultEstimateHintKg: 30,
    };
  }

  // Fallback for any custom/AI-remixed exercise
  return {
    tier: 'heavy_upper_compound',
    tierLabelHebrew: 'תרגיל כוח כללי',
    incrementKg: 2.5,
    stepKg: 1,
    isBodyweightFriendly: false,
    defaultEstimateHintKg: 15,
  };
}

/**
 * Computes the progressive overload recommendation for the next session:
 * more weight (tailored to the specific exercise) and 1 rep fewer.
 */
export function computeProgressiveOverload(
  record: ExerciseWeightRecord,
  fallbackReps = 8
): ProgressiveOverloadSuggestion {
  const baseWeight = roundWeightKg(record.lastWeightKg);
  const baseReps =
    Number.isFinite(record.lastReps) && record.lastReps >= 1
      ? Math.round(record.lastReps)
      : Math.max(1, Math.round(fallbackReps));

  const profile = getExerciseWeightProfile(record.exerciseName, baseWeight);
  const suggestedWeightKg = roundWeightKg(baseWeight + profile.incrementKg);
  const suggestedReps = Math.max(1, baseReps - 1);

  return {
    exerciseKey: record.exerciseKey,
    exerciseName: record.exerciseName,
    previousWeightKg: baseWeight,
    previousReps: baseReps,
    suggestedWeightKg,
    suggestedReps,
    weightDeltaKg: roundWeightKg(suggestedWeightKg - baseWeight),
    repsDelta: suggestedReps - baseReps,
    profile,
  };
}

/**
 * Creates or updates an exercise weight record cleanly.
 */
export function upsertExerciseWeightRecord(params: {
  existing?: ExerciseWeightRecord;
  exerciseName: string;
  weightKg: number;
  reps: number;
  loggedAtIso?: string;
  incrementSessionCount?: boolean;
}): ExerciseWeightRecord {
  const exerciseKey = normalizeExerciseWeightKey(params.exerciseName);
  const cleanWeight = roundWeightKg(params.weightKg);
  const cleanReps = Math.max(1, Math.min(100, Math.round(params.reps) || 8));
  const nowIso = (params.loggedAtIso ?? new Date().toISOString()).slice(0, 40);

  if (!params.existing) {
    return {
      exerciseKey,
      exerciseName: params.exerciseName.trim().slice(0, 120),
      lastWeightKg: cleanWeight,
      lastReps: cleanReps,
      bestWeightKg: cleanWeight,
      sessionsCount: 1,
      lastLoggedAt: nowIso,
    };
  }

  return {
    exerciseKey,
    exerciseName: params.exerciseName.trim().slice(0, 120) || params.existing.exerciseName,
    lastWeightKg: cleanWeight,
    lastReps: cleanReps,
    bestWeightKg: Math.max(roundWeightKg(params.existing.bestWeightKg), cleanWeight),
    sessionsCount: params.incrementSessionCount
      ? Math.min(10000, (params.existing.sessionsCount || 1) + 1)
      : Math.max(1, params.existing.sessionsCount || 1),
    lastLoggedAt: nowIso,
  };
}

/**
 * Merges local and cloud weight maps, choosing the most recent log per exercise
 * while preserving the highest bestWeightKg and sessionsCount.
 */
export function mergeExerciseWeights(
  localMap: Record<string, ExerciseWeightRecord>,
  cloudMap: Record<string, ExerciseWeightRecord>
): Record<string, ExerciseWeightRecord> {
  const merged: Record<string, ExerciseWeightRecord> = { ...localMap };

  for (const [key, remote] of Object.entries(cloudMap)) {
    const local = merged[key];
    if (!local) {
      merged[key] = remote;
      continue;
    }

    const remoteIsNewer = (remote.lastLoggedAt || '') >= (local.lastLoggedAt || '');
    const newer = remoteIsNewer ? remote : local;
    merged[key] = {
      ...newer,
      bestWeightKg: Math.max(roundWeightKg(local.bestWeightKg), roundWeightKg(remote.bestWeightKg)),
      sessionsCount: Math.max(local.sessionsCount || 1, remote.sessionsCount || 1),
    };
  }

  return merged;
}

/**
 * Builds the Hebrew voice coach guidance snippet when starting Set 1 of an exercise.
 */
export function buildExerciseWeightVoiceCue(params: {
  exerciseName: string;
  baselineRecord?: ExerciseWeightRecord;
  defaultReps: number;
}): string {
  const { exerciseName, baselineRecord, defaultReps } = params;
  if (!baselineRecord) {
    const profile = getExerciseWeightProfile(exerciseName);
    if (profile.isBodyweightFriendly) {
      return 'זו הפעם הראשונה שלך בתרגיל. הערך אם להוסיף משקל או לעבוד עם משקל גוף והזן למעקב.';
    }
    return 'זו הפעם הראשונה שלך בתרגיל. הערך כמה משקל אתה יכול להרים והזן אותו למעקב לאימון הבא.';
  }

  const suggestion = computeProgressiveOverload(baselineRecord, defaultReps);
  const prevStr =
    suggestion.previousWeightKg === 0
      ? 'משקל גוף'
      : `${formatWeightKg(suggestion.previousWeightKg)} קילו`;
  const nextStr = `${formatWeightKg(suggestion.suggestedWeightKg)} קילו`;

  return `באימון הקודם עשית ${prevStr} ל-${suggestion.previousReps} חזרות. הצעה לשיפור: ${nextStr} ל-${suggestion.suggestedReps} חזרות.`;
}
