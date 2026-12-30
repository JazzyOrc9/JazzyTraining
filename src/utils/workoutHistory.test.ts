import test from 'node:test';
import assert from 'node:assert/strict';
import { WORKOUT_PROGRAMS } from '../data/workoutPlan';
import {
  computeDailyActivityStrip,
  computeHistoryStats,
  createWorkoutSessionRecord,
  filterWorkoutHistory,
  formatSessionDurationHebrew,
} from './workoutHistory';

test('createWorkoutSessionRecord computes reps, clamps sets, and extracts unique exercises', () => {
  const lower = WORKOUT_PROGRAMS[0];
  const record = createWorkoutSessionRecord({
    workout: lower,
    durationSec: 2100,
    completedSets: 999,
    effortRating: 4,
    notes: '  הרגיש מעולה  ',
  });

  assert.equal(record.completedSets, lower.sets.length);
  assert.equal(record.totalSets, lower.sets.length);
  assert.equal(record.exerciseNames.length, 8);
  assert.equal(record.notes, 'הרגיש מעולה');
  assert.equal(record.effortRating, 4);
  assert.ok(record.totalReps > 0);
});

test('computeHistoryStats calculates totals, weekly count, remix count, and streak', () => {
  const now = new Date('2026-12-29T12:00:00.000Z');
  const today = createWorkoutSessionRecord({
    workout: WORKOUT_PROGRAMS[0],
    durationSec: 1800,
    completedSets: 29,
    completedAt: '2026-12-29T09:00:00.000Z',
  });
  const yesterday = createWorkoutSessionRecord({
    workout: { ...WORKOUT_PROGRAMS[3], isRemix: true },
    durationSec: 1500,
    completedSets: 28,
    completedAt: '2026-12-28T10:00:00.000Z',
  });

  const stats = computeHistoryStats([today, yesterday], now);
  assert.equal(stats.totalWorkouts, 2);
  assert.equal(stats.workoutsThisWeek, 2);
  assert.equal(stats.remixCount, 1);
  assert.equal(stats.totalSets, 57);
  assert.equal(stats.totalMinutes, 55);
  assert.equal(stats.currentStreakDays, 2);
});

test('filterWorkoutHistory sorts newest first and filters by category or remix', () => {
  const older = createWorkoutSessionRecord({
    workout: WORKOUT_PROGRAMS[0],
    durationSec: 1200,
    completedSets: 10,
    completedAt: '2026-12-20T09:00:00.000Z',
  });
  const newerRemix = createWorkoutSessionRecord({
    workout: { ...WORKOUT_PROGRAMS[3], isRemix: true },
    durationSec: 1500,
    completedSets: 20,
    completedAt: '2026-12-28T09:00:00.000Z',
  });

  const all = filterWorkoutHistory([older, newerRemix], 'all');
  assert.equal(all[0].id, newerRemix.id);
  assert.equal(filterWorkoutHistory([older, newerRemix], 'remix').length, 1);
  assert.equal(filterWorkoutHistory([older, newerRemix], 'lower').length, 1);
});

test('computeDailyActivityStrip produces 14 days ending today and formats duration in Hebrew', () => {
  const now = new Date('2026-12-29T12:00:00.000Z');
  const s = createWorkoutSessionRecord({
    workout: WORKOUT_PROGRAMS[0],
    durationSec: 1800,
    completedSets: 29,
    completedAt: '2026-12-29T08:00:00.000Z',
  });

  const strip = computeDailyActivityStrip([s], 14, now);
  assert.equal(strip.length, 14);
  assert.equal(strip[13].count, 1);
  assert.equal(formatSessionDurationHebrew(45), '45 שנ׳');
  assert.equal(formatSessionDurationHebrew(1800), '30 דק׳');
});
