import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Activity,
  ChevronLeft,
  LogIn,
  LogOut,
  Play,
  Plus,
  Shuffle,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { CoachSettings } from './components/CoachSettings';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ReadinessPanel, type ReadinessSummary } from './components/ReadinessPanel';
import { TimerStage } from './components/TimerStage';
import { WorkoutHistoryPanel } from './components/WorkoutHistoryPanel';
import { WorkoutPlanList } from './components/WorkoutPlanList';
import { WorkoutRemixModal } from './components/WorkoutRemixModal';
import {
  WORKOUT_CATEGORIES,
  WORKOUT_PROGRAMS,
  buildWorkoutSteps,
  estimateRemainingSeconds,
  formatDurationHebrew,
  type WorkoutCategoryId,
  type WorkoutProgram,
} from './data/workoutPlan';
import { useWorkoutCoach, type CompletedWorkoutSummary } from './hooks/useWorkoutCoach';
import {
  signInWithGoogleForSync,
  signOutFirebase,
  subscribeToAuth,
  testFirestoreConnection,
} from './services/firebase';
import {
  clearAllLocalUserData,
  deleteCloudRemix,
  deleteCloudSession,
  fetchCloudBiometrics,
  fetchCloudExerciseWeights,
  fetchCloudHistory,
  fetchCloudReadinessSettings,
  fetchCloudRemixes,
  getLocalOwnerUid,
  loadLocalBiometrics,
  loadLocalExerciseWeights,
  loadLocalHistory,
  loadLocalReadinessSettings,
  loadLocalRemixes,
  mergeRemixes,
  mergeSessions,
  saveCloudBiometricsList,
  saveCloudExerciseWeight,
  saveCloudReadinessSettings,
  saveCloudRemix,
  saveCloudSession,
  saveLocalBiometrics,
  saveLocalExerciseWeights,
  saveLocalHistory,
  saveLocalReadinessSettings,
  saveLocalRemixes,
  setLocalOwnerUid,
  updateCloudSessionFeedback,
  type UserReadinessSettings,
} from './services/workoutStorage';
import { disconnectSheetsSession } from './services/googleSheetsAuth';
import {
  mergeExerciseWeights,
  normalizeExerciseWeightKey,
  upsertExerciseWeightRecord,
  type ExerciseWeightRecord,
} from './utils/exerciseWeights';
import {
  assessReadiness,
  mergeBiometricRecords,
  type BiometricRecord,
} from './utils/readiness';
import {
  createWorkoutSessionRecord,
  sortSessionsNewestFirst,
  type WorkoutSessionRecord,
} from './utils/workoutHistory';

type ActiveView = 'workouts' | 'history' | 'readiness';

function getSummaryRingColor(tier: ReadinessSummary['tier']): string {
  switch (tier) {
    case 'optimal':
      return '#c8ff2e';
    case 'good':
      return '#64d2ff';
    case 'caution':
      return '#ff9f0a';
    case 'recovery':
      return '#ff375f';
  }
}

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('workouts');
  const [selectedCategoryId, setSelectedCategoryId] = useState<WorkoutCategoryId>('lower');
  const [selectedWorkoutId, setSelectedWorkoutId] = useState<string | null>(
    WORKOUT_PROGRAMS[0]?.id ?? null
  );
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  // Workout History, Saved Remixes & Per-User Biometrics State (localStorage-first + Firestore cloud sync)
  const [workoutHistory, setWorkoutHistory] = useState<WorkoutSessionRecord[]>(() =>
    loadLocalHistory()
  );
  const [remixedWorkouts, setRemixedWorkouts] = useState<WorkoutProgram[]>(() =>
    loadLocalRemixes()
  );
  const [biometricRecords, setBiometricRecords] = useState<BiometricRecord[]>(() =>
    loadLocalBiometrics()
  );
  const [readinessSettings, setReadinessSettings] = useState<UserReadinessSettings>(() =>
    loadLocalReadinessSettings()
  );
  const [exerciseWeights, setExerciseWeights] = useState<Record<string, ExerciseWeightRecord>>(
    () => loadLocalExerciseWeights()
  );
  const exerciseWeightsRef = useRef<Record<string, ExerciseWeightRecord>>(exerciseWeights);
  exerciseWeightsRef.current = exerciseWeights;
  const [sessionBaselineWeights, setSessionBaselineWeights] = useState<
    Record<string, ExerciseWeightRecord>
  >(() => loadLocalExerciseWeights());
  const [sessionRepOverrides, setSessionRepOverrides] = useState<Record<string, number>>({});
  const loggedWeightKeysThisSessionRef = useRef<Set<string>>(new Set());
  const [lastSavedSessionId, setLastSavedSessionId] = useState<string | null>(null);
  const [remixModalSource, setRemixModalSource] = useState<WorkoutProgram | null>(null);

  // Firebase Auth & Cloud Sync State
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);

  const readinessSummary: ReadinessSummary | null = useMemo(() => {
    if (biometricRecords.length === 0) return null;
    const latest = assessReadiness(biometricRecords[biometricRecords.length - 1]);
    return {
      score: latest.score,
      tier: latest.tier,
      tierLabel: latest.tierLabel,
      date: latest.record.date,
    };
  }, [biometricRecords]);

  // Validate Firestore connectivity once on boot and sync per-user history, remixes, biometrics & settings
  useEffect(() => {
    void testFirestoreConnection();

    let activeSyncRun = 0;

    const unsubscribe = subscribeToAuth((user) => {
      setCloudUser(user);
      if (!user || !user.uid || user.emailVerified === false) return;

      const runId = ++activeSyncRun;
      const syncFromCloud = async () => {
        setIsSyncingCloud(true);
        try {
          const previousOwnerUid = getLocalOwnerUid();
          const isDifferentAccount =
            Boolean(previousOwnerUid) && previousOwnerUid !== user.uid;

          if (isDifferentAccount) {
            // Never mix or upload a previous user's local records into a different signed-in account
            clearAllLocalUserData();
          }

          const idToken = await user.getIdToken();
          const [
            remoteHistory,
            remoteRemixes,
            remoteBiometrics,
            remoteSettings,
            remoteWeights,
            watchRes,
          ] = await Promise.all([
            fetchCloudHistory(user.uid),
            fetchCloudRemixes(user.uid),
            fetchCloudBiometrics(user.uid),
            fetchCloudReadinessSettings(user.uid),
            fetchCloudExerciseWeights(user.uid),
            fetch('/api/apple-health', {
              headers: { Authorization: `Bearer ${idToken}` },
            })
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null),
          ]);
          if (runId !== activeSyncRun) return;

          setLocalOwnerUid(user.uid);

          setWorkoutHistory((prev) => {
            const baseLocal = isDifferentAccount ? [] : prev;
            const merged = mergeSessions(baseLocal, remoteHistory);
            saveLocalHistory(merged);
            const remoteIds = new Set(remoteHistory.map((r) => r.id));
            baseLocal
              .filter((localItem) => !remoteIds.has(localItem.id))
              .slice(0, 15)
              .forEach((localItem) => {
                void saveCloudSession(localItem).catch(() => {});
              });
            return merged;
          });

          setRemixedWorkouts((prev) => {
            const baseLocal = isDifferentAccount ? [] : prev;
            const merged = mergeRemixes(baseLocal, remoteRemixes);
            saveLocalRemixes(merged);
            const remoteIds = new Set(remoteRemixes.map((r) => r.id));
            baseLocal
              .filter((localItem) => !remoteIds.has(localItem.id))
              .slice(0, 10)
              .forEach((localItem) => {
                void saveCloudRemix(localItem).catch(() => {});
              });
            return merged;
          });

          const watchRecords: BiometricRecord[] = Array.isArray(watchRes?.records)
            ? (watchRes.records as BiometricRecord[]).map((r) => ({
                ...r,
                source: 'apple_watch',
              }))
            : [];

          setBiometricRecords((prev) => {
            const baseLocal = isDifferentAccount ? [] : prev;
            const withRemote = mergeBiometricRecords(baseLocal, remoteBiometrics);
            const merged = mergeBiometricRecords(withRemote, watchRecords);
            saveLocalBiometrics(merged);

            // Persist any watch inbox or same-user/guest local-only records to user's private Firestore
            const remoteDates = new Set(remoteBiometrics.map((r) => r.date));
            const toUpload = merged.filter(
              (r) =>
                !remoteDates.has(r.date) ||
                watchRecords.some((w) => w.date === r.date)
            );
            if (toUpload.length > 0) {
              void saveCloudBiometricsList(toUpload).catch(() => {});
            }
            return merged;
          });

          setReadinessSettings((prev) => {
            const baseLocal = isDifferentAccount ? {} : prev;
            const mergedSettings: UserReadinessSettings = {
              ...baseLocal,
              ...(remoteSettings ?? {}),
              appleWatchEnabled:
                remoteSettings?.appleWatchEnabled ||
                baseLocal.appleWatchEnabled ||
                watchRecords.length > 0,
            };
            saveLocalReadinessSettings(mergedSettings);
            return mergedSettings;
          });

          setExerciseWeights((prev) => {
            const baseLocal = isDifferentAccount ? {} : prev;
            const merged = mergeExerciseWeights(baseLocal, remoteWeights);
            saveLocalExerciseWeights(merged);

            // Upload any guest/same-user local-only or newer weights to user's private Firestore
            Object.values(baseLocal)
              .filter((localRec) => {
                const remoteRec = remoteWeights[localRec.exerciseKey];
                return !remoteRec || (localRec.lastLoggedAt || '') > (remoteRec.lastLoggedAt || '');
              })
              .slice(0, 30)
              .forEach((rec) => {
                void saveCloudExerciseWeight(rec).catch(() => {});
              });

            setSessionBaselineWeights((prevBaseline) => {
              const nextBaseline = isDifferentAccount ? {} : { ...prevBaseline };
              for (const [key, rec] of Object.entries(merged)) {
                if (!loggedWeightKeysThisSessionRef.current.has(key)) {
                  nextBaseline[key] = rec;
                }
              }
              return nextBaseline;
            });

            return merged;
          });
        } catch (err) {
          console.error('Cloud sync failed:', err);
        } finally {
          if (runId === activeSyncRun) setIsSyncingCloud(false);
        }
      };

      void syncFromCloud();
    });

    return () => {
      activeSyncRun += 1;
      unsubscribe();
    };
  }, []);

  const handleMergeBiometrics = useCallback(
    (incoming: BiometricRecord[], settingsPatch?: Partial<UserReadinessSettings>) => {
      setBiometricRecords((prev) => {
        const merged = mergeBiometricRecords(prev, incoming);
        saveLocalBiometrics(merged);
        return merged;
      });
      void saveCloudBiometricsList(incoming).catch(() => {});

      if (settingsPatch) {
        setReadinessSettings((prev) => {
          const next: UserReadinessSettings = { ...prev, ...settingsPatch };
          saveLocalReadinessSettings(next);
          return next;
        });
        void saveCloudReadinessSettings(settingsPatch).catch(() => {});
      }
    },
    []
  );

  const allPrograms = useMemo(
    () => [...WORKOUT_PROGRAMS, ...remixedWorkouts],
    [remixedWorkouts]
  );

  const selectedCategory = useMemo(
    () =>
      WORKOUT_CATEGORIES.find((c) => c.id === selectedCategoryId) ?? WORKOUT_CATEGORIES[0],
    [selectedCategoryId]
  );

  const categoryWorkouts = useMemo(
    () => allPrograms.filter((w) => w.categoryId === selectedCategoryId),
    [allPrograms, selectedCategoryId]
  );

  const activeWorkout = useMemo(() => {
    if (categoryWorkouts.length === 0) return null;
    return (
      categoryWorkouts.find((w) => w.id === selectedWorkoutId) ?? categoryWorkouts[0]
    );
  }, [categoryWorkouts, selectedWorkoutId]);

  const handleSelectCategory = (categoryId: WorkoutCategoryId) => {
    setSelectedCategoryId(categoryId);
    const list = allPrograms.filter((w) => w.categoryId === categoryId);
    setSelectedWorkoutId(list[0]?.id ?? null);
  };

  // Persist new session to both localStorage and Firestore (if signed in)
  const persistNewSession = useCallback((record: WorkoutSessionRecord) => {
    setWorkoutHistory((prev) => {
      const next = sortSessionsNewestFirst([record, ...prev.filter((s) => s.id !== record.id)]);
      saveLocalHistory(next);
      return next;
    });
    void saveCloudSession(record).catch(() => {});
  }, []);

  const handleSaveExerciseWeight = useCallback(
    (exerciseName: string, weightKg: number, reps: number) => {
      const key = normalizeExerciseWeightKey(exerciseName);
      const alreadyLoggedThisSession = loggedWeightKeysThisSessionRef.current.has(key);
      loggedWeightKeysThisSessionRef.current.add(key);

      const existing = exerciseWeightsRef.current[key];
      const updated = upsertExerciseWeightRecord({
        existing,
        exerciseName,
        weightKg,
        reps,
        incrementSessionCount: Boolean(existing) && !alreadyLoggedThisSession,
      });

      setExerciseWeights((prev) => {
        const next = { ...prev, [key]: updated };
        exerciseWeightsRef.current = next;
        saveLocalExerciseWeights(next);
        return next;
      });

      void saveCloudExerciseWeight(updated).catch(() => {});
    },
    []
  );

  const handleApplyOverloadSuggestion = useCallback(
    (exerciseName: string, suggestedWeightKg: number, suggestedReps: number) => {
      const key = normalizeExerciseWeightKey(exerciseName);
      setSessionRepOverrides((prev) => ({ ...prev, [key]: suggestedReps }));
      handleSaveExerciseWeight(exerciseName, suggestedWeightKg, suggestedReps);
    },
    [handleSaveExerciseWeight]
  );

  const handleClearRepOverride = useCallback((exerciseName: string) => {
    const key = normalizeExerciseWeightKey(exerciseName);
    setSessionRepOverrides((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  // Reset session-scoped rep overrides whenever switching active workout
  useEffect(() => {
    setSessionRepOverrides({});
  }, [activeWorkout?.id]);

  const handleWorkoutCompleted = useCallback(
    (summary: CompletedWorkoutSummary) => {
      const record = createWorkoutSessionRecord({
        workout: summary.workout,
        durationSec: summary.durationSec,
        completedSets: summary.completedSets,
        totalReps: summary.totalReps,
      });
      setLastSavedSessionId(record.id);
      persistNewSession(record);

      // Promote weights logged in this completed workout into baseline for the next workout
      loggedWeightKeysThisSessionRef.current.clear();
      setExerciseWeights((latest) => {
        setSessionBaselineWeights({ ...latest });
        return latest;
      });
      setSessionRepOverrides({});
    },
    [persistNewSession]
  );

  const coach = useWorkoutCoach(activeWorkout, handleWorkoutCompleted, {
    sessionRepOverrides,
    sessionBaselineWeights,
  });

  const handleUpdateSessionFeedback = useCallback(
    (sessionId: string, updates: { notes?: string; effortRating?: number }) => {
      setWorkoutHistory((prev) => {
        const next = prev.map((s) => {
          if (s.id !== sessionId) return s;
          return {
            ...s,
            notes:
              typeof updates.notes === 'string'
                ? updates.notes.trim().slice(0, 500) || undefined
                : s.notes,
            effortRating:
              typeof updates.effortRating === 'number'
                ? updates.effortRating
                : s.effortRating,
          };
        });
        saveLocalHistory(next);
        return next;
      });
      void updateCloudSessionFeedback(sessionId, updates).catch(() => {});
    },
    []
  );

  const handleDeleteSession = useCallback((sessionId: string) => {
    setWorkoutHistory((prev) => {
      const next = prev.filter((s) => s.id !== sessionId);
      saveLocalHistory(next);
      return next;
    });
    setLastSavedSessionId((prev) => (prev === sessionId ? null : prev));
    void deleteCloudSession(sessionId).catch(() => {});
  }, []);

  const handleSaveAndUseRemix = useCallback((remixed: WorkoutProgram) => {
    setRemixedWorkouts((prev) => {
      const next = [...prev.filter((r) => r.id !== remixed.id), remixed];
      saveLocalRemixes(next);
      return next;
    });
    void saveCloudRemix(remixed).catch(() => {});

    setSelectedCategoryId(remixed.categoryId);
    setSelectedWorkoutId(remixed.id);
    setRemixModalSource(null);
    setActiveView('workouts');

    setTimeout(() => {
      const playerEl = document.getElementById('workout-player');
      if (playerEl) {
        playerEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 80);
  }, []);

  const handleDeleteRemix = useCallback(
    (remixId: string) => {
      setRemixedWorkouts((prev) => {
        const next = prev.filter((r) => r.id !== remixId);
        saveLocalRemixes(next);
        return next;
      });
      if (selectedWorkoutId === remixId) {
        const fallback = WORKOUT_PROGRAMS.find((w) => w.categoryId === selectedCategoryId);
        setSelectedWorkoutId(fallback?.id ?? null);
      }
      void deleteCloudRemix(remixId).catch(() => {});
    },
    [selectedCategoryId, selectedWorkoutId]
  );

  const resolveProgramForSession = useCallback(
    (session: WorkoutSessionRecord): WorkoutProgram | null => {
      const exact = allPrograms.find((p) => p.id === session.workoutId);
      if (exact) return exact;
      const byCategory = allPrograms.find((p) => p.categoryId === session.categoryId);
      return byCategory ?? allPrograms[0] ?? null;
    },
    [allPrograms]
  );

  const handleRunWorkoutAgain = useCallback(
    (session: WorkoutSessionRecord) => {
      const target = resolveProgramForSession(session);
      if (target) {
        setSelectedCategoryId(target.categoryId);
        setSelectedWorkoutId(target.id);
      }
      setActiveView('workouts');
      setTimeout(() => {
        const playerEl = document.getElementById('workout-player');
        if (playerEl) {
          playerEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 60);
    },
    [resolveProgramForSession]
  );

  const handleRemixFromSession = useCallback(
    (session: WorkoutSessionRecord) => {
      const target = resolveProgramForSession(session);
      if (target) {
        setRemixModalSource(target);
      }
    },
    [resolveProgramForSession]
  );

  const handleSignInCloud = useCallback(async () => {
    setIsSyncingCloud(true);
    try {
      await signInWithGoogleForSync();
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        console.error('Google sign-in failed:', err);
      }
    } finally {
      setIsSyncingCloud(false);
    }
  }, []);

  const handleSignOutCloud = useCallback(async () => {
    disconnectSheetsSession();
    try {
      await signOutFirebase();
    } catch (err) {
      console.error('Sign-out error:', err);
    }
    clearAllLocalUserData();
    setCloudUser(null);
    setWorkoutHistory([]);
    setRemixedWorkouts([]);
    setBiometricRecords([]);
    setReadinessSettings({});
    setExerciseWeights({});
    setSessionBaselineWeights({});
    setSessionRepOverrides({});
    loggedWeightKeysThisSessionRef.current.clear();
    setLastSavedSessionId(null);
    setSelectedWorkoutId(WORKOUT_PROGRAMS[0]?.id ?? null);
  }, []);

  const estimatedWorkoutDuration = useMemo(() => {
    if (!activeWorkout) return '';
    const steps = buildWorkoutSteps(activeWorkout.sets);
    const secs = estimateRemainingSeconds(steps, 0, 0, coach.tempoSec, false);
    return formatDurationHebrew(secs);
  }, [activeWorkout, coach.tempoSec]);

  const handleHeroStart = () => {
    if (!activeWorkout) return;
    if (coach.status !== 'running') {
      coach.startWorkout();
    }
    const playerEl = document.getElementById('workout-player');
    if (playerEl) {
      playerEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  // Desktop keyboard shortcuts when on workouts view
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (activeView !== 'workouts' || !activeWorkout || remixModalSource) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'TEXTAREA')
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        if (coach.status === 'running') {
          coach.togglePause();
        } else {
          coach.startWorkout();
        }
      } else if (e.key === '+' || e.key === '=' || e.code === 'ArrowUp') {
        if (coach.status === 'running' && coach.currentStep?.kind === 'work') {
          e.preventDefault();
          coach.addRep();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeView, activeWorkout, coach, remixModalSource]);

  return (
    <div dir="rtl" className="min-h-dvh bg-black text-white flex flex-col">
      {/* Clean 3-Zone Apple Fitness+ Top Navigation Bar */}
      <header className="sticky top-0 z-40 h-16 bg-black/80 backdrop-blur-2xl border-b border-white/[0.08]">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4 sm:gap-6">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveView('workouts')}
            dir="ltr"
            className="text-base sm:text-xl font-black tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer inline-flex items-baseline gap-1.5"
          >
            <span>Jazzy</span>
            <span className="text-[#c8ff2e]">Training</span>
          </button>

          {/* Zone 2: Clean Single-Line Text Navigation Links */}
          <nav aria-label="ניווט ראשי" className="flex items-center gap-4 sm:gap-8">
            <button
              type="button"
              onClick={() => setActiveView('workouts')}
              aria-current={activeView === 'workouts' ? 'page' : undefined}
              className={`relative min-h-[44px] text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeView === 'workouts'
                  ? 'text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              אימונים
              {activeView === 'workouts' && (
                <span className="absolute inset-x-0 -bottom-[10px] h-[2px] bg-[#c8ff2e] rounded-full" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveView('history')}
              aria-current={activeView === 'history' ? 'page' : undefined}
              className={`relative min-h-[44px] text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeView === 'history'
                  ? 'text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              היסטוריה
              {activeView === 'history' && (
                <span className="absolute inset-x-0 -bottom-[10px] h-[2px] bg-[#c8ff2e] rounded-full" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveView('readiness')}
              aria-current={activeView === 'readiness' ? 'page' : undefined}
              className={`relative min-h-[44px] text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeView === 'readiness'
                  ? 'text-white'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              מוכנות
              {activeView === 'readiness' && (
                <span className="absolute inset-x-0 -bottom-[10px] h-[2px] bg-[#c8ff2e] rounded-full" />
              )}
            </button>
          </nav>

          {/* Zone 3: Compact Actions (PWA Install + Cloud Account + Audio Toggle) */}
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton />

            {cloudUser ? (
              <button
                type="button"
                onClick={() => void handleSignOutCloud()}
                title={`מחובר: ${cloudUser.email ?? ''} (לחץ להתנתקות)`}
                aria-label="התנתק מחשבון Google"
                className="min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-bold text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e]"
              >
                <span className="w-5 h-5 rounded-full bg-[#c8ff2e] text-black text-[11px] font-black flex items-center justify-center shrink-0">
                  {(cloudUser.displayName || cloudUser.email || 'U').slice(0, 1).toUpperCase()}
                </span>
                <span className="hidden lg:inline max-w-[110px] truncate">
                  {cloudUser.displayName?.split(' ')[0] || 'מסונכרן'}
                </span>
                <LogOut className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignInCloud()}
                disabled={isSyncingCloud}
                aria-label="התחבר עם Google לסנכרון ענן"
                className="min-h-[40px] px-3 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] disabled:opacity-50 text-xs font-bold text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e]"
              >
                <LogIn className="w-3.5 h-3.5 text-[#c8ff2e] shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">התחבר</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => coach.setVoiceEnabled(!coach.voiceEnabled)}
              aria-label={
                coach.voiceEnabled ? 'השתק קריינות (ביפים בלבד)' : 'הפעל קריינות בעברית'
              }
              className="min-h-[40px] px-2.5 sm:px-3.5 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs sm:text-sm font-semibold text-white flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e]"
            >
              {coach.voiceEnabled ? (
                <>
                  <Volume2 className="w-4 h-4 text-[#c8ff2e] shrink-0" aria-hidden="true" />
                  <span className="hidden md:inline">קריינות פעילה</span>
                </>
              ) : (
                <>
                  <VolumeX className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />
                  <span className="hidden md:inline">ביפים בלבד</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Studio Canvas */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {activeView === 'readiness' ? (
          <ReadinessPanel
            records={biometricRecords}
            settings={readinessSettings}
            cloudUser={cloudUser}
            onSignInCloud={handleSignInCloud}
            onMergeRecords={handleMergeBiometrics}
            onBackToWorkouts={() => setActiveView('workouts')}
          />
        ) : activeView === 'history' ? (
          <WorkoutHistoryPanel
            sessions={workoutHistory}
            availablePrograms={allPrograms}
            cloudUser={cloudUser}
            isSyncingCloud={isSyncingCloud}
            onSignInCloud={handleSignInCloud}
            onSignOutCloud={handleSignOutCloud}
            onAddManualSession={persistNewSession}
            onUpdateSessionFeedback={handleUpdateSessionFeedback}
            onDeleteSession={handleDeleteSession}
            onRunWorkoutAgain={handleRunWorkoutAgain}
            onRemixFromSession={handleRemixFromSession}
            onBackToWorkouts={() => setActiveView('workouts')}
          />
        ) : (
          <div className="space-y-8 sm:space-y-10">
            {/* Editorial Nike Training Club / Apple Fitness+ Hero Feature */}
            <section
              aria-label="אימון נבחר"
              className="relative overflow-hidden rounded-[32px] border border-white/[0.09] bg-[#0e0f12] min-h-[300px] sm:min-h-[360px] flex items-end"
            >
              {/* Full-Bleed Studio Photograph with Resilient Fallback */}
              {!failedImages[selectedCategory.id] ? (
                <img
                  src={selectedCategory.imageUrl}
                  alt={selectedCategory.name}
                  referrerPolicy="no-referrer"
                  onError={() =>
                    setFailedImages((prev) => ({ ...prev, [selectedCategory.id]: true }))
                  }
                  className="absolute inset-0 w-full h-full object-cover object-center"
                />
              ) : (
                <div className="absolute inset-0 bg-gradient-to-br from-zinc-900 via-black to-zinc-950" />
              )}

              {/* Measured Editorial Contrast Scrim (RTL-aware: dark right side for crisp text) */}
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-l from-black via-black/75 to-black/20"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent"
              />

              {/* Hero Content */}
              <div className="relative z-10 w-full p-6 sm:p-10 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
                <div className="max-w-2xl">
                  {/* Quiet Unboxed Studio Metadata */}
                  <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-semibold text-zinc-300">
                    <span className="text-[#c8ff2e] font-bold">{selectedCategory.name}</span>
                    {activeWorkout?.isRemix && (
                      <>
                        <span aria-hidden="true" className="text-zinc-600">
                          ·
                        </span>
                        <span className="text-white font-bold">רמיקס</span>
                      </>
                    )}
                    {activeWorkout && (
                      <>
                        <span aria-hidden="true" className="text-zinc-600">
                          ·
                        </span>
                        <span>{activeWorkout.exerciseCount} תרגילים</span>
                        <span aria-hidden="true" className="text-zinc-600">
                          ·
                        </span>
                        <span className="font-mono tabular-nums">
                          {activeWorkout.sets.length} סטים
                        </span>
                        <span aria-hidden="true" className="text-zinc-600">
                          ·
                        </span>
                        <span>כ-{estimatedWorkoutDuration}</span>
                      </>
                    )}
                  </div>

                  <h1 className="mt-2.5 text-3xl sm:text-5xl font-black text-white tracking-tight leading-[1.08] [text-wrap:balance]">
                    {activeWorkout ? activeWorkout.title : selectedCategory.name}
                  </h1>

                  <p className="mt-3 text-sm sm:text-base text-zinc-300 leading-relaxed max-w-lg">
                    {activeWorkout
                      ? activeWorkout.isRemix && activeWorkout.remixRationale
                        ? activeWorkout.remixRationale
                        : 'מאמן קולי מלא בעברית עם ספירת חזרות, טיימר מנוחה מדויק והחלפות צד.'
                      : `${selectedCategory.description}. בקרוב יתווספו אימונים חדשים לקטגוריה זו.`}
                  </p>

                  {/* Primary Action CTA + Remix Trigger + Compact Readiness Ring Trigger */}
                  <div className="mt-6 flex flex-wrap items-center gap-3">
                    {activeWorkout ? (
                      <>
                        <button
                          type="button"
                          onClick={handleHeroStart}
                          className="min-h-[52px] px-7 py-3 rounded-full bg-[#c8ff2e] hover:bg-[#d7ff62] active:scale-[0.98] text-black text-sm sm:text-base font-extrabold flex items-center gap-2 transition-all duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e] focus-visible:ring-offset-2 focus-visible:ring-offset-black"
                        >
                          <Play className="w-4 h-4 fill-current shrink-0" aria-hidden="true" />
                          <span>
                            {coach.status === 'running' ? 'עבור לאימון הפעיל' : 'התחל אימון'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setRemixModalSource(activeWorkout)}
                          className="min-h-[52px] px-5 py-3 rounded-full bg-white/[0.12] hover:bg-white/[0.19] backdrop-blur-xl border border-white/[0.15] active:scale-[0.98] text-white text-sm sm:text-base font-bold flex items-center gap-2 transition-all duration-150 cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e]"
                        >
                          <Shuffle className="w-4 h-4 text-[#c8ff2e] shrink-0" aria-hidden="true" />
                          <span>רמיקס לאימון</span>
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSelectCategory('lower')}
                        className="min-h-[52px] px-7 py-3 rounded-full bg-[#c8ff2e] hover:bg-[#d7ff62] active:scale-[0.98] text-black text-sm sm:text-base font-extrabold flex items-center gap-2 transition-all duration-150 cursor-pointer whitespace-nowrap"
                      >
                        <span>עבור לאימון פלג גוף תחתון</span>
                      </button>
                    )}

                    {/* Sleek Glass Readiness Summary Ring Button */}
                    <button
                      type="button"
                      onClick={() => setActiveView('readiness')}
                      className="min-h-[52px] px-4 py-2 rounded-full bg-white/[0.10] hover:bg-white/[0.16] backdrop-blur-xl border border-white/[0.12] text-white flex items-center gap-3 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    >
                      {readinessSummary ? (
                        <div className="relative w-8 h-8 flex items-center justify-center shrink-0">
                          <svg
                            width="32"
                            height="32"
                            viewBox="0 0 32 32"
                            className="-rotate-90"
                            aria-hidden="true"
                          >
                            <circle
                              cx="16"
                              cy="16"
                              r="13"
                              fill="none"
                              stroke="rgba(255,255,255,0.16)"
                              strokeWidth="3"
                            />
                            <circle
                              cx="16"
                              cy="16"
                              r="13"
                              fill="none"
                              stroke={getSummaryRingColor(readinessSummary.tier)}
                              strokeWidth="3"
                              strokeLinecap="round"
                              strokeDasharray={2 * Math.PI * 13}
                              strokeDashoffset={
                                2 * Math.PI * 13 * (1 - readinessSummary.score / 100)
                              }
                            />
                          </svg>
                          <span className="absolute font-mono tabular-nums text-[10px] font-black text-white">
                            {readinessSummary.score}
                          </span>
                        </div>
                      ) : (
                        <Activity className="w-4 h-4 text-[#c8ff2e]" aria-hidden="true" />
                      )}

                      <div className="text-right leading-tight">
                        <div className="text-[11px] text-zinc-300 font-medium">
                          מוכנות היום
                        </div>
                        <div className="text-xs font-bold text-white">
                          {readinessSummary ? readinessSummary.tierLabel : 'צפה במדד'}
                        </div>
                      </div>
                      <ChevronLeft className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* Editorial Category Visual Rail (Apple Fitness+ / NTC Browse Cards) */}
            <section aria-label="קטגוריות אימון" className="space-y-4">
              <div className="flex items-baseline justify-between gap-4">
                <h2 className="text-lg sm:text-xl font-black text-white tracking-tight">
                  קטגוריות אימון
                </h2>
                <span className="text-xs text-zinc-400">בחר תוכנית אימון</span>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
                {WORKOUT_CATEGORIES.map((category) => {
                  const count = allPrograms.filter((w) => w.categoryId === category.id).length;
                  const isSelected = category.id === selectedCategoryId;

                  return (
                    <button
                      key={category.id}
                      type="button"
                      onClick={() => handleSelectCategory(category.id)}
                      aria-pressed={isSelected}
                      className={`group relative overflow-hidden rounded-[22px] aspect-[4/3] text-right flex flex-col justify-end p-4 sm:p-5 bg-[#111216] transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e] ${
                        isSelected
                          ? 'ring-2 ring-[#c8ff2e]'
                          : 'border border-white/[0.08] hover:border-white/25'
                      }`}
                    >
                      {!failedImages[category.id] ? (
                        <img
                          src={category.imageUrl}
                          alt={category.name}
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [category.id]: true }))
                          }
                          className="absolute inset-0 w-full h-full object-cover object-center transition-transform duration-500 ease-out group-hover:scale-105"
                        />
                      ) : (
                        <div className="absolute inset-0 bg-gradient-to-br from-zinc-900 to-black" />
                      )}

                      <div
                        aria-hidden="true"
                        className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/45 to-black/10"
                      />

                      <div className="relative z-10">
                        <div className="text-base sm:text-lg font-black text-white leading-tight">
                          {category.name}
                        </div>
                        <div className="mt-1 text-xs font-medium text-zinc-300">
                          {count > 0
                            ? count === 1
                              ? 'אימון 1 זמין'
                              : `${count} אימונים זמינים`
                            : 'בקרוב'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Category Workout Library Strip (grows as you remix workouts in this category) */}
            {categoryWorkouts.length > 0 && (
              <section
                aria-label="אימונים בקטגוריה"
                className="space-y-3"
              >
                <div className="flex items-baseline justify-between gap-4">
                  <div className="flex items-baseline gap-2">
                    <h2 className="text-sm sm:text-base font-extrabold text-white">
                      אימונים ב{selectedCategory.name}
                    </h2>
                    <span className="font-mono tabular-nums text-xs font-bold text-[#c8ff2e]">
                      ({categoryWorkouts.length})
                    </span>
                  </div>
                  <span className="text-xs text-zinc-500">
                    כל רמיקס מוסיף אימון חדש לקטגוריה
                  </span>
                </div>

                <div
                  role="group"
                  aria-label="בחירת אימון בקטגוריה"
                  className="flex flex-wrap items-center gap-2.5"
                >
                  {categoryWorkouts.map((program) => {
                    const isSelected = program.id === activeWorkout?.id;
                    return (
                      <div key={program.id} className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setSelectedWorkoutId(program.id)}
                          aria-pressed={isSelected}
                          className={`min-h-[44px] px-5 py-2 rounded-full text-sm font-bold transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-2 ${
                            isSelected
                              ? 'bg-[#c8ff2e] text-black'
                              : 'bg-white/[0.07] text-zinc-300 hover:bg-white/[0.13] hover:text-white'
                          }`}
                        >
                          {program.isRemix && (
                            <Shuffle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          )}
                          <span className="truncate max-w-[260px]">{program.title}</span>
                        </button>

                        {program.isRemix && (
                          <button
                            type="button"
                            onClick={() => handleDeleteRemix(program.id)}
                            aria-label={`מחק רמיקס ${program.title}`}
                            className="min-h-[40px] min-w-[40px] rounded-full bg-white/[0.05] hover:bg-[#ff375f]/20 text-zinc-400 hover:text-[#ff375f] flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    );
                  })}

                  {activeWorkout && (
                    <button
                      type="button"
                      onClick={() => setRemixModalSource(activeWorkout)}
                      className="min-h-[44px] px-4 py-2 rounded-full border border-dashed border-white/20 hover:border-[#c8ff2e]/70 bg-white/[0.03] hover:bg-[#c8ff2e]/10 text-zinc-200 hover:text-[#c8ff2e] text-sm font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>הוסף אימון (רמיקס)</span>
                    </button>
                  )}
                </div>
              </section>
            )}

            {/* Active Studio Workout Stage + Breakdown */}
            {activeWorkout && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-7 flex flex-col gap-6">
                  <TimerStage
                    coach={coach}
                    exerciseWeights={exerciseWeights}
                    sessionBaselineWeights={sessionBaselineWeights}
                    sessionRepOverrides={sessionRepOverrides}
                    onSaveExerciseWeight={handleSaveExerciseWeight}
                    onApplyOverloadSuggestion={handleApplyOverloadSuggestion}
                    onClearRepOverride={handleClearRepOverride}
                    lastSavedSessionId={lastSavedSessionId}
                    onUpdateSessionFeedback={handleUpdateSessionFeedback}
                    onOpenHistory={() => setActiveView('history')}
                  />
                  <CoachSettings coach={coach} />
                </div>

                <div className="lg:col-span-5">
                  <WorkoutPlanList
                    coach={coach}
                    exerciseWeights={exerciseWeights}
                    sessionBaselineWeights={sessionBaselineWeights}
                    onOpenRemix={() => setRemixModalSource(activeWorkout)}
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </main>

      {/* Workout Remix Modal */}
      <WorkoutRemixModal
        sourceWorkout={remixModalSource}
        categoryWorkouts={
          remixModalSource
            ? allPrograms.filter((w) => w.categoryId === remixModalSource.categoryId)
            : []
        }
        cloudUser={cloudUser}
        onSignInCloud={handleSignInCloud}
        onClose={() => setRemixModalSource(null)}
        onSaveAndUse={handleSaveAndUseRemix}
      />

      {/* Offline PWA Connectivity Indicator */}
      <OfflineIndicator />
    </div>
  );
}
