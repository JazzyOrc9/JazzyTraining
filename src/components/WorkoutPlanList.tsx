import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Dumbbell, Shuffle, Youtube } from 'lucide-react';
import {
  estimateRemainingSeconds,
  formatDurationHebrew,
  groupStepsByExercise,
} from '../data/workoutPlan';
import type { WorkoutCoachState } from '../hooks/useWorkoutCoach';
import { buildExerciseYoutubeUrl } from '../utils/exerciseVideo';
import {
  computeProgressiveOverload,
  formatWeightKg,
  normalizeExerciseWeightKey,
  type ExerciseWeightRecord,
} from '../utils/exerciseWeights';

interface WorkoutPlanListProps {
  coach: WorkoutCoachState;
  exerciseWeights: Record<string, ExerciseWeightRecord>;
  sessionBaselineWeights: Record<string, ExerciseWeightRecord>;
  onOpenRemix?: () => void;
}

type PlanFilter = 'exercises' | 'sets';

export function WorkoutPlanList({
  coach,
  exerciseWeights,
  sessionBaselineWeights,
  onOpenRemix,
}: WorkoutPlanListProps) {
  const {
    workout,
    steps,
    currentStep,
    totalWorkSets,
    status,
    stepIndex,
    remaining,
    tempoSec,
    completedWorkSets,
    jumpTo,
  } = coach;
  const [filter, setFilter] = useState<PlanFilter>('exercises');
  const activeRowRef = useRef<HTMLDivElement | null>(null);

  const isRunning = status === 'running';
  const isCompleted = status === 'completed';

  const exerciseGroups = useMemo(() => groupStepsByExercise(steps), [steps]);
  const workSteps = useMemo(() => steps.filter((st) => st.kind === 'work'), [steps]);

  const remainingSeconds = estimateRemainingSeconds(
    steps,
    isCompleted ? steps.length : stepIndex,
    remaining,
    tempoSec,
    isRunning
  );

  useEffect(() => {
    if (isRunning && activeRowRef.current) {
      activeRowRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }
  }, [stepIndex, isRunning, filter]);

  return (
    <aside
      aria-label="פירוט תרגילים"
      className="bg-[#0e0f12] border border-white/[0.08] rounded-[28px] p-5 sm:p-6 flex flex-col lg:h-[calc(100dvh-7.5rem)] lg:sticky lg:top-20"
    >
      {/* Header & Unboxed Summary */}
      <div className="flex flex-col gap-3.5 pb-4 border-b border-white/[0.07] shrink-0">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <h3 className="text-base sm:text-lg font-extrabold text-white tracking-tight whitespace-nowrap">
              סדר האימון
            </h3>
            {onOpenRemix && (
              <button
                type="button"
                onClick={onOpenRemix}
                className="min-h-[34px] px-3 py-1 rounded-full bg-[#c8ff2e]/12 hover:bg-[#c8ff2e]/20 text-[#c8ff2e] text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Shuffle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>רמיקס</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs text-zinc-400 font-mono tabular-nums whitespace-nowrap">
            <span>
              {isRunning || completedWorkSets > 0
                ? `${completedWorkSets}/${totalWorkSets} סטים`
                : `${exerciseGroups.length} תרגילים`}
            </span>
            <span aria-hidden="true" className="text-zinc-700">
              ·
            </span>
            <span>
              {isCompleted ? 'הושלם' : `כ-${formatDurationHebrew(remainingSeconds)}`}
            </span>
          </div>
        </div>

        {workout?.isRemix && workout.remixRationale && (
          <p className="text-xs text-zinc-300 leading-relaxed">
            <span className="text-[#c8ff2e] font-bold">רמיקס: </span>
            {workout.remixRationale}
          </p>
        )}

        {/* Clean Segmented Toggle: Unique Exercises (default) vs Individual Sets */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-black border border-white/[0.08] rounded-full">
          <button
            type="button"
            onClick={() => setFilter('exercises')}
            aria-pressed={filter === 'exercises'}
            className={`min-h-[36px] px-3 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
              filter === 'exercises'
                ? 'bg-white text-black'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            תרגילים ({exerciseGroups.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('sets')}
            aria-pressed={filter === 'sets'}
            className={`min-h-[36px] px-3 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
              filter === 'sets'
                ? 'bg-white text-black'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            פירוט סטים ({totalWorkSets})
          </button>
        </div>
      </div>

      {/* Scrollable Unique Exercises or Set-by-Set Breakdown */}
      <div className="mt-3 flex-1 overflow-y-auto workout-scroll max-h-[420px] lg:max-h-none divide-y divide-white/[0.05] pl-1">
        {filter === 'exercises'
          ? exerciseGroups.map((group) => {
              const isActive =
                isRunning &&
                stepIndex >= group.firstWorkStepId &&
                stepIndex <= group.lastStepId;
              const isDone = isCompleted || (isRunning && stepIndex > group.lastStepId);
              const isRestingNow = isActive && currentStep?.kind === 'rest';
              const activeSetNum =
                isActive && currentStep?.setNumber ? currentStep.setNumber : null;

              const youtubeUrl = buildExerciseYoutubeUrl(group.exerciseName);
              const exKey = normalizeExerciseWeightKey(group.exerciseName);
              const baselineWeight = sessionBaselineWeights[exKey];
              const currentWeight = exerciseWeights[exKey];
              const overload = baselineWeight
                ? computeProgressiveOverload(baselineWeight, group.reps)
                : null;

              return (
                <div
                  key={`${workout?.id ?? 'w'}-ex-${group.exerciseIndex}`}
                  ref={isActive ? activeRowRef : null}
                  className={`flex items-center gap-1.5 rounded-2xl transition-colors ${
                    isActive
                      ? isRestingNow
                        ? 'bg-[#ff9f0a]/12 text-white'
                        : 'bg-[#c8ff2e]/12 text-white'
                      : isDone
                        ? 'text-zinc-600 hover:bg-white/[0.03]'
                        : 'text-zinc-200 hover:bg-white/[0.05] hover:text-white'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => jumpTo(group.firstWorkStepId)}
                    aria-current={isActive ? 'step' : undefined}
                    className="flex-1 min-w-0 min-h-[64px] pr-3 pl-1.5 py-3 text-right flex items-center justify-between gap-2.5 rounded-2xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 font-mono tabular-nums text-xs font-extrabold ${
                          isDone
                            ? 'bg-[#30d158]/15 text-[#30d158]'
                            : isActive
                              ? isRestingNow
                                ? 'bg-[#ff9f0a] text-black'
                                : 'bg-[#c8ff2e] text-black'
                              : 'bg-white/[0.07] text-zinc-300'
                        }`}
                      >
                        {isDone ? (
                          <Check className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
                        ) : (
                          String(group.exerciseIndex).padStart(2, '0')
                        )}
                      </span>

                      <div className="min-w-0">
                        <div
                          className={`text-sm font-bold leading-snug truncate ${
                            isActive
                              ? 'text-white'
                              : isDone
                                ? 'line-through text-zinc-600'
                                : 'text-zinc-100'
                          }`}
                        >
                          {group.exerciseName}
                        </div>
                        <div className="mt-0.5 text-xs text-zinc-400 flex flex-wrap items-center gap-1.5">
                          {group.isCore && (
                            <>
                              <span className="text-[#c8ff2e] font-semibold">ליבה</span>
                              {(group.unilateral || group.restAfter > 0) && (
                                <span aria-hidden="true" className="text-zinc-700">
                                  ·
                                </span>
                              )}
                            </>
                          )}
                          {group.unilateral && (
                            <>
                              <span>לכל צד</span>
                              {group.restAfter > 0 && (
                                <span aria-hidden="true" className="text-zinc-700">
                                  ·
                                </span>
                              )}
                            </>
                          )}
                          {group.restAfter > 0 && <span>מנוחה {group.restAfter} שנ׳</span>}
                          {overload ? (
                            <>
                              <span aria-hidden="true" className="text-zinc-700">
                                ·
                              </span>
                              <span className="font-mono tabular-nums text-[#c8ff2e] font-semibold">
                                {overload.previousWeightKg === 0
                                  ? 'משקל גוף'
                                  : `${formatWeightKg(overload.previousWeightKg)} ק״ג`}{' '}
                                · יעד {formatWeightKg(overload.suggestedWeightKg)} ק״ג
                              </span>
                            </>
                          ) : currentWeight ? (
                            <>
                              <span aria-hidden="true" className="text-zinc-700">
                                ·
                              </span>
                              <span className="font-mono tabular-nums text-[#30d158] font-semibold">
                                נשמר{' '}
                                {currentWeight.lastWeightKg === 0
                                  ? 'משקל גוף'
                                  : `${formatWeightKg(currentWeight.lastWeightKg)} ק״ג`}
                              </span>
                            </>
                          ) : (
                            <>
                              <span aria-hidden="true" className="text-zinc-700">
                                ·
                              </span>
                              <span className="text-zinc-500">פעם ראשונה</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <span
                      dir={isDone || isActive ? 'rtl' : 'ltr'}
                      className={`text-xs font-mono tabular-nums whitespace-nowrap shrink-0 ${
                        isActive
                          ? isRestingNow
                            ? 'text-[#ff9f0a] font-bold'
                            : 'text-[#c8ff2e] font-bold'
                          : isDone
                            ? 'text-[#30d158]'
                            : 'text-zinc-300 font-semibold'
                      }`}
                    >
                      {isDone
                        ? 'הושלם'
                        : isActive
                          ? isRestingNow
                            ? 'מנוחה'
                            : activeSetNum
                              ? `סט ${activeSetNum}/${group.setsCount}`
                              : 'פעיל'
                          : `${group.setsCount}×${group.reps}`}
                    </span>
                  </button>

                  <a
                    href={youtubeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`הסבר וסרטון ביוטיוב עבור ${group.exerciseName}`}
                    title="הסבר וסרטון ביוטיוב"
                    className="ml-2 min-w-[36px] min-h-[36px] rounded-full bg-white/[0.05] hover:bg-[#ff375f]/20 text-zinc-400 hover:text-[#ff4f6f] flex items-center justify-center transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e]"
                  >
                    <Youtube className="w-4 h-4" aria-hidden="true" />
                  </a>
                </div>
              );
            })
          : workSteps.map((st) => {
              const isActive = isRunning && st.id === stepIndex;
              const isDone = isCompleted || (isRunning && st.id < stepIndex);
              const youtubeUrl = buildExerciseYoutubeUrl(st.exerciseName);

              return (
                <div
                  key={st.id}
                  ref={isActive ? activeRowRef : null}
                  className={`flex items-center gap-1.5 rounded-2xl transition-colors ${
                    isActive
                      ? 'bg-[#c8ff2e]/12 text-white'
                      : isDone
                        ? 'text-zinc-600 hover:bg-white/[0.03]'
                        : 'text-zinc-300 hover:bg-white/[0.05] hover:text-white'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => jumpTo(st.id)}
                    aria-current={isActive ? 'step' : undefined}
                    className="flex-1 min-w-0 min-h-[50px] pr-3 pl-1.5 py-2.5 text-right flex items-center justify-between gap-2.5 rounded-2xl cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e]"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${
                          isDone
                            ? 'bg-[#30d158]/15 text-[#30d158]'
                            : isActive
                              ? 'bg-[#c8ff2e] text-black'
                              : 'bg-white/[0.07] text-zinc-400'
                        }`}
                      >
                        {isDone ? (
                          <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
                        ) : (
                          <Dumbbell className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </span>

                      <div className="min-w-0">
                        <div
                          className={`text-sm leading-snug truncate ${
                            isActive
                              ? 'font-bold text-white'
                              : isDone
                                ? 'line-through text-zinc-600'
                                : 'font-semibold text-zinc-200'
                          }`}
                        >
                          <span className="font-mono tabular-nums text-xs text-zinc-500 ml-1.5">
                            {st.workSetOrdinal}.
                          </span>
                          {st.label}
                        </div>
                      </div>
                    </div>

                    <span
                      className={`text-xs font-mono tabular-nums whitespace-nowrap shrink-0 ${
                        isActive
                          ? 'text-[#c8ff2e] font-bold'
                          : isDone
                            ? 'text-zinc-600'
                            : 'text-zinc-300'
                      }`}
                    >
                      {st.reps} חז׳
                    </span>
                  </button>

                  <a
                    href={youtubeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`הסבר וסרטון ביוטיוב עבור ${st.exerciseName}`}
                    title="הסבר וסרטון ביוטיוב"
                    className="ml-2 min-w-[34px] min-h-[34px] rounded-full bg-white/[0.04] hover:bg-[#ff375f]/20 text-zinc-400 hover:text-[#ff4f6f] flex items-center justify-center transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e]"
                  >
                    <Youtube className="w-3.5 h-3.5" aria-hidden="true" />
                  </a>
                </div>
              );
            })}
      </div>

      <p className="mt-3 pt-3 border-t border-white/[0.06] text-xs text-zinc-500 shrink-0">
        {filter === 'exercises'
          ? 'לחץ על תרגיל כדי לקפוץ אליו מיד, או על אייקון היוטיוב להסבר וסרטון'
          : 'לחץ על סט כדי לקפוץ אליו מיד, או על אייקון היוטיוב להסבר וסרטון'}
      </p>
    </aside>
  );
}
