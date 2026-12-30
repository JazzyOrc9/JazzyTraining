const EQUIPMENT_ONLY_TERMS = new Set([
  'barbell',
  'dumbbell',
  'dumbbells',
  'kettlebell',
  'kettlebells',
  'cable',
  'band',
  'resistance band',
  'stability ball',
  'swiss ball',
  'medicine ball',
  'bodyweight',
  'machine',
  'smith machine',
  'trx',
  'rings',
]);

/**
 * Extracts a clean, searchable primary movement name from compound exercise titles
 * such as "Barbell / Dumbbell Bench Press" or "Barbell Back Squat / Goblet Squat".
 */
export function normalizeExerciseForVideoQuery(rawName: string): string {
  const cleaned = rawName.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';

  // Remove parenthetical equipment alternatives like "(Barbell / Dumbbell)" while keeping cues like "(Chest-to-Floor)"
  const withoutSlashParens = cleaned
    .replace(/\([^)]*\/[^)]*\)/g, ' ')
    .replace(/[()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (withoutSlashParens.includes('/')) {
    const parts = withoutSlashParens
      .split('/')
      .map((p) => p.trim())
      .filter(Boolean);

    if (parts.length >= 2) {
      const firstLower = parts[0].toLowerCase();
      const firstWords = parts[0].split(/\s+/).length;
      const secondWords = parts[1].split(/\s+/).length;
      if (EQUIPMENT_ONLY_TERMS.has(firstLower) || (firstWords === 1 && secondWords >= 2)) {
        return parts[1];
      }
      return parts[0];
    }
  }

  return withoutSlashParens;
}

/**
 * Builds a reliable YouTube tutorial search URL for any built-in or AI-remixed exercise.
 */
export function buildExerciseYoutubeUrl(exerciseName: string): string {
  const movement = normalizeExerciseForVideoQuery(exerciseName);
  const query = movement
    ? `${movement} exercise how to proper form`
    : 'strength training exercise proper form tutorial';

  const url = new URL('https://www.youtube.com/results');
  url.searchParams.set('search_query', query);
  return url.toString();
}
