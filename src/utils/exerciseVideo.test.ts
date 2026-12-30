import test from 'node:test';
import assert from 'node:assert/strict';
import { WORKOUT_PROGRAMS } from '../data/workoutPlan';
import {
  buildExerciseYoutubeUrl,
  normalizeExerciseForVideoQuery,
} from './exerciseVideo';

test('normalizeExerciseForVideoQuery handles equipment slashes, exercise alternatives, and parentheticals', () => {
  assert.equal(
    normalizeExerciseForVideoQuery('Barbell Back Squat / Goblet Squat'),
    'Barbell Back Squat'
  );
  assert.equal(
    normalizeExerciseForVideoQuery('Barbell / Dumbbell Bench Press'),
    'Dumbbell Bench Press'
  );
  assert.equal(
    normalizeExerciseForVideoQuery('Kettlebell / Barbell RDL'),
    'Barbell RDL'
  );
  assert.equal(
    normalizeExerciseForVideoQuery('Lying / Seated Leg Curl'),
    'Seated Leg Curl'
  );
  assert.equal(
    normalizeExerciseForVideoQuery('Thrusters (Barbell / Dumbbell)'),
    'Thrusters'
  );
  assert.equal(
    normalizeExerciseForVideoQuery('Burpees (Chest-to-Floor)'),
    'Burpees Chest-to-Floor'
  );
  assert.equal(normalizeExerciseForVideoQuery('Romanian Deadlift'), 'Romanian Deadlift');
});

test('buildExerciseYoutubeUrl generates valid YouTube tutorial links for every built-in exercise', () => {
  const uniqueNames = new Set<string>();
  for (const program of WORKOUT_PROGRAMS) {
    for (const setSpec of program.sets) {
      uniqueNames.add(setSpec.exerciseName);
    }
  }

  assert.ok(uniqueNames.size >= 30, `Expected at least 30 unique exercises, got ${uniqueNames.size}`);

  for (const name of uniqueNames) {
    const urlStr = buildExerciseYoutubeUrl(name);
    const parsed = new URL(urlStr);
    assert.equal(parsed.origin, 'https://www.youtube.com');
    assert.equal(parsed.pathname, '/results');
    const query = parsed.searchParams.get('search_query') ?? '';
    assert.ok(query.length > 10, `Query too short for "${name}": "${query}"`);
    assert.ok(query.includes('proper form'), `Query missing form tutorial hint for "${name}"`);
    assert.ok(!query.includes('/'), `Query still contains raw slash for "${name}": "${query}"`);
  }
});
