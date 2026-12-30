import { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  CheckCircle2,
  Dumbbell,
  FastForward,
  Flag,
  History,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Timer,
  Volume2,
  X,
  Youtube,
} from 'lucide-react';
import { formatClock } from '../data/workoutPlan';
import type { WorkoutCoachState } from '../hooks/useWorkoutCoach';
import { getExerciseFormGuide } from '../utils/exerciseGuides';
import {
  normalizeExerciseWeightKey,
  type ExerciseWeightRecord,
} from '../utils/exerciseWeights';
import { getEffortLabelHebrew } from '../utils/workoutHistory';
import { ExerciseWeightTracker } from './ExerciseWeightTracker';

interface TimerStageProps {
  coach: WorkoutCoachState;
  exerciseWeights: Record<string, ExerciseWeightRecord>;
  sessionBaselineWeights: Record<string, ExerciseWeightRecord>;
  sessionRepOverrides: Record<string, number>;
  onSaveExerciseWeight: (exerciseName: string, weightKg: number, reps: number) => void;
  onApplyOverloadSuggestion: (
    exerciseName: string,
    suggestedWeightKg: number,
    suggestedReps: number
  ) => void;
  onClearRepOverride: (exerciseName: string) => void;
  lastSavedSessionId?: string | null;
  onUpdateSessionFeedback?: (
    sessionId: string,
    updates: { notes?: string; effortRating?: number }
  ) => void;
  onOpenHistory?: () => void;
}

export function TimerStage({
  coach,
  exerciseWeights,
  sessionBaselineWeights,
  sessionRepOverrides,
  onSaveExerciseWeight,
  onApplyOverloadSuggestion,
  onClearRepOverride,
  lastSavedSessionId,
  onUpdateSessionFeedback,
  onOpenHistory,
}: TimerStageProps) {
  const [postEffort, setPostEffort] = useState<number>(4);
  const [postNote, setPostNote] = useState('');
  const [feedbackSaved, setFeedbackSaved] = useState(false);
  const [showExerciseGuide, setShowExerciseGuide] = useState(false);
  const [pausedByGuide, setPausedByGuide] = useState(false);

  useEffect(() => {
    setFeedbackSaved(false);
    setPostNote('');
    setPostEffort(4);
  }, [lastSavedSessionId]);

  const {
    workout,
    steps,
    totalWorkSets,
    status,
    paused,
    isAnnouncing,
    stepIndex,
    currentStep,
    remaining,
    stepTotalDuration,
    manualRepsDone,
    currentRepNumber,
    countMode,
    startWorkout,
    togglePause,
    pauseWorkout,
    skipIntro,
    addRep,
    skipStep,
    adjustTime,
    finishWorkoutEarly,
    resetWorkout,
  } = coach;

  const isRunning = status === 'running';
  const isCompleted = status === 'completed';
  const isWork = isRunning && currentStep?.kind === 'work';
  const isRest = isRunning && currentStep?.kind === 'rest';
  const isLegSwitch = Boolean(isRest && currentStep?.isLegSwitch);
  const isManualWork = isWork && countMode === 'manual';

  // Relevant exercise for the inline Hebrew form guide, YouTube demo link & weight tracker
  const targetStepForWeight = isCompleted
    ? null
    : isWork
      ? currentStep
      : isRest
        ? (steps[stepIndex + 1] ?? currentStep)
        : (steps[0] ?? null);

  const tutorialExerciseName = targetStepForWeight?.exerciseName ?? null;
  const exerciseGuide = tutorialExerciseName
    ? getExerciseFormGuide(tutorialExerciseName)
    : null;

  useEffect(() => {
    setShowExerciseGuide(false);
    setPausedByGuide(false);
  }, [tutorialExerciseName, isCompleted]);

  const handleToggleExerciseGuide = () => {
    if (!showExerciseGuide) {
      if (isRunning && !paused) {
        pauseWorkout();
        setPausedByGuide(true);
      } else {
        setPausedByGuide(false);
      }
      setShowExerciseGuide(true);
    } else {
      setShowExerciseGuide(false);
      if (pausedByGuide && isRunning && paused) {
        togglePause();
      }
      setPausedByGuide(false);
    }
  };

  const handleCloseGuideAndResume = () => {
    setShowExerciseGuide(false);
    if (pausedByGuide && isRunning && paused) {
      togglePause();
    }
    setPausedByGuide(false);
  };

  const handleOpenYoutubeDemo = () => {
    if (isRunning && !paused) {
      pauseWorkout();
    }
  };

  // Outer Ring: Current Step Progress (0 to 1)
  const stepFraction = (() => {
    if (isCompleted) return 1;
    if (!isRunning || !currentStep) return 0;
    if (isWork && isAnnouncing) return 0;
    if (isManualWork) {
      const target = currentStep.reps ?? 8;
      return Math.min(1, manualRepsDone / target);
    }
    if (stepTotalDuration <= 0) return 0;
    return Math.max(0, Math.min(1, 1 - remaining / stepTotalDuration));
  })();

  // Inner Ring: Overall Workout Progress (0 to 1)
  const overallFraction = isCompleted
    ? 1
    : status === 'idle' || steps.length === 0
      ? 0
      : stepIndex / steps.length;
  const overallPercent = Math.round(overallFraction * 100);

  // Concentric Apple Fitness+ Ring Geometry
  const ringSize = 264;
  const outerStroke = 12;
  const innerStroke = 5;
  const outerRadius = (ringSize - outerStroke) / 2 - 4;
  const innerRadius = outerRadius - 17;
  const outerCircumference = 2 * Math.PI * outerRadius;
  const innerCircumference = 2 * Math.PI * innerRadius;
  const outerDashoffset = outerCircumference * (1 - stepFraction);
  const innerDashoffset = innerCircumference * (1 - overallFraction);

  const phaseAccentText = isCompleted
    ? 'text-[#30d158]'
    : isWork
      ? 'text-[#c8ff2e]'
      : isRest
        ? 'text-[#ff9f0a]'
        : 'text-zinc-400';

  const outerRingStroke = isCompleted
    ? '#30d158'
    : isWork
      ? '#c8ff2e'
      : isRest
        ? '#ff9f0a'
        : '#ffffff';

  const phaseLabel = isCompleted
    ? 'האימון הושלם'
    : !isRunning
      ? 'מוכן לאימון'
      : isWork
        ? paused
          ? 'סט עבודה · מושהה'
          : isAnnouncing
            ? 'מקריא תרגיל...'
            : 'סט עבודה'
        : isLegSwitch
          ? paused
            ? 'החלפת צד · מושהה'
            : 'החלפת צד'
          : paused
            ? 'מנוחה · מושהה'
            : 'מנוחה';

  const displayTitle = isCompleted
    ? 'אימון הושלם בהצלחה'
    : !isRunning
      ? (workout?.title ?? 'Jazzy Training')
      : currentStep?.label ?? (workout?.title ?? 'Jazzy Training');

  const displayNext = isCompleted
    ? ''
    : !isRunning
      ? `פותחים עם: ${steps[0]?.label ?? ''}`
      : `הבא בתור: ${currentStep?.next ?? 'סיום האימון'}`;

  const mainClockValue = isCompleted
    ? '00:00'
    : !isRunning
      ? '00:00'
      : isManualWork
        ? `${manualRepsDone} / ${currentStep?.reps ?? 0}`
        : formatClock(remaining);

  const repStatusText = isCompleted
    ? `השלמת את כל ${totalWorkSets} הסטים`
    : !isRunning
      ? 'לחץ "התחל אימון" להפעלת הטיימר והקריינות בעברית'
      : isWork
        ? isAnnouncing
          ? 'הספירה תתחיל מיד בסיום ההקראה'
          : isManualWork
            ? 'לחץ "+1 חזרה" בסיום כל חזרה'
            : `חזרה ${currentRepNumber} מתוך ${currentStep?.reps ?? 0}`
        : `התכונן ל: ${currentStep?.next ?? ''}`;

  const repsTarget = isWork ? (currentStep?.reps ?? 0) : 0;

  const weightExerciseKey = tutorialExerciseName
    ? normalizeExerciseWeightKey(tutorialExerciseName)
    : null;
  const baseSpecReps = tutorialExerciseName
    ? (workout?.sets.find((s) => s.exerciseName === tutorialExerciseName)?.reps ??
      targetStepForWeight?.reps ??
      8)
    : 8;
  const effectiveWeightReps = targetStepForWeight?.reps ?? baseSpecReps;
  const isWeightRepOverridden = Boolean(
    weightExerciseKey && typeof sessionRepOverrides[weightExerciseKey] === 'number'
  );

  return (
    <section
      id="workout-player"
      aria-label="נגן אימון פעיל"
      className="relative overflow-hidden bg-[#0e0f12] border border-white/[0.08] rounded-[28px] p-6 sm:p-8 flex flex-col justify-between"
    >
      {/* Subtle Studio Radial Glow Behind Ring */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[380px] h-[380px] rounded-full blur-3xl opacity-20 transition-colors duration-500"
        style={{
          backgroundColor: isWork
            ? '#c8ff2e'
            : isRest
              ? '#ff9f0a'
              : isCompleted
                ? '#30d158'
                : '#ffffff',
        }}
      />

      {/* Top Unboxed Studio Metadata Bar */}
      <div className="relative z-10 flex items-center justify-between gap-4 text-sm">
        <div className={`flex items-center gap-2 font-bold ${phaseAccentText}`}>
          {isCompleted ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : isWork && isAnnouncing ? (
            <Volume2 className="w-4 h-4 shrink-0 animate-pulse" aria-hidden="true" />
          ) : isWork ? (
            <Dumbbell className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : isLegSwitch ? (
            <ArrowLeftRight className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <Timer className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
          <span className="whitespace-nowrap">{phaseLabel}</span>
        </div>

        <div className="flex items-center gap-2 text-xs sm:text-sm text-zinc-400 font-mono tabular-nums whitespace-nowrap">
          <span>
            {isCompleted
              ? `${steps.length} / ${steps.length}`
              : isRunning
                ? `שלב ${stepIndex + 1} / ${steps.length}`
                : `0 / ${steps.length}`}
          </span>
          <span aria-hidden="true" className="text-zinc-700">
            ·
          </span>
          <span className="text-zinc-200 font-semibold">{overallPercent}%</span>
        </div>
      </div>

      {/* Editorial Exercise Headline, Up-Next & Prominent Mid-Workout Demo/Guide Strip */}
      <div className="relative z-10 mt-4">
        <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight leading-tight [text-wrap:balance]">
          {displayTitle}
        </h2>
        {displayNext && (
          <p className="mt-1.5 text-sm text-zinc-400 font-medium leading-relaxed">
            {displayNext}
          </p>
        )}

        {/* Prominent Exercise Guide & YouTube Demo Controls — Always Visible Mid-Workout */}
        {tutorialExerciseName && exerciseGuide && (
          <div className="mt-3.5 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleToggleExerciseGuide}
                aria-expanded={showExerciseGuide}
                className={`min-h-[40px] px-4 py-2 rounded-full text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e] ${
                  showExerciseGuide
                    ? 'bg-[#c8ff2e] text-black'
                    : 'bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.14] text-white'
                }`}
              >
                <BookOpen className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  {showExerciseGuide
                    ? 'סגור הסבר לתרגיל'
                    : isRest
                      ? 'הסבר לתרגיל הבא'
                      : 'הסבר לביצוע התרגיל'}
                </span>
              </button>

              <a
                href={exerciseGuide.youtubeUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={handleOpenYoutubeDemo}
                className="min-h-[40px] px-4 py-2 rounded-full bg-[#ff4f6f]/15 hover:bg-[#ff4f6f]/25 border border-[#ff4f6f]/35 text-xs sm:text-sm font-bold text-white inline-flex items-center gap-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff4f6f]"
              >
                <Youtube className="w-4 h-4 text-[#ff4f6f] shrink-0" aria-hidden="true" />
                <span>
                  {isRest ? 'סרטון הדגמה לתרגיל הבא' : 'סרטון הדגמה ביוטיוב'}
                </span>
              </a>
            </div>

            {showExerciseGuide && (
              <div
                role="region"
                aria-label={`הסבר לביצוע ${exerciseGuide.exerciseName}`}
                className="p-4 rounded-2xl bg-black/85 border border-[#c8ff2e]/30 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-white">
                      {exerciseGuide.exerciseName}
                    </div>
                    <div className="text-xs text-[#c8ff2e] font-semibold mt-0.5">
                      שרירי מטרה: {exerciseGuide.targetMuscles}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCloseGuideAndResume}
                    aria-label="סגור הסבר תרגיל"
                    className="min-h-[34px] min-w-[34px] rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-zinc-300 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>

                <ol className="space-y-2 text-xs sm:text-sm text-zinc-200 leading-relaxed">
                  {exerciseGuide.steps.map((stepText, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <span className="w-5 h-5 rounded-full bg-[#c8ff2e]/15 text-[#c8ff2e] font-mono text-xs font-extrabold flex items-center justify-center shrink-0 mt-0.5">
                        {idx + 1}
                      </span>
                      <span>{stepText}</span>
                    </li>
                  ))}
                </ol>

                <div className="px-3 py-2 rounded-xl bg-white/[0.04] border border-white/[0.08] text-xs text-zinc-300">
                  <span className="font-bold text-[#c8ff2e]">דגש חשוב: </span>
                  {exerciseGuide.keyTip}
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <a
                    href={exerciseGuide.youtubeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={handleOpenYoutubeDemo}
                    className="min-h-[38px] px-4 py-1.5 rounded-full bg-[#ff4f6f]/20 hover:bg-[#ff4f6f]/30 border border-[#ff4f6f]/40 text-xs font-bold text-white inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Youtube className="w-4 h-4 text-[#ff4f6f] shrink-0" aria-hidden="true" />
                    <span>פתח סרטון הדגמה ביוטיוב</span>
                  </a>
                  <button
                    type="button"
                    onClick={handleCloseGuideAndResume}
                    className="min-h-[38px] px-4 py-1.5 rounded-full bg-[#c8ff2e] hover:bg-[#d7ff62] text-black text-xs font-extrabold cursor-pointer whitespace-nowrap"
                  >
                    {pausedByGuide && isRunning && paused ? 'סגור והמשך אימון' : 'הבנתי, סגור'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Per-Exercise Weight Tracking & Smart Progressive Overload */}
      {tutorialExerciseName && weightExerciseKey && (
        <ExerciseWeightTracker
          exerciseName={tutorialExerciseName}
          defaultReps={baseSpecReps}
          effectiveReps={effectiveWeightReps}
          isRepOverridden={isWeightRepOverridden}
          isRestNextPreview={isRest}
          baselineRecord={sessionBaselineWeights[weightExerciseKey]}
          currentRecord={exerciseWeights[weightExerciseKey]}
          onSaveWeight={onSaveExerciseWeight}
          onApplyOverloadSuggestion={onApplyOverloadSuggestion}
          onClearRepOverride={onClearRepOverride}
        />
      )}

      {/* Centerpiece: Apple Fitness+ Concentric Dual Rings + Giant Tabular Clock */}
      <div className="relative z-10 my-7 flex flex-col items-center justify-center">
        <div className="relative flex items-center justify-center">
          <svg
            width={ringSize}
            height={ringSize}
            viewBox={`0 0 ${ringSize} ${ringSize}`}
            className="-rotate-90"
            aria-hidden="true"
          >
            {/* Outer Step Track */}
            <circle
              cx={ringSize / 2}
              cy={ringSize / 2}
              r={outerRadius}
              fill="none"
              stroke="rgba(255,255,255,0.08)"
              strokeWidth={outerStroke}
            />
            <circle
              cx={ringSize / 2}
              cy={ringSize / 2}
              r={outerRadius}
              fill="none"
              stroke={outerRingStroke}
              strokeWidth={outerStroke}
              strokeLinecap="round"
              strokeDasharray={outerCircumference}
              strokeDashoffset={outerDashoffset}
              className="transition-[stroke-dashoffset,stroke] duration-150 ease-out"
            />

            {/* Inner Overall Session Track */}
            <circle
              cx={ringSize / 2}
              cy={ringSize / 2}
              r={innerRadius}
              fill="none"
              stroke="rgba(255,255,255,0.05)"
              strokeWidth={innerStroke}
            />
            <circle
              cx={ringSize / 2}
              cy={ringSize / 2}
              r={innerRadius}
              fill="none"
              stroke="rgba(255,255,255,0.55)"
              strokeWidth={innerStroke}
              strokeLinecap="round"
              strokeDasharray={innerCircumference}
              strokeDashoffset={innerDashoffset}
              className="transition-[stroke-dashoffset] duration-300 ease-out"
            />
          </svg>

          <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
            <span
              dir="ltr"
              className="font-mono tabular-nums text-5xl sm:text-6xl font-extrabold text-white tracking-tighter leading-none"
            >
              {mainClockValue}
            </span>
            {isWork && isAnnouncing && (
              <span className="mt-2.5 text-xs sm:text-sm font-bold text-[#c8ff2e] inline-flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5 shrink-0 animate-pulse" aria-hidden="true" />
                <span>מקריא הוראות...</span>
              </span>
            )}
            {isRunning && isWork && !isAnnouncing && currentStep?.side && (
              <span className="mt-2.5 text-sm font-bold text-[#c8ff2e]">
                {currentStep.side}
              </span>
            )}
            {isRunning && isRest && Math.ceil(remaining) <= 3 && Math.ceil(remaining) >= 1 && (
              <span className="mt-2.5 text-sm font-bold text-[#ff9f0a]">
                היכון לסט...
              </span>
            )}
          </div>
        </div>

        {/* Rep / Rest Cue */}
        <p
          className={`mt-5 text-base sm:text-lg font-bold text-center ${
            isWork
              ? 'text-[#c8ff2e]'
              : isRest
                ? 'text-[#ff9f0a]'
                : isCompleted
                  ? 'text-[#30d158]'
                  : 'text-zinc-300'
          }`}
        >
          {repStatusText}
        </p>

        {/* Quick Skip Intro Button while Voice Intro is Speaking */}
        {isWork && isAnnouncing && !paused && (
          <button
            type="button"
            onClick={skipIntro}
            className="mt-3 min-h-[38px] px-4 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/[0.14] text-xs font-bold text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e]"
          >
            <Play className="w-3.5 h-3.5 fill-current text-[#c8ff2e]" aria-hidden="true" />
            <span>התחל ספירה עכשיו</span>
          </button>
        )}

        {/* Segmented Rep Bar */}
        {isWork && repsTarget > 0 && (
          <div
            className="mt-4 w-full max-w-sm flex items-center gap-1.5"
            role="progressbar"
            aria-label="התקדמות חזרות בסט"
            aria-valuenow={isManualWork ? manualRepsDone : currentRepNumber}
            aria-valuemin={0}
            aria-valuemax={repsTarget}
          >
            {Array.from({ length: repsTarget }, (_, idx) => {
              const repIdx = idx + 1;
              const isDone = isManualWork
                ? repIdx <= manualRepsDone
                : !isAnnouncing && repIdx < currentRepNumber;
              const isCurrent = !isManualWork && !isAnnouncing && repIdx === currentRepNumber;
              return (
                <div
                  key={repIdx}
                  className={`h-1.5 flex-1 rounded-full transition-colors duration-150 ${
                    isDone
                      ? 'bg-[#c8ff2e]'
                      : isCurrent
                        ? 'bg-white'
                        : 'bg-white/[0.12]'
                  }`}
                />
              );
            })}
          </div>
        )}
      </div>

      {/* Apple Fitness+ Tactile Media Controls */}
      <div className="relative z-10 space-y-3">
        {/* Dominant +1 Rep CTA */}
        <button
          type="button"
          onClick={addRep}
          disabled={!isWork}
          className={`w-full min-h-[56px] px-6 py-3.5 rounded-full text-base sm:text-lg font-extrabold flex items-center justify-center gap-2 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e0f12] ${
            isWork
              ? 'bg-[#c8ff2e] hover:bg-[#d7ff62] active:scale-[0.98] text-black cursor-pointer'
              : 'bg-white/[0.05] text-zinc-600 border border-white/[0.06] cursor-not-allowed'
          }`}
        >
          <Plus className="w-5 h-5 shrink-0 stroke-[2.5]" aria-hidden="true" />
          <span className="whitespace-nowrap">
            {isManualWork ? '+1 חזרה (סיום חזרה)' : '+1 חזרה (ספירה ידנית / קידום)'}
          </span>
        </button>

        {/* Post-Workout History Save Confirmation & Quick Reflection */}
        {isCompleted && lastSavedSessionId && (
          <div className="p-4 rounded-2xl bg-black/70 border border-[#30d158]/30 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#30d158]">
                <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>האימון נשמר אוטומטית בהיסטוריה</span>
              </div>
              {onOpenHistory && (
                <button
                  type="button"
                  onClick={onOpenHistory}
                  className="min-h-[34px] px-3 py-1 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <History className="w-3.5 h-3.5 text-[#c8ff2e]" aria-hidden="true" />
                  <span>צפה בהיסטוריה</span>
                </button>
              )}
            </div>

            {onUpdateSessionFeedback && !feedbackSaved && (
              <div className="space-y-2.5 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-zinc-400 font-semibold">
                    דרג מאמץ ({getEffortLabelHebrew(postEffort)}):
                  </span>
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setPostEffort(lvl)}
                        aria-pressed={postEffort === lvl}
                        className={`min-h-[34px] min-w-[34px] rounded-full font-mono text-xs font-extrabold cursor-pointer ${
                          postEffort === lvl
                            ? 'bg-[#c8ff2e] text-black'
                            : 'bg-white/[0.07] text-zinc-300 hover:bg-white/[0.13]'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    maxLength={500}
                    value={postNote}
                    onChange={(e) => setPostNote(e.target.value)}
                    placeholder="הערה קצרה לאימון (משקלים, הרגשה)..."
                    aria-label="הערה קצרה לאימון שהושלם"
                    className="flex-1 min-h-[40px] px-3.5 py-1.5 rounded-full bg-[#0e0f12] border border-white/[0.12] text-xs text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#c8ff2e]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateSessionFeedback(lastSavedSessionId, {
                        effortRating: postEffort,
                        notes: postNote,
                      });
                      setFeedbackSaved(true);
                    }}
                    className="min-h-[40px] px-4 py-1.5 rounded-full bg-[#c8ff2e] hover:bg-[#d7ff62] text-black text-xs font-extrabold cursor-pointer whitespace-nowrap"
                  >
                    שמור הערה
                  </button>
                </div>
              </div>
            )}

            {feedbackSaved && (
              <p className="text-xs text-zinc-300 font-medium">
                הדירוג וההערה עודכנו ברשומת האימון.
              </p>
            )}
          </div>
        )}

        {/* Start / Pause / Finish / Reset Row */}
        <div className="grid grid-cols-2 gap-2.5">
          {!isRunning ? (
            <button
              type="button"
              onClick={startWorkout}
              className="col-span-2 min-h-[54px] px-6 py-3 rounded-full bg-white hover:bg-zinc-200 active:scale-[0.98] text-black text-base font-extrabold flex items-center justify-center gap-2 transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e0f12]"
            >
              {isCompleted ? (
                <>
                  <RotateCcw className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span className="whitespace-nowrap">התחל אימון מחדש</span>
                </>
              ) : (
                <>
                  <Play className="w-5 h-5 shrink-0 fill-current" aria-hidden="true" />
                  <span className="whitespace-nowrap">התחל אימון</span>
                </>
              )}
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={togglePause}
                className={`min-h-[50px] px-5 py-3 rounded-full text-sm sm:text-base font-bold flex items-center justify-center gap-2 transition-all duration-150 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                  paused
                    ? 'bg-[#c8ff2e] hover:bg-[#d7ff62] text-black'
                    : 'bg-white/[0.10] hover:bg-white/[0.16] text-white'
                }`}
              >
                {paused ? (
                  <>
                    <Play className="w-4 h-4 shrink-0 fill-current" aria-hidden="true" />
                    <span className="whitespace-nowrap">המשך</span>
                  </>
                ) : (
                  <>
                    <Pause className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span className="whitespace-nowrap">השהה</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={finishWorkoutEarly}
                className="min-h-[50px] px-5 py-3 rounded-full bg-[#30d158]/15 hover:bg-[#30d158]/25 border border-[#30d158]/30 text-[#30d158] text-sm sm:text-base font-bold flex items-center justify-center gap-2 transition-all duration-150 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#30d158]"
              >
                <Flag className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap">סיים ושמור</span>
              </button>

              <button
                type="button"
                onClick={resetWorkout}
                className="col-span-2 min-h-[44px] px-5 py-2 rounded-full bg-white/[0.05] hover:bg-white/[0.10] border border-white/[0.08] text-zinc-300 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-all duration-150 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap">אפס אימון ללא שמירה</span>
              </button>
            </>
          )}
        </div>

        {/* Utility Row: -15s / Skip / +15s */}
        <div className="grid grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => adjustTime(-15)}
            disabled={!isRunning || isManualWork}
            className={`min-h-[46px] px-3 py-2.5 rounded-full text-xs sm:text-sm font-bold flex items-center justify-center gap-1 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
              isRunning && !isManualWork
                ? 'bg-white/[0.07] hover:bg-white/[0.13] text-zinc-100 active:scale-[0.98] cursor-pointer'
                : 'bg-white/[0.03] text-zinc-600 cursor-not-allowed'
            }`}
          >
            <Minus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="whitespace-nowrap font-mono tabular-nums">15 שנ׳</span>
          </button>

          <button
            type="button"
            onClick={skipStep}
            className="min-h-[46px] px-3 py-2.5 rounded-full bg-[#ff9f0a]/90 hover:bg-[#ff9f0a] active:scale-[0.98] text-black text-xs sm:text-sm font-extrabold flex items-center justify-center gap-1.5 transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff9f0a]"
          >
            <FastForward className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="whitespace-nowrap">דלג שלב</span>
          </button>

          <button
            type="button"
            onClick={() => adjustTime(15)}
            disabled={!isRunning || isManualWork}
            className={`min-h-[46px] px-3 py-2.5 rounded-full text-xs sm:text-sm font-bold flex items-center justify-center gap-1 transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
              isRunning && !isManualWork
                ? 'bg-white/[0.07] hover:bg-white/[0.13] text-zinc-100 active:scale-[0.98] cursor-pointer'
                : 'bg-white/[0.03] text-zinc-600 cursor-not-allowed'
            }`}
          >
            <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="whitespace-nowrap font-mono tabular-nums">15 שנ׳</span>
          </button>
        </div>
      </div>
    </section>
  );
}
