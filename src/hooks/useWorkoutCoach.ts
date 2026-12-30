import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildWorkoutSteps,
  type WorkoutProgram,
  type WorkoutStep,
} from '../data/workoutPlan';
import {
  audioCoach,
  COACH_VOICE_OPTIONS,
  type CoachVoiceId,
  type VoiceEngineMode,
} from '../utils/audioCoach';
import {
  buildExerciseWeightVoiceCue,
  normalizeExerciseWeightKey,
  type ExerciseWeightRecord,
} from '../utils/exerciseWeights';

export type CountMode = 'auto' | 'manual';
export type WorkoutStatus = 'idle' | 'running' | 'completed';

interface PersistedSettings {
  countMode: CountMode;
  tempoSec: number;
  voiceEnabled: boolean;
  voiceMode: VoiceEngineMode;
  voiceId: CoachVoiceId;
}

const SETTINGS_KEY = 'lower_body_voice_coach_settings_v1';
const VALID_VOICE_IDS = new Set<string>(COACH_VOICE_OPTIONS.map((v) => v.id));

function loadSettings(): PersistedSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) {
      return {
        countMode: 'auto',
        tempoSec: 3,
        voiceEnabled: true,
        voiceMode: 'ai',
        voiceId: 'Kore',
      };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedSettings>;
    return {
      countMode: parsed.countMode === 'manual' ? 'manual' : 'auto',
      tempoSec:
        typeof parsed.tempoSec === 'number' && parsed.tempoSec >= 1 && parsed.tempoSec <= 10
          ? Math.round(parsed.tempoSec)
          : 3,
      voiceEnabled: typeof parsed.voiceEnabled === 'boolean' ? parsed.voiceEnabled : true,
      voiceMode: parsed.voiceMode === 'device' ? 'device' : 'ai',
      voiceId:
        typeof parsed.voiceId === 'string' && VALID_VOICE_IDS.has(parsed.voiceId)
          ? (parsed.voiceId as CoachVoiceId)
          : 'Kore',
    };
  } catch {
    return {
      countMode: 'auto',
      tempoSec: 3,
      voiceEnabled: true,
      voiceMode: 'ai',
      voiceId: 'Kore',
    };
  }
}

export interface CompletedWorkoutSummary {
  workout: WorkoutProgram;
  durationSec: number;
  completedSets: number;
  totalSets: number;
  totalReps: number;
}

export interface WorkoutCoachState {
  workout: WorkoutProgram | null;
  steps: WorkoutStep[];
  totalWorkSets: number;
  status: WorkoutStatus;
  paused: boolean;
  isAnnouncing: boolean;
  stepIndex: number;
  currentStep: WorkoutStep | null;
  remaining: number;
  stepTotalDuration: number;
  elapsedWork: number;
  manualRepsDone: number;
  currentRepNumber: number;
  countMode: CountMode;
  tempoSec: number;
  voiceEnabled: boolean;
  voiceMode: VoiceEngineMode;
  voiceId: CoachVoiceId;
  completedWorkSets: number;
  startWorkout: () => void;
  togglePause: () => void;
  pauseWorkout: () => void;
  skipIntro: () => void;
  addRep: () => void;
  skipStep: () => void;
  adjustTime: (deltaSec: number) => void;
  jumpTo: (targetIdx: number) => void;
  finishWorkoutEarly: () => void;
  resetWorkout: () => void;
  setCountMode: (mode: CountMode) => void;
  setTempoSec: (sec: number) => void;
  setVoiceEnabled: (enabled: boolean) => void;
  setVoiceMode: (mode: VoiceEngineMode) => void;
  setVoiceId: (voiceId: CoachVoiceId) => void;
}

export interface WorkoutCoachOptions {
  sessionRepOverrides?: Record<string, number>;
  sessionBaselineWeights?: Record<string, ExerciseWeightRecord>;
}

export function useWorkoutCoach(
  workout: WorkoutProgram | null,
  onWorkoutCompleted?: (summary: CompletedWorkoutSummary) => void,
  options?: WorkoutCoachOptions
): WorkoutCoachState {
  const initialSettings = loadSettings();
  const sessionRepOverrides = options?.sessionRepOverrides;
  const sessionBaselineWeights = options?.sessionBaselineWeights;

  const steps = useMemo(() => {
    if (!workout) return [];
    const baseSteps = buildWorkoutSteps(workout.sets);
    if (!sessionRepOverrides || Object.keys(sessionRepOverrides).length === 0) {
      return baseSteps;
    }
    return baseSteps.map((st) => {
      if (st.kind !== 'work') return st;
      const key = normalizeExerciseWeightKey(st.exerciseName);
      const overrideReps = sessionRepOverrides[key];
      if (typeof overrideReps === 'number' && overrideReps >= 1) {
        return { ...st, reps: overrideReps };
      }
      return st;
    });
  }, [workout, sessionRepOverrides]);

  const totalWorkSets = workout ? workout.sets.length : 0;

  const [status, setStatus] = useState<WorkoutStatus>('idle');
  const [paused, setPaused] = useState<boolean>(false);
  const [isAnnouncing, setIsAnnouncing] = useState<boolean>(false);
  const [stepIndex, setStepIndex] = useState<number>(0);
  const [remaining, setRemaining] = useState<number>(0);
  const [stepTotalDuration, setStepTotalDuration] = useState<number>(0);
  const [elapsedWork, setElapsedWork] = useState<number>(0);
  const [manualRepsDone, setManualRepsDone] = useState<number>(0);

  const [countMode, setCountModeState] = useState<CountMode>(initialSettings.countMode);
  const [tempoSec, setTempoSecState] = useState<number>(initialSettings.tempoSec);
  const [voiceEnabled, setVoiceEnabledState] = useState<boolean>(initialSettings.voiceEnabled);
  const [voiceMode, setVoiceModeState] = useState<VoiceEngineMode>(initialSettings.voiceMode);
  const [voiceId, setVoiceIdState] = useState<CoachVoiceId>(initialSettings.voiceId);

  const stepsRef = useRef<WorkoutStep[]>(steps);
  stepsRef.current = steps;

  const workoutRef = useRef<WorkoutProgram | null>(workout);
  workoutRef.current = workout;

  const onCompletedRef = useRef(onWorkoutCompleted);
  onCompletedRef.current = onWorkoutCompleted;

  const baselineWeightsRef = useRef<Record<string, ExerciseWeightRecord>>(
    sessionBaselineWeights ?? {}
  );
  baselineWeightsRef.current = sessionBaselineWeights ?? {};

  // Mutable refs for drift-free 60fps requestAnimationFrame loop
  const stateRef = useRef({
    status: 'idle' as WorkoutStatus,
    paused: false,
    waitingForIntro: false,
    introRunToken: 0,
    stepIndex: 0,
    remaining: 0,
    stepTotalDuration: 0,
    elapsedWork: 0,
    sessionElapsedSec: 0,
    sessionLogged: false,
    manualRepsDone: 0,
    lastTick: 0,
    lastRepSpoken: 0,
    lastBeepSec: 0,
    countMode: initialSettings.countMode,
    tempoSec: initialSettings.tempoSec,
    voiceEnabled: initialSettings.voiceEnabled,
    voiceMode: initialSettings.voiceMode,
    voiceId: initialSettings.voiceId,
  });

  const buildWorkIntroText = useCallback((st: WorkoutStep): string => {
    const repsTarget = st.reps ?? 8;
    const isFirstSetOfExercise =
      st.setNumber === 1 && st.side !== 'רגל שמאל' && st.side !== 'יד שמאל';
    if (isFirstSetOfExercise) {
      const exKey = normalizeExerciseWeightKey(st.exerciseName);
      const baselineRecord = baselineWeightsRef.current[exKey];
      const weightCue = buildExerciseWeightVoiceCue({
        exerciseName: st.exerciseName,
        baselineRecord,
        defaultReps: repsTarget,
      });
      return `${st.label}. ${repsTarget} חזרות. ${weightCue}`;
    }
    return `${st.label}. ${repsTarget} חזרות. הבא: ${st.next}`;
  }, []);

  const beginWorkCounting = useCallback((runToken: number) => {
    const s = stateRef.current;
    if (s.introRunToken !== runToken || s.status !== 'running' || !s.waitingForIntro) {
      return;
    }

    s.waitingForIntro = false;
    setIsAnnouncing(false);

    if (s.paused) {
      return;
    }

    s.lastTick = performance.now();
    s.lastRepSpoken = 1;
    audioCoach.beep(880, 0.14);

    if (s.countMode === 'auto') {
      audioCoach.speak('1', s.voiceEnabled, {
        voiceMode: s.voiceMode,
        voiceId: s.voiceId,
      });
    }
  }, []);

  // Reset workout session cleanly whenever the active workout changes
  useEffect(() => {
    const s = stateRef.current;
    s.introRunToken += 1;
    s.status = 'idle';
    s.paused = false;
    s.waitingForIntro = false;
    s.stepIndex = 0;
    s.remaining = 0;
    s.stepTotalDuration = 0;
    s.elapsedWork = 0;
    s.sessionElapsedSec = 0;
    s.sessionLogged = false;
    s.manualRepsDone = 0;
    s.lastRepSpoken = 0;
    s.lastBeepSec = 0;
    audioCoach.cancelSpeech();
    void audioCoach.releaseWakeLock();
    setStatus('idle');
    setPaused(false);
    setIsAnnouncing(false);
    setStepIndex(0);
    setRemaining(0);
    setStepTotalDuration(0);
    setElapsedWork(0);
    setManualRepsDone(0);
  }, [workout?.id]);

  // Keep active work-step remaining time in sync if user adopts a rep override (-1 rep) mid-set
  useEffect(() => {
    const s = stateRef.current;
    if (s.status !== 'running') return;
    const st = steps[s.stepIndex];
    if (!st || st.kind !== 'work') return;
    const tempo = Math.max(1, s.tempoSec || 3);
    const nextTotalDur = (st.reps ?? 8) * tempo;
    if (Math.abs(nextTotalDur - s.stepTotalDuration) >= 0.5) {
      const nextRemaining = Math.max(1, nextTotalDur - s.elapsedWork);
      s.stepTotalDuration = nextTotalDur;
      s.remaining = nextRemaining;
      setStepTotalDuration(nextTotalDur);
      setRemaining(nextRemaining);
    }
  }, [steps]);

  // Persist user preferences in localStorage
  useEffect(() => {
    try {
      const payload: PersistedSettings = {
        countMode,
        tempoSec,
        voiceEnabled,
        voiceMode,
        voiceId,
      };
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota errors
    }
  }, [countMode, tempoSec, voiceEnabled, voiceMode, voiceId]);

  const setCountMode = useCallback((mode: CountMode) => {
    stateRef.current.countMode = mode;
    setCountModeState(mode);
  }, []);

  const setTempoSec = useCallback((sec: number) => {
    const clamped = Math.max(1, Math.min(10, Math.round(sec) || 3));
    stateRef.current.tempoSec = clamped;
    setTempoSecState(clamped);
  }, []);

  const setVoiceEnabled = useCallback(
    (enabled: boolean) => {
      const s = stateRef.current;
      s.voiceEnabled = enabled;
      setVoiceEnabledState(enabled);
      if (!enabled) {
        audioCoach.cancelSpeech();
        if (s.waitingForIntro && s.status === 'running') {
          beginWorkCounting(s.introRunToken);
        }
      }
    },
    [beginWorkCounting]
  );

  const setVoiceMode = useCallback((mode: VoiceEngineMode) => {
    stateRef.current.voiceMode = mode;
    setVoiceModeState(mode);
  }, []);

  const setVoiceId = useCallback((nextVoiceId: CoachVoiceId) => {
    stateRef.current.voiceId = nextVoiceId;
    setVoiceIdState(nextVoiceId);
  }, []);

  const finalizeSession = useCallback((completedWorkCount: number) => {
    const s = stateRef.current;
    const activeWorkout = workoutRef.current;
    const activeSteps = stepsRef.current;

    s.introRunToken += 1;
    s.waitingForIntro = false;
    s.status = 'completed';
    s.paused = false;
    s.remaining = 0;
    s.stepTotalDuration = 0;
    setStatus('completed');
    setPaused(false);
    setIsAnnouncing(false);
    setRemaining(0);
    setStepTotalDuration(0);
    audioCoach.playCompleteChime();
    audioCoach.speak('כל הכבוד, סיימת את האימון', s.voiceEnabled, {
      voiceMode: s.voiceMode,
      voiceId: s.voiceId,
    });
    void audioCoach.releaseWakeLock();

    if (activeWorkout && !s.sessionLogged) {
      s.sessionLogged = true;
      const totalSets = activeWorkout.sets.length;
      const safeCompleted = Math.max(0, Math.min(totalSets, completedWorkCount));
      const totalReps = activeWorkout.sets
        .slice(0, safeCompleted)
        .reduce((acc, item) => acc + (item.reps || 0), 0);
      const fallbackDuration =
        s.sessionElapsedSec >= 5
          ? Math.round(s.sessionElapsedSec)
          : Math.max(30, safeCompleted * 45);

      onCompletedRef.current?.({
        workout: activeWorkout,
        durationSec: fallbackDuration,
        completedSets: safeCompleted,
        totalSets: Math.max(1, totalSets || activeSteps.length),
        totalReps,
      });
    }
  }, []);

  const enterStep = useCallback(
    (targetIdx: number) => {
      const activeSteps = stepsRef.current;
      if (activeSteps.length === 0) return;

      const s = stateRef.current;
      s.introRunToken += 1;
      const runToken = s.introRunToken;
      s.stepIndex = targetIdx;
      setStepIndex(targetIdx);

      if (targetIdx >= activeSteps.length) {
        const totalWork = workoutRef.current?.sets.length ?? 0;
        finalizeSession(totalWork);
        return;
      }

      const st = activeSteps[targetIdx];
      const tempo = Math.max(1, s.tempoSec || 3);

      s.status = 'running';
      s.paused = false;
      s.elapsedWork = 0;
      s.manualRepsDone = 0;
      s.lastRepSpoken = 0;
      s.lastBeepSec = 0;
      s.lastTick = performance.now();

      if (st.kind === 'work') {
        const repsTarget = st.reps ?? 8;
        const dur = repsTarget * tempo;
        s.remaining = dur;
        s.stepTotalDuration = dur;

        if (s.voiceEnabled) {
          // Hold rep countdown until the voice intro finishes reading the exercise
          s.waitingForIntro = true;
          setIsAnnouncing(true);
          audioCoach.beep(660, 0.09, 0.12);

          const introText = buildWorkIntroText(st);
          audioCoach.speak(introText, true, {
            voiceMode: s.voiceMode,
            voiceId: s.voiceId,
            onDone: () => beginWorkCounting(runToken),
          });
        } else {
          s.waitingForIntro = false;
          setIsAnnouncing(false);
          s.lastRepSpoken = 1;
          audioCoach.beep(880, 0.15);
        }
      } else {
        const dur = st.duration ?? 30;
        s.remaining = dur;
        s.stepTotalDuration = dur;
        s.waitingForIntro = false;
        setIsAnnouncing(false);
        audioCoach.beep(520, 0.15);
        audioCoach.speak(`${st.label}. הבא: ${st.next}`, s.voiceEnabled, {
          voiceMode: s.voiceMode,
          voiceId: s.voiceId,
        });
      }

      setStatus('running');
      setPaused(false);
      setElapsedWork(0);
      setManualRepsDone(0);
      setRemaining(s.remaining);
      setStepTotalDuration(s.stepTotalDuration);
    },
    [beginWorkCounting, buildWorkIntroText, finalizeSession]
  );

  const startWorkout = useCallback(() => {
    if (stepsRef.current.length === 0) return;
    stateRef.current.sessionElapsedSec = 0;
    stateRef.current.sessionLogged = false;
    audioCoach.beep(880, 0.05);
    void audioCoach.requestWakeLock();
    enterStep(0);
  }, [enterStep]);

  const pauseWorkout = useCallback(() => {
    const s = stateRef.current;
    if (s.status !== 'running' || s.paused) return;
    s.paused = true;
    s.lastTick = performance.now();
    if (s.waitingForIntro) {
      s.introRunToken += 1;
      s.waitingForIntro = false;
      setIsAnnouncing(false);
    }
    setPaused(true);
    audioCoach.cancelSpeech();
  }, []);

  const togglePause = useCallback(() => {
    const s = stateRef.current;
    if (s.status !== 'running') return;
    if (!s.paused) {
      pauseWorkout();
      return;
    }

    s.paused = false;
    s.lastTick = performance.now();
    setPaused(false);
    void audioCoach.requestWakeLock();

    const st = stepsRef.current[s.stepIndex];
    if (st?.kind === 'work' && s.elapsedWork === 0 && s.lastRepSpoken === 0) {
      s.lastRepSpoken = 1;
      audioCoach.beep(880, 0.12);
      if (s.countMode === 'auto') {
        audioCoach.speak('1', s.voiceEnabled, {
          voiceMode: s.voiceMode,
          voiceId: s.voiceId,
        });
      }
    }
  }, [pauseWorkout]);

  const skipIntro = useCallback(() => {
    const s = stateRef.current;
    if (s.status !== 'running' || !s.waitingForIntro) return;
    audioCoach.cancelSpeech();
    beginWorkCounting(s.introRunToken);
  }, [beginWorkCounting]);

  const addRep = useCallback(() => {
    const s = stateRef.current;
    if (s.status !== 'running') return;
    const st = stepsRef.current[s.stepIndex];
    if (!st || st.kind !== 'work') return;

    // If user taps +1 during the exercise announcement, cancel intro and start counting right away
    if (s.waitingForIntro) {
      s.introRunToken += 1;
      s.waitingForIntro = false;
      setIsAnnouncing(false);
      s.lastTick = performance.now();
      audioCoach.cancelSpeech();
    }

    const repsTarget = st.reps ?? 8;
    const tempo = Math.max(1, s.tempoSec || 3);

    if (s.countMode === 'manual') {
      s.manualRepsDone += 1;
      setManualRepsDone(s.manualRepsDone);
      audioCoach.beep(660, 0.07);
      audioCoach.speak(String(s.manualRepsDone), s.voiceEnabled, {
        voiceMode: s.voiceMode,
        voiceId: s.voiceId,
      });
      if (s.manualRepsDone >= repsTarget) {
        enterStep(s.stepIndex + 1);
      }
    } else {
      s.remaining = Math.max(0, s.remaining - tempo);
      s.elapsedWork += tempo;
      const repNow = Math.min(repsTarget, Math.floor(s.elapsedWork / tempo) + 1);
      s.lastRepSpoken = Math.max(s.lastRepSpoken, repNow);
      setRemaining(s.remaining);
      setElapsedWork(s.elapsedWork);
      audioCoach.beep(660, 0.06);
      if (s.remaining <= 0) {
        enterStep(s.stepIndex + 1);
      }
    }
  }, [enterStep]);

  const skipStep = useCallback(() => {
    if (stepsRef.current.length === 0) return;
    const s = stateRef.current;
    if (s.status !== 'running') {
      stateRef.current.sessionElapsedSec = 0;
      stateRef.current.sessionLogged = false;
      void audioCoach.requestWakeLock();
      enterStep(0);
      return;
    }
    enterStep(s.stepIndex + 1);
  }, [enterStep]);

  const adjustTime = useCallback((deltaSec: number) => {
    const s = stateRef.current;
    if (s.status !== 'running') return;
    const nextRemaining = Math.max(1, s.remaining + deltaSec);
    s.remaining = nextRemaining;
    if (nextRemaining > s.stepTotalDuration) {
      s.stepTotalDuration = nextRemaining;
      setStepTotalDuration(nextRemaining);
    }
    setRemaining(nextRemaining);
  }, []);

  const jumpTo = useCallback(
    (targetIdx: number) => {
      if (targetIdx < 0 || targetIdx >= stepsRef.current.length) return;
      if (stateRef.current.status !== 'running') {
        stateRef.current.sessionElapsedSec = 0;
        stateRef.current.sessionLogged = false;
      }
      void audioCoach.requestWakeLock();
      enterStep(targetIdx);
    },
    [enterStep]
  );

  const finishWorkoutEarly = useCallback(() => {
    const s = stateRef.current;
    if (s.status !== 'running') return;
    const activeSteps = stepsRef.current;
    let doneSets = 0;
    for (let i = 0; i <= s.stepIndex && i < activeSteps.length; i++) {
      if (activeSteps[i]?.kind === 'work') {
        if (i < s.stepIndex || s.elapsedWork > 1 || s.manualRepsDone > 0) {
          doneSets += 1;
        }
      }
    }
    finalizeSession(Math.max(1, doneSets));
  }, [finalizeSession]);

  const resetWorkout = useCallback(() => {
    const s = stateRef.current;
    s.introRunToken += 1;
    s.waitingForIntro = false;
    s.status = 'idle';
    s.paused = false;
    s.stepIndex = 0;
    s.remaining = 0;
    s.stepTotalDuration = 0;
    s.elapsedWork = 0;
    s.sessionElapsedSec = 0;
    s.sessionLogged = false;
    s.manualRepsDone = 0;
    s.lastRepSpoken = 0;
    s.lastBeepSec = 0;
    audioCoach.cancelSpeech();
    void audioCoach.releaseWakeLock();
    setStatus('idle');
    setPaused(false);
    setIsAnnouncing(false);
    setStepIndex(0);
    setRemaining(0);
    setStepTotalDuration(0);
    setElapsedWork(0);
    setManualRepsDone(0);
  }, []);

  // Re-acquire screen wake lock when returning to foreground while running
  useEffect(() => {
    const handleVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        stateRef.current.status === 'running' &&
        !stateRef.current.paused
      ) {
        void audioCoach.requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      void audioCoach.releaseWakeLock();
    };
  }, []);

  // High-precision animation frame loop
  useEffect(() => {
    let rafId = 0;

    const tick = (now: number) => {
      const s = stateRef.current;
      if (s.status === 'running' && !s.paused) {
        const dt = Math.max(0, (now - s.lastTick) / 1000);
        s.lastTick = now;
        s.sessionElapsedSec += dt;

        // Hold countdown while the coach finishes announcing the exercise
        if (!s.waitingForIntro) {
          const st = stepsRef.current[s.stepIndex];
          if (st && (st.kind === 'rest' || s.countMode === 'auto')) {
            s.remaining -= dt;
            s.elapsedWork += dt;

            if (st.kind === 'work') {
              const tempo = Math.max(1, s.tempoSec || 3);
              const repsTarget = st.reps ?? 8;
              const repNow = Math.min(repsTarget, Math.floor(s.elapsedWork / tempo) + 1);
              if (repNow > s.lastRepSpoken && repNow <= repsTarget) {
                s.lastRepSpoken = repNow;
                audioCoach.beep(660, 0.06);
                audioCoach.speak(String(repNow), s.voiceEnabled, {
                  voiceMode: s.voiceMode,
                  voiceId: s.voiceId,
                });
              }
            } else {
              const ceilSec = Math.ceil(s.remaining);
              if (ceilSec <= 3 && ceilSec >= 1 && ceilSec !== s.lastBeepSec) {
                s.lastBeepSec = ceilSec;
                audioCoach.beep(740, 0.08);
              }
            }

            if (s.remaining <= 0) {
              enterStep(s.stepIndex + 1);
            } else {
              setRemaining(s.remaining);
              setElapsedWork(s.elapsedWork);
            }
          }
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [enterStep]);

  const currentStep =
    status === 'completed' || steps.length === 0
      ? null
      : (steps[stepIndex] ?? steps[0] ?? null);

  const currentRepNumber = (() => {
    if (status !== 'running' || !currentStep || currentStep.kind !== 'work') return 0;
    if (isAnnouncing) return 0;
    const repsTarget = currentStep.reps ?? 8;
    if (countMode === 'manual') return manualRepsDone;
    return Math.min(repsTarget, Math.floor(elapsedWork / Math.max(1, tempoSec)) + 1);
  })();

  const completedWorkSets = (() => {
    if (status === 'completed') {
      return totalWorkSets;
    }
    if (status === 'idle') return 0;
    let count = 0;
    for (let i = 0; i < stepIndex; i++) {
      if (steps[i]?.kind === 'work') count += 1;
    }
    return count;
  })();

  return {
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
    elapsedWork,
    manualRepsDone,
    currentRepNumber,
    countMode,
    tempoSec,
    voiceEnabled,
    voiceMode,
    voiceId,
    completedWorkSets,
    startWorkout,
    togglePause,
    pauseWorkout,
    skipIntro,
    addRep,
    skipStep,
    adjustTime,
    jumpTo,
    finishWorkoutEarly,
    resetWorkout,
    setCountMode,
    setTempoSec,
    setVoiceEnabled,
    setVoiceMode,
    setVoiceId,
  };
}
