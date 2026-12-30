import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWorkoutSteps,
  getWorkoutsByCategory,
  groupStepsByExercise,
  WORKOUT_CATEGORIES,
  WORKOUT_PROGRAMS,
} from '../data/workoutPlan';
import {
  assignUniqueRemixTitle,
  buildRemixedWorkoutProgram,
  collectCategoryExerciseHistory,
  expandExerciseBlocksToSets,
  summarizeWorkoutToBlocks,
  validateAndNormalizeRemixResponse,
} from './workoutRemix';

test('every workout category has complete default workouts with 8 strictly unique exercises including a dedicated core exercise', () => {
  assert.equal(WORKOUT_CATEGORIES.length, 4);
  for (const cat of WORKOUT_CATEGORIES) {
    const programs = getWorkoutsByCategory(cat.id);
    assert.ok(programs.length >= 1, `Expected at least 1 default workout for category ${cat.id}`);
    for (const prog of programs) {
      assert.equal(prog.exerciseCount, 8);
      assert.ok(prog.sets.length >= 28);

      const blocks = summarizeWorkoutToBlocks(prog);
      assert.equal(blocks.length, 8);
      assert.equal(blocks[7].isCore, true, `Expected final exercise in ${prog.id} to be marked isCore`);

      const uniqueNames = new Set(blocks.map((b) => b.exerciseName.trim().toLowerCase()));
      assert.equal(uniqueNames.size, 8, `Duplicate exercise found in ${prog.id}`);

      const expanded = expandExerciseBlocksToSets(blocks);
      assert.equal(expanded.length, prog.sets.length);
      assert.equal(expanded[expanded.length - 1].isCore, true);

      const steps = buildWorkoutSteps(prog.sets);
      assert.ok(steps.length > prog.sets.length);

      const groups = groupStepsByExercise(steps);
      assert.equal(groups.length, 8);
      assert.equal(groups[7].isCore, true);
      assert.deepEqual(
        groups.map((g) => g.exerciseName),
        blocks.map((b) => b.exerciseName)
      );
    }
  }

  const fullBodyPrograms = getWorkoutsByCategory('full_body');
  assert.equal(fullBodyPrograms.length, 2);
  const kbWorkout = fullBodyPrograms.find((w) => w.id === 'full-body-kettlebell-1');
  assert.ok(kbWorkout, 'Expected Kettlebell-only Full Body workout');
  const kbBlocks = summarizeWorkoutToBlocks(kbWorkout);
  assert.equal(kbBlocks.length, 8);
  for (const block of kbBlocks) {
    assert.match(block.exerciseName, /kettlebell/i, `Expected kettlebell-only exercise: ${block.exerciseName}`);
  }
  assert.equal(kbBlocks[7].isCore, true);

  const crossfit = getWorkoutsByCategory('crossfit')[0];
  const cfBlocks = summarizeWorkoutToBlocks(crossfit);
  const snatchBlock = cfBlocks.find((b) => b.exerciseName.includes('Snatch'));
  assert.ok(snatchBlock);
  assert.equal(snatchBlock.unilateral, true);
  assert.equal(snatchBlock.sideType, 'arm');
  assert.equal(cfBlocks[7].exerciseName, 'Toes-to-Bar / V-Ups');
  assert.equal(cfBlocks[7].isCore, true);
});

test('summarizeWorkoutToBlocks collapses unilateral and bilateral exercises accurately', () => {
  const lowerWorkout = WORKOUT_PROGRAMS[0];
  const blocks = summarizeWorkoutToBlocks(lowerWorkout);

  assert.equal(blocks.length, 8);
  assert.equal(blocks[0].exerciseName, 'Barbell Back Squat / Goblet Squat');
  assert.equal(blocks[0].sets, 4);
  assert.equal(blocks[0].reps, 8);
  assert.equal(blocks[0].restAfter, 90);
  assert.equal(blocks[0].unilateral, false);

  assert.equal(blocks[2].exerciseName, 'Bulgarian Split Squat');
  assert.equal(blocks[2].sets, 3);
  assert.equal(blocks[2].reps, 12);
  assert.equal(blocks[2].restAfter, 60);
  assert.equal(blocks[2].unilateral, true);
  assert.equal(blocks[2].sideType, 'leg');

  assert.equal(blocks[3].exerciseName, 'Lateral Dumbbell Lunges');
  assert.equal(blocks[3].lastSetRestAfter, 30);

  assert.equal(blocks[7].exerciseName, 'Pallof Press / Cable Core Rotation');
  assert.equal(blocks[7].isCore, true);
});

test('expandExerciseBlocksToSets reproduces exact set count and unilateral 5s switch rest', () => {
  const lowerWorkout = WORKOUT_PROGRAMS[0];
  const blocks = summarizeWorkoutToBlocks(lowerWorkout);
  const expanded = expandExerciseBlocksToSets(blocks);

  assert.equal(expanded.length, lowerWorkout.sets.length);
  const bulgarianSets = expanded.filter((s) => s.exerciseIndex === 3);
  assert.equal(bulgarianSets.length, 6);
  assert.equal(bulgarianSets[0].side, 'רגל ימין');
  assert.equal(bulgarianSets[0].restAfter, 5);
  assert.equal(bulgarianSets[1].side, 'רגל שמאל');
  assert.equal(bulgarianSets[1].restAfter, 60);

  const lateralLungeSets = expanded.filter((s) => s.exerciseIndex === 4);
  assert.equal(lateralLungeSets[lateralLungeSets.length - 1].restAfter, 30);

  const coreSets = expanded.filter((s) => s.exerciseIndex === 8);
  assert.equal(coreSets.length, 3);
  assert.equal(coreSets.every((s) => s.isCore === true), true);
});

test('validateAndNormalizeRemixResponse clamps bounds, deduplicates repeated exercises, preserves isCore, and falls back to source structure', () => {
  const sourceBlocks = summarizeWorkoutToBlocks(WORKOUT_PROGRAMS[0]);
  const raw = {
    title: '  פלג גוף תחתון — רמיקס כוח  ',
    remixRationale: 'שומר על אותו עומס עם תרגילים חדשים.',
    exercises: [
      {
        exerciseName: 'Front Squat',
        originalExerciseName: 'Barbell Back Squat / Goblet Squat',
        swapReason: 'דפוס סקוואט זהה עם דגש קדמי',
        sets: 4,
        reps: 8,
        restAfter: 90,
        unilateral: false,
      },
      {
        exerciseName: 'front   squat',
        sets: 4,
        reps: 8,
        restAfter: 90,
        unilateral: false,
      },
      {
        exerciseName: 'Reverse Deficit Lunge',
        sets: 99,
        reps: 12,
        restAfter: 60,
        unilateral: true,
        sideType: 'leg',
      },
      {
        exerciseName: 'Copenhagen Side Plank',
        sets: 3,
        reps: 16,
        restAfter: 30,
        unilateral: false,
        isCore: true,
      },
    ],
  };

  const validated = validateAndNormalizeRemixResponse(raw, sourceBlocks);
  assert.ok(validated);
  assert.equal(validated.title, 'פלג גוף תחתון — רמיקס כוח');
  assert.equal(validated.exercises.length, 3);
  assert.equal(validated.exercises[0].exerciseName, 'Front Squat');
  assert.equal(validated.exercises[1].exerciseName, 'Reverse Deficit Lunge');
  assert.equal(validated.exercises[1].sets, 10);
  assert.equal(validated.exercises[1].unilateral, true);
  assert.equal(validated.exercises[1].sideType, 'leg');
  assert.equal(validated.exercises[2].exerciseName, 'Copenhagen Side Plank');
  assert.equal(validated.exercises[2].isCore, true);
});

test('assignUniqueRemixTitle numbers workouts sequentially and prevents duplicates', () => {
  const existing = ['אימון 1 — קרוספיט WOD'];
  const second = assignUniqueRemixTitle('אימון 1 — קרוספיט WOD (רמיקס)', existing, 2);
  assert.equal(second, 'אימון 2 — קרוספיט WOD (רמיקס)');

  const existingWithTwo = [...existing, 'אימון 2 — קרוספיט מטבולי'];
  const third = assignUniqueRemixTitle('קרוספיט כוח מתפרץ', existingWithTwo, 3);
  assert.equal(third, 'אימון 3 — קרוספיט כוח מתפרץ');

  const duplicate = assignUniqueRemixTitle('אימון 2 — קרוספיט מטבולי', existingWithTwo, 2);
  assert.equal(duplicate, 'אימון 2 — קרוספיט מטבולי (2)');
});

test('buildRemixedWorkoutProgram and collectCategoryExerciseHistory grow a category library cleanly', () => {
  const crossfitBase = getWorkoutsByCategory('crossfit')[0];
  const remix2 = buildRemixedWorkoutProgram({
    sourceWorkout: crossfitBase,
    focusStyle: 'ברוח זהה',
    existingTitlesInCategory: [crossfitBase.title],
    nextWorkoutNumber: 2,
    remix: {
      title: 'קרוספיט כוח מתפרץ',
      remixRationale: 'וריאציה באותה רוח WOD עם תרגילים חדשים',
      exercises: [
        {
          exerciseIndex: 1,
          exerciseName: 'Dumbbell Devil Press',
          originalExerciseName: 'Thrusters (Barbell / Dumbbell)',
          sets: 4,
          reps: 10,
          restAfter: 60,
          unilateral: false,
        },
        {
          exerciseIndex: 2,
          exerciseName: 'Single-Arm Kettlebell Clean',
          originalExerciseName: 'Single-Arm Dumbbell Snatch',
          sets: 3,
          reps: 10,
          restAfter: 60,
          unilateral: true,
          sideType: 'arm',
        },
        {
          exerciseIndex: 3,
          exerciseName: 'Hollow Rocks',
          originalExerciseName: 'Toes-to-Bar / V-Ups',
          sets: 3,
          reps: 15,
          restAfter: 30,
          unilateral: false,
          isCore: true,
        },
      ],
    },
  });

  assert.equal(remix2.isRemix, true);
  assert.equal(remix2.categoryId, 'crossfit');
  assert.equal(remix2.title, 'אימון 2 — קרוספיט כוח מתפרץ');
  assert.equal(remix2.sets.length, 13);
  assert.equal(remix2.sets[4].side, 'יד ימין');
  assert.equal(remix2.sets[12].isCore, true);
  assert.match(remix2.id, /^[a-zA-Z0-9_-]+$/);

  const used = collectCategoryExerciseHistory([crossfitBase, remix2]);
  assert.deepEqual(used, ['Dumbbell Devil Press', 'Single-Arm Kettlebell Clean', 'Hollow Rocks']);
});
