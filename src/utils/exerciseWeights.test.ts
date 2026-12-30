import test from 'node:test';
import assert from 'node:assert/strict';
import { WORKOUT_PROGRAMS } from '../data/workoutPlan';
import {
  buildExerciseWeightVoiceCue,
  computeProgressiveOverload,
  getExerciseWeightProfile,
  mergeExerciseWeights,
  normalizeExerciseWeightKey,
  upsertExerciseWeightRecord,
  type ExerciseWeightRecord,
} from './exerciseWeights';

test('normalizeExerciseWeightKey generates valid Firestore document IDs for every built-in exercise and Hebrew names', () => {
  const validIdRegex = /^[a-zA-Z0-9_-]{1,96}$/;
  const keys = new Set<string>();

  for (const program of WORKOUT_PROGRAMS) {
    const uniqueNames = new Set(program.sets.map((s) => s.exerciseName));
    for (const name of uniqueNames) {
      const key = normalizeExerciseWeightKey(name);
      assert.match(key, validIdRegex, `Invalid Firestore ID for "${name}": ${key}`);
      keys.add(key);
    }
  }

  // Hebrew-only custom exercise names should also produce distinct, valid IDs
  const heb1 = normalizeExerciseWeightKey('סקוואט כנגד מוט');
  const heb2 = normalizeExerciseWeightKey('דדליפט רומני');
  assert.match(heb1, validIdRegex);
  assert.match(heb2, validIdRegex);
  assert.notEqual(heb1, heb2);
});

test('getExerciseWeightProfile and computeProgressiveOverload tailor increments to the specific exercise and reduce reps by 1', () => {
  // Heavy lower compound (>= 30kg) -> +5 kg, -1 rep
  const squatRecord: ExerciseWeightRecord = {
    exerciseKey: normalizeExerciseWeightKey('Barbell Back Squat / Goblet Squat'),
    exerciseName: 'Barbell Back Squat / Goblet Squat',
    lastWeightKg: 60,
    lastReps: 8,
    bestWeightKg: 60,
    sessionsCount: 1,
    lastLoggedAt: '2026-12-28T10:00:00.000Z',
  };
  const squatSug = computeProgressiveOverload(squatRecord, 8);
  assert.equal(squatSug.weightDeltaKg, 5);
  assert.equal(squatSug.suggestedWeightKg, 65);
  assert.equal(squatSug.suggestedReps, 7);
  assert.equal(squatSug.repsDelta, -1);

  // Heavy lower compound at light starting weight (< 30kg, e.g. Goblet Squat) -> +2.5 kg, -1 rep
  const lightSquatSug = computeProgressiveOverload({ ...squatRecord, lastWeightKg: 16 }, 8);
  assert.equal(lightSquatSug.weightDeltaKg, 2.5);
  assert.equal(lightSquatSug.suggestedWeightKg, 18.5);
  assert.equal(lightSquatSug.suggestedReps, 7);

  // Heavy upper compound (Bench Press) -> +2.5 kg, -1 rep
  const benchSug = computeProgressiveOverload(
    {
      exerciseKey: normalizeExerciseWeightKey('Barbell / Dumbbell Bench Press'),
      exerciseName: 'Barbell / Dumbbell Bench Press',
      lastWeightKg: 50,
      lastReps: 8,
      bestWeightKg: 50,
      sessionsCount: 1,
      lastLoggedAt: '2026-12-28T10:00:00.000Z',
    },
    8
  );
  assert.equal(benchSug.weightDeltaKg, 2.5);
  assert.equal(benchSug.suggestedWeightKg, 52.5);
  assert.equal(benchSug.suggestedReps, 7);

  // Unilateral dumbbell exercise -> +2 kg, -1 rep
  const splitSquatSug = computeProgressiveOverload(
    {
      exerciseKey: normalizeExerciseWeightKey('Bulgarian Split Squat'),
      exerciseName: 'Bulgarian Split Squat',
      lastWeightKg: 12,
      lastReps: 12,
      bestWeightKg: 12,
      sessionsCount: 1,
      lastLoggedAt: '2026-12-28T10:00:00.000Z',
    },
    12
  );
  assert.equal(splitSquatSug.weightDeltaKg, 2);
  assert.equal(splitSquatSug.suggestedWeightKg, 14);
  assert.equal(splitSquatSug.suggestedReps, 11);

  // Light isolation exercise (Lateral Raises) -> +1 kg, -1 rep
  const lateralSug = computeProgressiveOverload(
    {
      exerciseKey: normalizeExerciseWeightKey('Dumbbell Lateral Raises'),
      exerciseName: 'Dumbbell Lateral Raises',
      lastWeightKg: 6,
      lastReps: 15,
      bestWeightKg: 6,
      sessionsCount: 1,
      lastLoggedAt: '2026-12-28T10:00:00.000Z',
    },
    15
  );
  assert.equal(lateralSug.weightDeltaKg, 1);
  assert.equal(lateralSug.suggestedWeightKg, 7);
  assert.equal(lateralSug.suggestedReps, 14);

  // Bodyweight-primary exercise logged at 0 kg -> +2 kg optional load, -1 rep
  const burpeeProfile = getExerciseWeightProfile('Burpees (Chest-to-Floor)', 0);
  assert.equal(burpeeProfile.isBodyweightFriendly, true);
  const burpeeSug = computeProgressiveOverload(
    {
      exerciseKey: normalizeExerciseWeightKey('Burpees (Chest-to-Floor)'),
      exerciseName: 'Burpees (Chest-to-Floor)',
      lastWeightKg: 0,
      lastReps: 10,
      bestWeightKg: 0,
      sessionsCount: 1,
      lastLoggedAt: '2026-12-28T10:00:00.000Z',
    },
    10
  );
  assert.equal(burpeeSug.suggestedWeightKg, 2);
  assert.equal(burpeeSug.suggestedReps, 9);
});

test('upsertExerciseWeightRecord and mergeExerciseWeights preserve PRs and newest logs', () => {
  const first = upsertExerciseWeightRecord({
    exerciseName: 'Romanian Deadlift',
    weightKg: 70,
    reps: 8,
    loggedAtIso: '2026-12-20T09:00:00.000Z',
  });
  assert.equal(first.bestWeightKg, 70);
  assert.equal(first.sessionsCount, 1);

  const second = upsertExerciseWeightRecord({
    existing: first,
    exerciseName: 'Romanian Deadlift',
    weightKg: 75,
    reps: 7,
    loggedAtIso: '2026-12-27T09:00:00.000Z',
    incrementSessionCount: true,
  });
  assert.equal(second.bestWeightKg, 75);
  assert.equal(second.sessionsCount, 2);

  const merged = mergeExerciseWeights(
    { [first.exerciseKey]: { ...first, bestWeightKg: 80 } },
    { [second.exerciseKey]: second }
  );
  assert.equal(merged[first.exerciseKey].lastWeightKg, 75);
  assert.equal(merged[first.exerciseKey].bestWeightKg, 80);
  assert.equal(merged[first.exerciseKey].sessionsCount, 2);
});

test('buildExerciseWeightVoiceCue gives first-time estimation cue and returning overload cue', () => {
  const firstTimeCue = buildExerciseWeightVoiceCue({
    exerciseName: 'Romanian Deadlift',
    defaultReps: 8,
  });
  assert.match(firstTimeCue, /פעם הראשונה/);
  assert.match(firstTimeCue, /הערך/);

  const returningCue = buildExerciseWeightVoiceCue({
    exerciseName: 'Romanian Deadlift',
    baselineRecord: {
      exerciseKey: normalizeExerciseWeightKey('Romanian Deadlift'),
      exerciseName: 'Romanian Deadlift',
      lastWeightKg: 60,
      lastReps: 8,
      bestWeightKg: 60,
      sessionsCount: 1,
      lastLoggedAt: '2026-12-27T09:00:00.000Z',
    },
    defaultReps: 8,
  });
  assert.match(returningCue, /60 קילו/);
  assert.match(returningCue, /65 קילו/);
  assert.match(returningCue, /7 חזרות/);
});
