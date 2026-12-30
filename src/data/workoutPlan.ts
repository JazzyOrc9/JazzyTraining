export type WorkoutCategoryId = 'lower' | 'upper' | 'full_body' | 'crossfit';

export interface WorkoutCategory {
  id: WorkoutCategoryId;
  name: string;
  description: string;
  imageUrl: string;
}

export type StepKind = 'work' | 'rest';

export interface WorkoutSetSpec {
  exerciseIndex: number;
  exerciseName: string;
  side?: 'רגל ימין' | 'רגל שמאל' | 'יד ימין' | 'יד שמאל';
  setNumber: number;
  totalSets: number;
  name: string;
  reps: number;
  restAfter: number;
  isCore?: boolean;
}

export interface WorkoutStep {
  id: number;
  kind: StepKind;
  label: string;
  exerciseName: string;
  exerciseIndex: number;
  setNumber?: number;
  totalSets?: number;
  side?: 'רגל ימין' | 'רגל שמאל' | 'יד ימין' | 'יד שמאל';
  next: string;
  reps?: number;
  duration?: number;
  isLegSwitch?: boolean;
  workSetOrdinal?: number;
  isCore?: boolean;
}

export interface ExerciseBlock {
  exerciseIndex: number;
  exerciseName: string;
  originalExerciseName?: string;
  swapReason?: string;
  sets: number;
  reps: number;
  restAfter: number;
  lastSetRestAfter?: number;
  unilateral?: boolean;
  sideType?: 'leg' | 'arm';
  isCore?: boolean;
}

export interface WorkoutProgram {
  id: string;
  categoryId: WorkoutCategoryId;
  title: string;
  subtitle: string;
  exerciseCount: number;
  sets: WorkoutSetSpec[];
  isRemix?: boolean;
  remixedFromId?: string;
  remixedFromTitle?: string;
  remixRationale?: string;
  focusStyle?: string;
  exercises?: ExerciseBlock[];
  createdAt?: string;
}

export const WORKOUT_CATEGORIES: WorkoutCategory[] = [
  {
    id: 'lower',
    name: 'פלג גוף תחתון',
    description: 'כוח, יציבות ובניית רגליים, ישבן וליבה',
    imageUrl: '/src/assets/images/studio_lower_body_1798537622846.jpg',
  },
  {
    id: 'upper',
    name: 'פלג גוף עליון',
    description: 'חזה, גב, כתפיים וידיים בעצימות מדויקת',
    imageUrl: '/src/assets/images/studio_upper_body_1798537621878.jpg',
  },
  {
    id: 'full_body',
    name: 'Full Body',
    description: 'שילוב כוח ותנועה פונקציונלית לכל הגוף',
    imageUrl: '/src/assets/images/studio_full_body_1798537622208.jpg',
  },
  {
    id: 'crossfit',
    name: 'קרוספיט',
    description: 'עבודה מטבולית עצימה, כוח מתפרץ וסבולת',
    imageUrl: '/src/assets/images/studio_crossfit_1798537622304.jpg',
  },
];

const INITIAL_WORKOUT_SETS: WorkoutSetSpec[] = [
  // 1. Barbell Back Squat / Goblet Squat (4x8, מנוחה 90 שנ')
  ...Array.from({ length: 4 }, (_, i) => ({
    exerciseIndex: 1,
    exerciseName: 'Barbell Back Squat / Goblet Squat',
    setNumber: i + 1,
    totalSets: 4,
    name: `Barbell Back Squat / Goblet Squat (סט ${i + 1}/4)`,
    reps: 8,
    restAfter: 90,
  })),
  // 2. Romanian Deadlift (4x8, מנוחה 90 שנ')
  ...Array.from({ length: 4 }, (_, i) => ({
    exerciseIndex: 2,
    exerciseName: 'Romanian Deadlift',
    setNumber: i + 1,
    totalSets: 4,
    name: `Romanian Deadlift (סט ${i + 1}/4)`,
    reps: 8,
    restAfter: 90,
  })),
  // 3. Bulgarian Split Squat (3x12 לכל רגל, מנוחה 60 שנ' אחרי זוג רגליים)
  ...Array.from({ length: 3 }, (_, i) => [
    {
      exerciseIndex: 3,
      exerciseName: 'Bulgarian Split Squat',
      side: 'רגל ימין' as const,
      setNumber: i + 1,
      totalSets: 3,
      name: `Bulgarian Split Squat — רגל ימין (סט ${i + 1}/3)`,
      reps: 12,
      restAfter: 5,
    },
    {
      exerciseIndex: 3,
      exerciseName: 'Bulgarian Split Squat',
      side: 'רגל שמאל' as const,
      setNumber: i + 1,
      totalSets: 3,
      name: `Bulgarian Split Squat — רגל שמאל (סט ${i + 1}/3)`,
      reps: 12,
      restAfter: 60,
    },
  ]).flat(),
  // 4. Lateral Dumbbell Lunges (3x12 לכל רגל, מנוחה 60 שנ', ובסט אחרון 30 שנ' לתרגיל 5)
  ...Array.from({ length: 3 }, (_, i) => [
    {
      exerciseIndex: 4,
      exerciseName: 'Lateral Dumbbell Lunges',
      side: 'רגל ימין' as const,
      setNumber: i + 1,
      totalSets: 3,
      name: `Lateral Dumbbell Lunges — רגל ימין (סט ${i + 1}/3)`,
      reps: 12,
      restAfter: 5,
    },
    {
      exerciseIndex: 4,
      exerciseName: 'Lateral Dumbbell Lunges',
      side: 'רגל שמאל' as const,
      setNumber: i + 1,
      totalSets: 3,
      name: `Lateral Dumbbell Lunges — רגל שמאל (סט ${i + 1}/3)`,
      reps: 12,
      restAfter: i === 2 ? 30 : 60,
    },
  ]).flat(),
  // 5. Dumbbell Calf Raises (3x16, מנוחה 30 שנ')
  ...Array.from({ length: 3 }, (_, i) => ({
    exerciseIndex: 5,
    exerciseName: 'Dumbbell Calf Raises',
    setNumber: i + 1,
    totalSets: 3,
    name: `Dumbbell Calf Raises (סט ${i + 1}/3)`,
    reps: 16,
    restAfter: 30,
  })),
  // 6. Glute Bridge / Hip Thrust (3x16, מנוחה 30 שנ')
  ...Array.from({ length: 3 }, (_, i) => ({
    exerciseIndex: 6,
    exerciseName: 'Glute Bridge / Hip Thrust',
    setNumber: i + 1,
    totalSets: 3,
    name: `Glute Bridge / Hip Thrust (סט ${i + 1}/3)`,
    reps: 16,
    restAfter: 30,
  })),
  // 7. Lying / Seated Leg Curl (3x14, מנוחה 30 שנ')
  ...Array.from({ length: 3 }, (_, i) => ({
    exerciseIndex: 7,
    exerciseName: 'Lying / Seated Leg Curl',
    setNumber: i + 1,
    totalSets: 3,
    name: `Lying / Seated Leg Curl (סט ${i + 1}/3)`,
    reps: 14,
    restAfter: 30,
  })),
  // 8. Pallof Press / Cable Core Rotation (ליבה, 3x16, מנוחה 30 שנ')
  ...Array.from({ length: 3 }, (_, i) => ({
    exerciseIndex: 8,
    exerciseName: 'Pallof Press / Cable Core Rotation',
    setNumber: i + 1,
    totalSets: 3,
    name: `Pallof Press / Cable Core Rotation (סט ${i + 1}/3)`,
    reps: 16,
    restAfter: 30,
    isCore: true,
  })),
];

const UPPER_BODY_WORKOUT_SETS: WorkoutSetSpec[] = [
  // 1. Barbell / Dumbbell Bench Press (4x8, מנוחה 90 שנ')
  ...Array.from({ length: 4 }, (_, i) => ({
    exerciseIndex: 1,
    exerciseName: 'Barbell / Dumbbell Bench Press',
    setNumber: i + 1,
    totalSets: 4,
    name: `Barbell / Dumbbell Bench Press (סט ${i + 1}/4)`,
    reps: 8,
    restAfter: 90,
  })),
  // 2. Pull-Ups / Lat Pulldown (4x8, מנוחה 90 שנ')
  ...Array.from({ length: 4 }, (_, i) => ({
    exerciseIndex: 2,
    exerciseName: 'Pull-Ups / Lat Pulldown',
    setNumber: i + 1,
    totalSets: 4,
    name: `Pull-Ups / Lat Pulldown (סט ${i + 1}/4)`,
    reps: 8,
    restAfter: 90,
  })),
  // 3. Single-Arm Dumbbell Row (3x12 לכל יד, מנוחה 60 שנ' אחרי זוג ידיים)
  ...Array.from({ length: 3 }, (_, i) => [
    {
      exerciseIndex: 3,
      exerciseName: 'Single-Arm Dumbbell Row',
      side: 'יד ימין' as const,
      setNumber: i + 1,
      totalSets: 3,
      name: `Single-Arm Dumbbell Row — יד ימין (סט ${i + 1}/3)`,
      reps: 12,
      restAfter: 5,
    },
    {
      exerciseIndex: 3,
      exerciseName: 'Single-Arm Dumbbell Row',
      side: 'יד שמאל' as const,
      setNumber: i + 1,
      totalSets: 3,
      name: `Single-Arm Dumbbell Row — יד שמאל (סט ${i + 1}/3)`,
      reps: 12,
      restAfter: 60,
    },
  ]).flat(),
  // 4. Overhead Dumbbell Shoulder Press (3x10, מנוחה 60 שנ')
  ...Array.from({ length: 3 }, (_, i) => ({
    exerciseIndex: 4,
    exerciseName: 'Overhead Dumbbell Shoulder Press',
    setNumber: i + 1,
    totalSets: 3,
    name: `Overhead Dumbbell Shoulder Press (סט ${i + 1}/3)`,
    reps: 10,
    restAfter: i === 2 ? 45 : 60,
  })),
  // 5. Face Pulls / Band Pull-Aparts (3x15, מנוחה 45 שנ')
  ...Array.from({ length: 3 }, (_, i) => ({
    exerciseIndex: 5,
    exerciseName: 'Face Pulls / Band Pull-Aparts',
    setNumber: i + 1,
    totalSets: 3,
    name: `Face Pulls / Band Pull-Aparts (סט ${i + 1}/3)`,
    reps: 15,
    restAfter: 45,
  })),
  // 6. Dumbbell Bicep Curls (3x12, מנוחה 45 שנ')
  ...Array.from({ length: 3 }, (_, i) => ({
    exerciseIndex: 6,
    exerciseName: 'Dumbbell Bicep Curls',
    setNumber: i + 1,
    totalSets: 3,
    name: `Dumbbell Bicep Curls (סט ${i + 1}/3)`,
    reps: 12,
    restAfter: 45,
  })),
  // 7. Tricep Rope Pushdown / Bench Dips (3x12, מנוחה 45 שנ')
  ...Array.from({ length: 3 }, (_, i) => ({
    exerciseIndex: 7,
    exerciseName: 'Tricep Rope Pushdown / Bench Dips',
    setNumber: i + 1,
    totalSets: 3,
    name: `Tricep Rope Pushdown / Bench Dips (סט ${i + 1}/3)`,
    reps: 12,
    restAfter: 45,
  })),
  // 8. Ab Wheel Rollout / Plank Walkout (ליבה, 3x12, מנוחה 45 שנ')
  ...Array.from({ length: 3 }, (_, i) => ({
    exerciseIndex: 8,
    exerciseName: 'Ab Wheel Rollout / Plank Walkout',
    setNumber: i + 1,
    totalSets: 3,
    name: `Ab Wheel Rollout / Plank Walkout (סט ${i + 1}/3)`,
    reps: 12,
    restAfter: 45,
    isCore: true,
  })),
];

const FULL_BODY_WORKOUT_SETS: WorkoutSetSpec[] = [
  // 1. Goblet Squat / Barbell Squat (4x10, מנוחה 75 שנ')
  ...Array.from({ length: 4 }, (_, i) => ({
    exerciseIndex: 1,
    exerciseName: 'Goblet Squat / Barbell Squat',
    setNumber: i + 1,
    totalSets: 4,
    name: `Goblet Squat / Barbell Squat (סט ${i + 1}/4)`,
    reps: 10,
    restAfter: 75,
  })),
  // 2. Incline Dumbbell Chest Press (4x10, מנוחה 75 שנ')
  ...Array.from({ length: 4 }, (_, i) => ({
    exerciseIndex: 2,
    exerciseName: 'Incline Dumbbell Chest Press',
    setNumber: i + 1,
    totalSets: 4,
    name: `Incline Dumbbell Chest Press (סט ${i + 1}/4)`,
    reps: 10,
    restAfter: 75,
  })),
  // 3. Kettlebell / Barbell RDL (3x10, מנוחה 75 שנ')
  ...Array.from({ length: 3 }, (_, i) => ({
    exerciseIndex: 3,
    exerciseName: 'Kettlebell / Barbell RDL',
    setNumber: i + 1,
    totalSets: 3,
    name: `Kettlebell / Barbell RDL (סט ${i + 1}/3)`,
    reps: 10,
    restAfter: 75,
  })),
  // 4. Bent-Over Dumbbell Row (3x12, מנוחה 60 שנ')
  ...Array.from({ length: 3 }, (_, i) => ({
    exerciseIndex: 4,
    exerciseName: 'Bent-Over Dumbbell Row',
    setNumber: i + 1,
    totalSets: 3,
    name: `Bent-Over Dumbbell Row (סט ${i + 1}/3)`,
    reps: 12,
    restAfter: 60,
  })),
  // 5. Reverse Lunge to Overhead Press (3x10 לכל צד, מנוחה 60 שנ')
  ...Array.from({ length: 3 }, (_, i) => [
    {
      exerciseIndex: 5,
      exerciseName: 'Reverse Lunge to Overhead Press',
      side: 'רגל ימין' as const,
      setNumber: i + 1,
      totalSets: 3,
      name: `Reverse Lunge to Overhead Press — רגל ימין (סט ${i + 1}/3)`,
      reps: 10,
      restAfter: 5,
    },
    {
      exerciseIndex: 5,
      exerciseName: 'Reverse Lunge to Overhead Press',
      side: 'רגל שמאל' as const,
      setNumber: i + 1,
      totalSets: 3,
      name: `Reverse Lunge to Overhead Press — רגל שמאל (סט ${i + 1}/3)`,
      reps: 10,
      restAfter: i === 2 ? 45 : 60,
    },
  ]).flat(),
  // 6. Dumbbell Lateral Raises (3x15, מנוחה 45 שנ')
  ...Array.from({ length: 3 }, (_, i) => ({
    exerciseIndex: 6,
    exerciseName: 'Dumbbell Lateral Raises',
    setNumber: i + 1,
    totalSets: 3,
    name: `Dumbbell Lateral Raises (סט ${i + 1}/3)`,
    reps: 15,
    restAfter: 45,
  })),
  // 7. Kettlebell Swings (3x15, מנוחה 45 שנ')
  ...Array.from({ length: 3 }, (_, i) => ({
    exerciseIndex: 7,
    exerciseName: 'Kettlebell Swings',
    setNumber: i + 1,
    totalSets: 3,
    name: `Kettlebell Swings (סט ${i + 1}/3)`,
    reps: 15,
    restAfter: 45,
  })),
  // 8. Plank Shoulder Taps / Dead Bug (ליבה, 3x16, מנוחה 30 שנ')
  ...Array.from({ length: 3 }, (_, i) => ({
    exerciseIndex: 8,
    exerciseName: 'Plank Shoulder Taps / Dead Bug',
    setNumber: i + 1,
    totalSets: 3,
    name: `Plank Shoulder Taps / Dead Bug (סט ${i + 1}/3)`,
    reps: 16,
    restAfter: 30,
    isCore: true,
  })),
];

const CROSSFIT_WORKOUT_SETS: WorkoutSetSpec[] = [
  // 1. Thrusters (Barbell / Dumbbell) (4x10, מנוחה 60 שנ')
  ...Array.from({ length: 4 }, (_, i) => ({
    exerciseIndex: 1,
    exerciseName: 'Thrusters (Barbell / Dumbbell)',
    setNumber: i + 1,
    totalSets: 4,
    name: `Thrusters (Barbell / Dumbbell) (סט ${i + 1}/4)`,
    reps: 10,
    restAfter: 60,
  })),
  // 2. Kettlebell Swings (4x15, מנוחה 45 שנ')
  ...Array.from({ length: 4 }, (_, i) => ({
    exerciseIndex: 2,
    exerciseName: 'Kettlebell Swings',
    setNumber: i + 1,
    totalSets: 4,
    name: `Kettlebell Swings (סט ${i + 1}/4)`,
    reps: 15,
    restAfter: 45,
  })),
  // 3. Box Jumps / Step-Ups (4x12, מנוחה 45 שנ')
  ...Array.from({ length: 4 }, (_, i) => ({
    exerciseIndex: 3,
    exerciseName: 'Box Jumps / Step-Ups',
    setNumber: i + 1,
    totalSets: 4,
    name: `Box Jumps / Step-Ups (סט ${i + 1}/4)`,
    reps: 12,
    restAfter: 45,
  })),
  // 4. Burpees (Chest-to-Floor) (4x10, מנוחה 45 שנ')
  ...Array.from({ length: 4 }, (_, i) => ({
    exerciseIndex: 4,
    exerciseName: 'Burpees (Chest-to-Floor)',
    setNumber: i + 1,
    totalSets: 4,
    name: `Burpees (Chest-to-Floor) (סט ${i + 1}/4)`,
    reps: 10,
    restAfter: 45,
  })),
  // 5. Pull-Ups / Ring Rows (3x12, מנוחה 45 שנ')
  ...Array.from({ length: 3 }, (_, i) => ({
    exerciseIndex: 5,
    exerciseName: 'Pull-Ups / Ring Rows',
    setNumber: i + 1,
    totalSets: 3,
    name: `Pull-Ups / Ring Rows (סט ${i + 1}/3)`,
    reps: 12,
    restAfter: 45,
  })),
  // 6. Single-Arm Dumbbell Snatch (3x10 לכל יד, מנוחה 60 שנ')
  ...Array.from({ length: 3 }, (_, i) => [
    {
      exerciseIndex: 6,
      exerciseName: 'Single-Arm Dumbbell Snatch',
      side: 'יד ימין' as const,
      setNumber: i + 1,
      totalSets: 3,
      name: `Single-Arm Dumbbell Snatch — יד ימין (סט ${i + 1}/3)`,
      reps: 10,
      restAfter: 5,
    },
    {
      exerciseIndex: 6,
      exerciseName: 'Single-Arm Dumbbell Snatch',
      side: 'יד שמאל' as const,
      setNumber: i + 1,
      totalSets: 3,
      name: `Single-Arm Dumbbell Snatch — יד שמאל (סט ${i + 1}/3)`,
      reps: 10,
      restAfter: i === 2 ? 30 : 60,
    },
  ]).flat(),
  // 7. Walking Dumbbell Lunges (3x16, מנוחה 45 שנ')
  ...Array.from({ length: 3 }, (_, i) => ({
    exerciseIndex: 7,
    exerciseName: 'Walking Dumbbell Lunges',
    setNumber: i + 1,
    totalSets: 3,
    name: `Walking Dumbbell Lunges (סט ${i + 1}/3)`,
    reps: 16,
    restAfter: 45,
  })),
  // 8. Toes-to-Bar / V-Ups (ליבה, 3x15, מנוחה 30 שנ')
  ...Array.from({ length: 3 }, (_, i) => ({
    exerciseIndex: 8,
    exerciseName: 'Toes-to-Bar / V-Ups',
    setNumber: i + 1,
    totalSets: 3,
    name: `Toes-to-Bar / V-Ups (סט ${i + 1}/3)`,
    reps: 15,
    restAfter: 30,
    isCore: true,
  })),
];

const FULL_BODY_KETTLEBELL_SETS: WorkoutSetSpec[] = [
  // 1. Kettlebell Goblet Squat (4x10, קטלבל כבד, מנוחה 75 שנ')
  ...Array.from({ length: 4 }, (_, i) => ({
    exerciseIndex: 1,
    exerciseName: 'Kettlebell Goblet Squat',
    setNumber: i + 1,
    totalSets: 4,
    name: `Kettlebell Goblet Squat (סט ${i + 1}/4)`,
    reps: 10,
    restAfter: 75,
  })),
  // 2. Kettlebell Swings (Two-Hand) (4x15, קטלבל כבד, מנוחה 60 שנ')
  ...Array.from({ length: 4 }, (_, i) => ({
    exerciseIndex: 2,
    exerciseName: 'Kettlebell Swings (Two-Hand)',
    setNumber: i + 1,
    totalSets: 4,
    name: `Kettlebell Swings (Two-Hand) (סט ${i + 1}/4)`,
    reps: 15,
    restAfter: 60,
  })),
  // 3. Single-Arm Kettlebell Clean & Press (3x8 לכל יד, קטלבל בינוני, מנוחה 60 שנ')
  ...Array.from({ length: 3 }, (_, i) => [
    {
      exerciseIndex: 3,
      exerciseName: 'Single-Arm Kettlebell Clean & Press',
      side: 'יד ימין' as const,
      setNumber: i + 1,
      totalSets: 3,
      name: `Single-Arm Kettlebell Clean & Press — יד ימין (סט ${i + 1}/3)`,
      reps: 8,
      restAfter: 5,
    },
    {
      exerciseIndex: 3,
      exerciseName: 'Single-Arm Kettlebell Clean & Press',
      side: 'יד שמאל' as const,
      setNumber: i + 1,
      totalSets: 3,
      name: `Single-Arm Kettlebell Clean & Press — יד שמאל (סט ${i + 1}/3)`,
      reps: 8,
      restAfter: 60,
    },
  ]).flat(),
  // 4. Single-Arm Kettlebell Row (3x12 לכל יד, קטלבל בינוני-כבד, מנוחה 60 שנ')
  ...Array.from({ length: 3 }, (_, i) => [
    {
      exerciseIndex: 4,
      exerciseName: 'Single-Arm Kettlebell Row',
      side: 'יד ימין' as const,
      setNumber: i + 1,
      totalSets: 3,
      name: `Single-Arm Kettlebell Row — יד ימין (סט ${i + 1}/3)`,
      reps: 12,
      restAfter: 5,
    },
    {
      exerciseIndex: 4,
      exerciseName: 'Single-Arm Kettlebell Row',
      side: 'יד שמאל' as const,
      setNumber: i + 1,
      totalSets: 3,
      name: `Single-Arm Kettlebell Row — יד שמאל (סט ${i + 1}/3)`,
      reps: 12,
      restAfter: 60,
    },
  ]).flat(),
  // 5. Kettlebell Romanian Deadlift (3x12, קטלבל כבד, מנוחה 60 שנ')
  ...Array.from({ length: 3 }, (_, i) => ({
    exerciseIndex: 5,
    exerciseName: 'Kettlebell Romanian Deadlift',
    setNumber: i + 1,
    totalSets: 3,
    name: `Kettlebell Romanian Deadlift (סט ${i + 1}/3)`,
    reps: 12,
    restAfter: 60,
  })),
  // 6. Kettlebell Goblet Reverse Lunges (3x14 לסירוגין, קטלבל בינוני, מנוחה 60 שנ')
  ...Array.from({ length: 3 }, (_, i) => ({
    exerciseIndex: 6,
    exerciseName: 'Kettlebell Goblet Reverse Lunges',
    setNumber: i + 1,
    totalSets: 3,
    name: `Kettlebell Goblet Reverse Lunges (סט ${i + 1}/3)`,
    reps: 14,
    restAfter: i === 2 ? 45 : 60,
  })),
  // 7. Kettlebell Floor Press (3x12, קטלבל בינוני ללא ספסל, מנוחה 45 שנ')
  ...Array.from({ length: 3 }, (_, i) => ({
    exerciseIndex: 7,
    exerciseName: 'Kettlebell Floor Press',
    setNumber: i + 1,
    totalSets: 3,
    name: `Kettlebell Floor Press (סט ${i + 1}/3)`,
    reps: 12,
    restAfter: 45,
  })),
  // 8. Kettlebell Halo & Russian Twist (ליבה, 3x16, קטלבל קל-בינוני, מנוחה 30 שנ')
  ...Array.from({ length: 3 }, (_, i) => ({
    exerciseIndex: 8,
    exerciseName: 'Kettlebell Halo & Russian Twist',
    setNumber: i + 1,
    totalSets: 3,
    name: `Kettlebell Halo & Russian Twist (סט ${i + 1}/3)`,
    reps: 16,
    restAfter: 30,
    isCore: true,
  })),
];

export const WORKOUT_PROGRAMS: WorkoutProgram[] = [
  {
    id: 'lower-workout-1',
    categoryId: 'lower',
    title: 'אימון 1 — פלג גוף תחתון',
    subtitle: '8 תרגילים · 32 סטים · מנוחות 30–90 שנ׳',
    exerciseCount: 8,
    sets: INITIAL_WORKOUT_SETS,
  },
  {
    id: 'upper-workout-1',
    categoryId: 'upper',
    title: 'אימון 1 — פלג גוף עליון',
    subtitle: '8 תרגילים · 29 סטים · מנוחות 45–90 שנ׳',
    exerciseCount: 8,
    sets: UPPER_BODY_WORKOUT_SETS,
  },
  {
    id: 'full-body-workout-1',
    categoryId: 'full_body',
    title: 'אימון 1 — Full Body',
    subtitle: '8 תרגילים · 29 סטים · מנוחות 30–75 שנ׳',
    exerciseCount: 8,
    sets: FULL_BODY_WORKOUT_SETS,
  },
  {
    id: 'full-body-kettlebell-1',
    categoryId: 'full_body',
    title: 'אימון 2 — Full Body קטלבל בלבד',
    subtitle: '8 תרגילים · 32 סטים · ציוד: קטלבל בלבד (משקלים שונים לפי הצורך)',
    exerciseCount: 8,
    sets: FULL_BODY_KETTLEBELL_SETS,
  },
  {
    id: 'crossfit-workout-1',
    categoryId: 'crossfit',
    title: 'אימון 1 — קרוספיט WOD',
    subtitle: '8 תרגילים · 31 סטים · מנוחות 30–60 שנ׳',
    exerciseCount: 8,
    sets: CROSSFIT_WORKOUT_SETS,
  },
];

export function getWorkoutsByCategory(categoryId: WorkoutCategoryId): WorkoutProgram[] {
  return WORKOUT_PROGRAMS.filter((w) => w.categoryId === categoryId);
}

export function buildWorkoutSteps(sets: WorkoutSetSpec[]): WorkoutStep[] {
  const steps: WorkoutStep[] = [];
  let workSetOrdinal = 0;

  sets.forEach((s, idx) => {
    const next = sets[idx + 1]?.name || 'סיום האימון';
    workSetOrdinal += 1;

    steps.push({
      id: steps.length,
      kind: 'work',
      label: s.name,
      exerciseName: s.exerciseName,
      exerciseIndex: s.exerciseIndex,
      setNumber: s.setNumber,
      totalSets: s.totalSets,
      side: s.side,
      next,
      reps: s.reps,
      workSetOrdinal,
      isCore: s.isCore,
    });

    if (s.restAfter > 0 && idx < sets.length - 1) {
      const isLegSwitch = s.restAfter <= 5;
      const restLabel = isLegSwitch
        ? 'החלפת צד (5 שניות)'
        : `מנוחה (${s.restAfter} שניות)`;
      steps.push({
        id: steps.length,
        kind: 'rest',
        label: restLabel,
        exerciseName: s.exerciseName,
        exerciseIndex: s.exerciseIndex,
        next,
        duration: s.restAfter,
        isLegSwitch,
      });
    }
  });

  return steps;
}

export function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function estimateRemainingSeconds(
  steps: WorkoutStep[],
  currentIdx: number,
  currentRemaining: number,
  tempoSec: number,
  isRunning: boolean
): number {
  if (currentIdx >= steps.length) return 0;

  let total = isRunning ? Math.max(0, currentRemaining) : 0;
  const startIndex = isRunning ? currentIdx + 1 : currentIdx;

  for (let i = startIndex; i < steps.length; i++) {
    const st = steps[i];
    if (st.kind === 'work') {
      total += (st.reps ?? 0) * tempoSec;
    } else {
      total += st.duration ?? 0;
    }
  }
  return total;
}

export function formatDurationHebrew(seconds: number): string {
  const totalMins = Math.max(1, Math.round(seconds / 60));
  return `${totalMins} דק׳`;
}

export interface ExerciseStepGroup {
  exerciseIndex: number;
  exerciseName: string;
  setsCount: number;
  reps: number;
  restAfter: number;
  unilateral: boolean;
  isCore?: boolean;
  firstWorkStepId: number;
  lastStepId: number;
  workStepIds: number[];
}

export function groupStepsByExercise(steps: WorkoutStep[]): ExerciseStepGroup[] {
  const byExercise = new Map<number, WorkoutStep[]>();
  for (const step of steps) {
    const arr = byExercise.get(step.exerciseIndex) ?? [];
    arr.push(step);
    byExercise.set(step.exerciseIndex, arr);
  }

  const groups: ExerciseStepGroup[] = [];
  const sortedKeys = Array.from(byExercise.keys()).sort((a, b) => a - b);

  for (const exIdx of sortedKeys) {
    const exSteps = byExercise.get(exIdx) ?? [];
    const workSteps = exSteps.filter((s) => s.kind === 'work');
    if (workSteps.length === 0) continue;

    const firstWork = workSteps[0];
    const restSteps = exSteps.filter((s) => s.kind === 'rest' && !s.isLegSwitch);
    const restAfter = restSteps[0]?.duration ?? 0;
    const unilateral = workSteps.some((s) => Boolean(s.side));
    const isCore = workSteps.some((s) => Boolean(s.isCore));

    groups.push({
      exerciseIndex: groups.length + 1,
      exerciseName: firstWork.exerciseName,
      setsCount: firstWork.totalSets ?? workSteps.length,
      reps: firstWork.reps ?? 0,
      restAfter,
      unilateral,
      isCore,
      firstWorkStepId: firstWork.id,
      lastStepId: exSteps[exSteps.length - 1].id,
      workStepIds: workSteps.map((s) => s.id),
    });
  }

  return groups;
}

