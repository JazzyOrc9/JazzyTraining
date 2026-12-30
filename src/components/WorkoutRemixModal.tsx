import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { Check, Loader2, LogIn, RefreshCw, Shuffle, X, Youtube } from 'lucide-react';
import { WORKOUT_CATEGORIES, type WorkoutProgram } from '../data/workoutPlan';
import { buildExerciseYoutubeUrl } from '../utils/exerciseVideo';
import {
  REMIX_STYLES,
  buildRemixedWorkoutProgram,
  collectCategoryExerciseHistory,
  summarizeWorkoutToBlocks,
  type RemixApiResponse,
  type RemixStyleId,
} from '../utils/workoutRemix';

interface WorkoutRemixModalProps {
  sourceWorkout: WorkoutProgram | null;
  categoryWorkouts: WorkoutProgram[];
  cloudUser: User | null;
  onSignInCloud: () => Promise<void>;
  onClose: () => void;
  onSaveAndUse: (remixedWorkout: WorkoutProgram) => void;
}

export function WorkoutRemixModal({
  sourceWorkout,
  categoryWorkouts,
  cloudUser,
  onSignInCloud,
  onClose,
  onSaveAndUse,
}: WorkoutRemixModalProps) {
  const [styleId, setStyleId] = useState<RemixStyleId>('same_spirit');
  const [customNote, setCustomNote] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<RemixApiResponse | null>(null);
  const [editingOptions, setEditingOptions] = useState(false);

  useEffect(() => {
    setStyleId('same_spirit');
    setCustomNote('');
    setIsLoading(false);
    setError(null);
    setPreview(null);
    setEditingOptions(false);
  }, [sourceWorkout?.id]);

  useEffect(() => {
    if (!sourceWorkout) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sourceWorkout, onClose]);

  const category = useMemo(() => {
    if (!sourceWorkout) return null;
    return WORKOUT_CATEGORIES.find((c) => c.id === sourceWorkout.categoryId) ?? null;
  }, [sourceWorkout]);

  const nextWorkoutNumber = useMemo(
    () => Math.max(2, categoryWorkouts.length + 1),
    [categoryWorkouts.length]
  );

  if (!sourceWorkout) return null;

  const selectedStyle = REMIX_STYLES.find((s) => s.id === styleId) ?? REMIX_STYLES[0];

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setError(null);
    try {
      await onSignInCloud();
    } catch {
      setError('ההתחברות בוטלה או נחסמה. ודא שחלונות קופצים מאושרים ונסה שוב.');
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleGenerate = async () => {
    if (!cloudUser) {
      setError('יש להתחבר עם חשבון Google כדי ליצור רמיקס.');
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const idToken = await cloudUser.getIdToken();
      const blocks = summarizeWorkoutToBlocks(sourceWorkout);
      const excludeExercises = collectCategoryExerciseHistory(categoryWorkouts, 24);
      const res = await fetch('/api/workouts/remix', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          workoutTitle: sourceWorkout.title,
          categoryId: sourceWorkout.categoryId,
          categoryName: category?.name ?? 'אימון כוח',
          nextWorkoutNumber,
          styleId,
          customNote: customNote.trim(),
          excludeExercises,
          exercises: blocks,
        }),
      });

      const data = (await res.json()) as {
        ok?: boolean;
        remix?: RemixApiResponse;
        error?: string;
      };

      if (!res.ok || !data.remix) {
        setError(data.error || 'לא הצלחנו ליצור רמיקס כרגע. נסה שוב.');
        return;
      }

      setPreview(data.remix);
      setEditingOptions(false);
    } catch {
      setError('שגיאת תקשורת מול השרת. בדוק חיבור ונסה שוב.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSave = () => {
    if (!preview) return;
    const remixedProgram = buildRemixedWorkoutProgram({
      sourceWorkout,
      remix: preview,
      focusStyle: selectedStyle.label,
      existingTitlesInCategory: categoryWorkouts.map((w) => w.title),
      nextWorkoutNumber,
    });
    onSaveAndUse(remixedProgram);
  };

  const showControls = !preview || editingOptions;

  return (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="remix-modal-title"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl max-h-[90dvh] bg-[#0e0f12] border border-white/[0.12] rounded-[28px] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-6 py-5 border-b border-white/[0.08] flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
              <span className="text-[#c8ff2e] font-bold">{category?.name ?? 'אימון'}</span>
              <span aria-hidden="true" className="text-zinc-700">
                ·
              </span>
              <span className="truncate max-w-[260px]">מקור: {sourceWorkout.title}</span>
              <span aria-hidden="true" className="text-zinc-700">
                ·
              </span>
              <span className="text-zinc-200 font-semibold">
                יתווסף כאימון #{nextWorkoutNumber}
              </span>
            </div>
            <h2
              id="remix-modal-title"
              className="mt-1 text-xl sm:text-2xl font-black text-white tracking-tight"
            >
              רמיקס לאימון
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="סגור חלון רמיקס"
            className="min-h-[40px] min-w-[40px] rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-zinc-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="px-6 py-5 overflow-y-auto workout-scroll space-y-5 flex-1">
          {/* Compact summary bar when preview is ready */}
          {preview && !editingOptions && (
            <div className="flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-black/70 border border-white/[0.08]">
              <div className="text-xs text-zinc-300 truncate">
                <span className="text-zinc-500">כיוון: </span>
                <span className="font-bold text-white">{selectedStyle.label}</span>
                {customNote.trim() && (
                  <>
                    <span aria-hidden="true" className="text-zinc-600 mx-1.5">
                      ·
                    </span>
                    <span className="text-zinc-400">{customNote.trim()}</span>
                  </>
                )}
              </div>
              <button
                type="button"
                onClick={() => setEditingOptions(true)}
                className="text-xs font-bold text-[#c8ff2e] hover:underline whitespace-nowrap cursor-pointer"
              >
                שנה כיוון
              </button>
            </div>
          )}

          {/* Remix Direction & Custom Note */}
          {showControls && (
            <div className="space-y-4">
              <div className="space-y-2.5">
                <span className="text-xs font-bold text-zinc-400 block">כיוון הרמיקס</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {REMIX_STYLES.map((style) => {
                    const isSelected = style.id === styleId;
                    return (
                      <button
                        key={style.id}
                        type="button"
                        disabled={isLoading}
                        onClick={() => setStyleId(style.id)}
                        aria-pressed={isSelected}
                        className={`p-3.5 rounded-2xl text-right transition-colors cursor-pointer disabled:opacity-50 ${
                          isSelected
                            ? 'bg-[#c8ff2e]/12 border border-[#c8ff2e]/60 text-white'
                            : 'bg-black/60 border border-white/[0.08] text-zinc-300 hover:border-white/20'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-extrabold">{style.label}</span>
                          {isSelected && (
                            <Check className="w-4 h-4 text-[#c8ff2e] shrink-0" aria-hidden="true" />
                          )}
                        </div>
                        <p className="mt-1 text-xs text-zinc-400 leading-relaxed">
                          {style.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="remix-custom-note" className="text-xs font-bold text-zinc-400 block">
                  העדפה נוספת (אופציונלי)
                </label>
                <input
                  id="remix-custom-note"
                  type="text"
                  maxLength={200}
                  disabled={isLoading}
                  value={customNote}
                  onChange={(e) => setCustomNote(e.target.value)}
                  placeholder="למשל: בלי קפיצות, דגש על קטלבל, ללא מוט חופשי..."
                  className="w-full min-h-[44px] px-4 py-2 rounded-2xl bg-black border border-white/[0.1] text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-[#c8ff2e] disabled:opacity-50"
                />
              </div>
            </div>
          )}

          {/* Loading State */}
          {isLoading && (
            <div className="p-5 rounded-2xl bg-black/70 border border-white/[0.08] flex items-center justify-center gap-3 text-sm font-bold text-[#c8ff2e]">
              <Loader2 className="w-5 h-5 animate-spin shrink-0" aria-hidden="true" />
              <span>
                בונה אימון #{nextWorkoutNumber} ברוח {category?.name ?? 'האימון'}...
              </span>
            </div>
          )}

          {/* Error Banner */}
          {error && (
            <div className="p-4 rounded-2xl bg-[#ff375f]/12 border border-[#ff375f]/35 text-sm text-[#ff8aa1] font-semibold">
              {error}
            </div>
          )}

          {/* Live Remix Preview */}
          {preview && !isLoading && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-black/70 border border-[#c8ff2e]/25 space-y-1.5">
                <div className="text-[11px] font-bold text-[#c8ff2e]">
                  תצוגה מקדימה · יתווסף לקטגוריית {category?.name ?? 'האימון'}
                </div>
                <h3 className="text-lg font-black text-white leading-tight">{preview.title}</h3>
                <p className="text-xs text-zinc-300 leading-relaxed">{preview.remixRationale}</p>
              </div>

              <div className="divide-y divide-white/[0.06] rounded-2xl bg-black/50 border border-white/[0.07] px-4">
                {preview.exercises.map((ex) => (
                  <div
                    key={ex.exerciseIndex}
                    className="py-3 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono tabular-nums text-xs font-extrabold text-[#c8ff2e]">
                          {String(ex.exerciseIndex).padStart(2, '0')}
                        </span>
                        <span className="text-sm font-bold text-white truncate">
                          {ex.exerciseName}
                        </span>
                        {ex.isCore && (
                          <span className="text-[11px] font-bold text-[#c8ff2e] shrink-0">
                            ליבה
                          </span>
                        )}
                      </div>
                      <div className="mt-1 text-xs text-zinc-400 flex flex-wrap items-center gap-1.5">
                        {ex.originalExerciseName && (
                          <>
                            <span className="text-zinc-500">במקום</span>
                            <span className="text-zinc-300">{ex.originalExerciseName}</span>
                          </>
                        )}
                        {ex.swapReason && (
                          <>
                            <span aria-hidden="true" className="text-zinc-700">
                              ·
                            </span>
                            <span>{ex.swapReason}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-zinc-300 whitespace-nowrap">
                        <span dir="ltr">
                          {ex.sets}×{ex.reps}
                        </span>
                        {ex.unilateral && <span className="font-sans text-zinc-400">לצד</span>}
                        <span aria-hidden="true" className="text-zinc-700">
                          ·
                        </span>
                        <span className="text-zinc-400">{ex.restAfter} שנ׳</span>
                      </div>
                      <a
                        href={buildExerciseYoutubeUrl(ex.exerciseName)}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`הסבר וסרטון ביוטיוב עבור ${ex.exerciseName}`}
                        title="הסבר וסרטון ביוטיוב"
                        className="min-w-[32px] min-h-[32px] rounded-full bg-white/[0.05] hover:bg-[#ff375f]/20 text-zinc-400 hover:text-[#ff4f6f] flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e]"
                      >
                        <Youtube className="w-3.5 h-3.5" aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-white/[0.08] bg-black/40 flex flex-wrap items-center justify-between gap-3 shrink-0">
          {!preview ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[46px] px-5 py-2.5 rounded-full bg-white/[0.07] hover:bg-white/[0.13] text-zinc-200 text-sm font-bold cursor-pointer"
              >
                ביטול
              </button>
              {!cloudUser ? (
                <button
                  type="button"
                  disabled={isSigningIn}
                  onClick={() => void handleSignIn()}
                  className="min-h-[46px] px-6 py-2.5 rounded-full bg-[#c8ff2e] hover:bg-[#d7ff62] disabled:opacity-50 text-black text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
                >
                  {isSigningIn ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                      <span>מתחבר...</span>
                    </>
                  ) : (
                    <>
                      <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>התחבר עם Google ליצירת רמיקס</span>
                    </>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isLoading}
                  onClick={handleGenerate}
                  className="min-h-[46px] px-6 py-2.5 rounded-full bg-[#c8ff2e] hover:bg-[#d7ff62] disabled:opacity-50 text-black text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                      <span>יוצר רמיקס...</span>
                    </>
                  ) : (
                    <>
                      <Shuffle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>צור רמיקס</span>
                    </>
                  )}
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={isLoading}
                onClick={handleGenerate}
                className="min-h-[46px] px-5 py-2.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-50 text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>צור וריאציה אחרת</span>
              </button>
              <button
                type="button"
                disabled={isLoading}
                onClick={handleSave}
                className="min-h-[46px] px-6 py-2.5 rounded-full bg-[#c8ff2e] hover:bg-[#d7ff62] disabled:opacity-50 text-black text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
              >
                <Check className="w-4 h-4 stroke-[2.5] shrink-0" aria-hidden="true" />
                <span>הוסף לקטגוריה והתחל אימון</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
