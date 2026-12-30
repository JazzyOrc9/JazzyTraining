import { useEffect, useState } from 'react';
import { Check, Minus, Plus, RotateCcw, Scale, TrendingUp } from 'lucide-react';
import {
  computeProgressiveOverload,
  formatWeightKg,
  getExerciseWeightProfile,
  roundWeightKg,
  type ExerciseWeightRecord,
} from '../utils/exerciseWeights';

interface ExerciseWeightTrackerProps {
  exerciseName: string;
  defaultReps: number;
  effectiveReps: number;
  isRepOverridden: boolean;
  isRestNextPreview?: boolean;
  baselineRecord?: ExerciseWeightRecord;
  currentRecord?: ExerciseWeightRecord;
  onSaveWeight: (exerciseName: string, weightKg: number, reps: number) => void;
  onApplyOverloadSuggestion: (
    exerciseName: string,
    suggestedWeightKg: number,
    suggestedReps: number
  ) => void;
  onClearRepOverride: (exerciseName: string) => void;
}

export function ExerciseWeightTracker({
  exerciseName,
  defaultReps,
  effectiveReps,
  isRepOverridden,
  isRestNextPreview = false,
  baselineRecord,
  currentRecord,
  onSaveWeight,
  onApplyOverloadSuggestion,
  onClearRepOverride,
}: ExerciseWeightTrackerProps) {
  const suggestion = baselineRecord
    ? computeProgressiveOverload(baselineRecord, defaultReps)
    : null;

  const nextWorkoutPreview =
    !baselineRecord && currentRecord
      ? computeProgressiveOverload(currentRecord, defaultReps)
      : null;

  const profile = suggestion
    ? suggestion.profile
    : getExerciseWeightProfile(exerciseName, currentRecord?.lastWeightKg);

  // Sync draft weight whenever the active exercise or saved record changes
  const initialInputValue =
    currentRecord !== undefined
      ? formatWeightKg(currentRecord.lastWeightKg)
      : baselineRecord !== undefined
        ? formatWeightKg(baselineRecord.lastWeightKg)
        : '';

  const [weightInput, setWeightInput] = useState<string>(initialInputValue);
  const [justSaved, setJustSaved] = useState(false);

  useEffect(() => {
    const nextVal =
      currentRecord !== undefined
        ? formatWeightKg(currentRecord.lastWeightKg)
        : baselineRecord !== undefined
          ? formatWeightKg(baselineRecord.lastWeightKg)
          : '';
    setWeightInput(nextVal);
    setJustSaved(false);
  }, [exerciseName, currentRecord?.lastWeightKg, baselineRecord?.lastWeightKg]);

  const parsedWeight = (() => {
    const trimmed = weightInput.trim().replace(',', '.');
    if (trimmed === '') return null;
    const n = Number(trimmed);
    if (!Number.isFinite(n) || n < 0) return null;
    return roundWeightKg(n);
  })();

  const handleStep = (direction: -1 | 1) => {
    const base =
      parsedWeight !== null
        ? parsedWeight
        : currentRecord?.lastWeightKg ??
          baselineRecord?.lastWeightKg ??
          profile.defaultEstimateHintKg;
    const next = roundWeightKg(Math.max(0, base + direction * profile.stepKg));
    setWeightInput(formatWeightKg(next));
    setJustSaved(false);
  };

  const handleSave = () => {
    if (parsedWeight === null) return;
    onSaveWeight(exerciseName, parsedWeight, effectiveReps);
    setJustSaved(true);
  };

  const handleAcceptSuggestion = () => {
    if (!suggestion) return;
    onApplyOverloadSuggestion(
      exerciseName,
      suggestion.suggestedWeightKg,
      suggestion.suggestedReps
    );
    setWeightInput(formatWeightKg(suggestion.suggestedWeightKg));
    setJustSaved(true);
  };

  const isSuggestionApplied =
    Boolean(suggestion) &&
    isRepOverridden &&
    currentRecord !== undefined &&
    Math.abs(currentRecord.lastWeightKg - (suggestion?.suggestedWeightKg ?? -1)) < 0.01 &&
    effectiveReps === suggestion?.suggestedReps;

  const isFirstTimeUnsaved = !baselineRecord && !currentRecord;
  const isFirstTimeSavedThisSession = !baselineRecord && Boolean(currentRecord);

  return (
    <div
      aria-label="מעקב משקל והצעה לשיפור"
      className="relative z-10 mt-4 rounded-2xl bg-black/55 border border-white/[0.08] p-3.5 sm:p-4 space-y-3"
    >
      {/* Top Status & Guidance Line */}
      {isFirstTimeUnsaved && (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#c8ff2e]">
              <Scale className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {isRestNextPreview
                  ? 'תרגיל הבא — פעם ראשונה · הערך משקל'
                  : 'פעם ראשונה בתרגיל · הערך משקל'}
              </span>
            </div>
            <span className="text-[11px] font-medium text-zinc-400">
              {profile.tierLabelHebrew}
            </span>
          </div>
          <p className="text-xs text-zinc-300 leading-relaxed">
            {profile.isBodyweightFriendly
              ? 'הערך משקל עבודה מתאים (או 0 למשקל גוף בלבד) — נזכור אותו ונציע שיפור לאימון הבא.'
              : 'הערך כמה משקל (ק״ג) תוכל להרים בנוחות בסט הזה — נזכור אותו ונציע שיפור לאימון הבא.'}
          </p>
        </div>
      )}

      {isFirstTimeSavedThisSession && currentRecord && nextWorkoutPreview && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#30d158]">
              <Check className="w-3.5 h-3.5 shrink-0 stroke-[2.5]" aria-hidden="true" />
              <span>
                נשמר לאימון הבא:{' '}
                <span className="font-mono tabular-nums">
                  {currentRecord.lastWeightKg === 0
                    ? 'משקל גוף'
                    : `${formatWeightKg(currentRecord.lastWeightKg)} ק״ג`}
                </span>{' '}
                × {currentRecord.lastReps} חז׳
              </span>
            </div>
            <span className="text-[11px] font-medium text-zinc-400">
              {profile.tierLabelHebrew}
            </span>
          </div>
          <p className="text-xs text-zinc-300 leading-relaxed">
            <span className="text-[#c8ff2e] font-bold">יעד לאימון הבא: </span>
            <span className="font-mono tabular-nums font-bold text-white">
              {formatWeightKg(nextWorkoutPreview.suggestedWeightKg)} ק״ג ×{' '}
              {nextWorkoutPreview.suggestedReps} חז׳
            </span>{' '}
            <span className="text-zinc-400">
              (+{formatWeightKg(nextWorkoutPreview.weightDeltaKg)} ק״ג, חזרה אחת פחות)
            </span>
          </p>
        </div>
      )}

      {suggestion && baselineRecord && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs text-zinc-300 font-semibold">
              <Scale className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
              <span>
                אימון קודם:{' '}
                <span className="font-mono tabular-nums font-bold text-white">
                  {suggestion.previousWeightKg === 0
                    ? 'משקל גוף'
                    : `${formatWeightKg(suggestion.previousWeightKg)} ק״ג`}
                </span>{' '}
                × {suggestion.previousReps} חז׳
              </span>
            </div>
            <span className="text-[11px] font-medium text-zinc-400">
              {suggestion.profile.tierLabelHebrew}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl bg-[#c8ff2e]/[0.08] border border-[#c8ff2e]/25 px-3 py-2.5">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#c8ff2e]">
                <TrendingUp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>הצעה לשיפור היום</span>
              </div>
              <div className="text-xs sm:text-sm font-bold text-white">
                <span className="font-mono tabular-nums">
                  {formatWeightKg(suggestion.suggestedWeightKg)} ק״ג
                </span>{' '}
                ×{' '}
                <span className="font-mono tabular-nums">{suggestion.suggestedReps} חז׳</span>
                <span className="mr-1.5 text-[11px] font-medium text-zinc-300">
                  (+{formatWeightKg(suggestion.weightDeltaKg)} ק״ג · חזרה פחות)
                </span>
              </div>
            </div>

            {isSuggestionApplied ? (
              <div className="flex items-center gap-2 shrink-0">
                <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[#30d158]">
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                  <span>מופעל</span>
                </span>
                <button
                  type="button"
                  onClick={() => onClearRepOverride(exerciseName)}
                  className="min-h-[32px] px-2.5 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-[11px] font-bold text-zinc-200 inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" aria-hidden="true" />
                  <span>החזר ל-{defaultReps} חז׳</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleAcceptSuggestion}
                className="min-h-[36px] px-3.5 py-1.5 rounded-full bg-[#c8ff2e] hover:bg-[#d7ff62] active:scale-[0.98] text-black text-xs font-extrabold transition-all cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e]"
              >
                אמץ שיפור ({formatWeightKg(suggestion.suggestedWeightKg)} ק״ג ·{' '}
                {suggestion.suggestedReps} חז׳)
              </button>
            )}
          </div>
        </div>
      )}

      {/* Tactile Weight Stepper & Save Form */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1.5 bg-[#0e0f12] border border-white/[0.12] rounded-full px-1.5 py-1">
          <button
            type="button"
            onClick={() => handleStep(-1)}
            aria-label={`הפחת ${formatWeightKg(profile.stepKg)} ק״ג`}
            className="min-w-[32px] min-h-[32px] rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-zinc-200 flex items-center justify-center transition-colors cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <div className="flex items-center gap-1 px-1">
            <input
              type="number"
              inputMode="decimal"
              min={0}
              max={500}
              step={profile.stepKg}
              value={weightInput}
              onChange={(e) => {
                setWeightInput(e.target.value);
                setJustSaved(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleSave();
                }
              }}
              placeholder={String(profile.defaultEstimateHintKg)}
              aria-label={`משקל עבודה בק״ג עבור ${exerciseName}`}
              dir="ltr"
              className="w-16 bg-transparent text-center font-mono tabular-nums text-sm font-extrabold text-white placeholder:text-zinc-600 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
            />
            <span className="text-xs font-semibold text-zinc-400">ק״ג</span>
          </div>

          <button
            type="button"
            onClick={() => handleStep(1)}
            aria-label={`הוסף ${formatWeightKg(profile.stepKg)} ק״ג`}
            className="min-w-[32px] min-h-[32px] rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-zinc-200 flex items-center justify-center transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          onClick={handleSave}
          disabled={parsedWeight === null}
          className={`min-h-[40px] px-4 py-1.5 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 transition-all whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e] ${
            parsedWeight === null
              ? 'bg-white/[0.05] text-zinc-600 cursor-not-allowed'
              : justSaved
                ? 'bg-[#30d158]/20 border border-[#30d158]/40 text-[#30d158] cursor-pointer'
                : 'bg-white text-black hover:bg-zinc-200 active:scale-[0.98] cursor-pointer'
          }`}
        >
          {justSaved ? (
            <>
              <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
              <span>נשמר ({formatWeightKg(parsedWeight ?? 0)} ק״ג)</span>
            </>
          ) : (
            <span>{baselineRecord || currentRecord ? 'עדכן משקל' : 'שמור משקל'}</span>
          )}
        </button>

        {isRepOverridden && !isSuggestionApplied && (
          <button
            type="button"
            onClick={() => onClearRepOverride(exerciseName)}
            className="min-h-[36px] px-3 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-[11px] font-semibold text-zinc-300 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" aria-hidden="true" />
            <span>חזרות: {effectiveReps} (החזר ל-{defaultReps})</span>
          </button>
        )}
      </div>
    </div>
  );
}
