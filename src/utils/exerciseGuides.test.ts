import test from 'node:test';
import assert from 'node:assert/strict';
import { WORKOUT_PROGRAMS } from '../data/workoutPlan';
import { getExerciseFormGuide } from './exerciseGuides';

test('every built-in exercise has a complete Hebrew form guide and valid YouTube demo URL', () => {
  for (const program of WORKOUT_PROGRAMS) {
    const uniqueNames = new Set(program.sets.map((s) => s.exerciseName));
    for (const name of uniqueNames) {
      assert.ok(
        !/slider|stability ball/i.test(name),
        `Built-in program should not contain slider or stability ball exercise: ${name}`
      );
      const guide = getExerciseFormGuide(name);
      assert.ok(guide.targetMuscles.length >= 4);
      assert.equal(guide.steps.length, 3);
      assert.ok(guide.keyTip.length >= 10);
      assert.ok(guide.youtubeUrl.startsWith('https://www.youtube.com/results?search_query='));
    }
  }
});

test('getExerciseFormGuide produces tailored Hebrew guidance for custom AI-remixed exercises', () => {
  const pressGuide = getExerciseFormGuide('Arnold Dumbbell Press');
  assert.match(pressGuide.targetMuscles, /כתפיים/);
  assert.equal(pressGuide.steps.length, 3);

  const rowGuide = getExerciseFormGuide('Seated Cable Row');
  assert.match(rowGuide.targetMuscles, /גב/);
  assert.equal(rowGuide.steps.length, 3);

  const coreGuide = getExerciseFormGuide('Suitcase Carry Core Hold');
  assert.match(coreGuide.targetMuscles, /ליבה/);
});
