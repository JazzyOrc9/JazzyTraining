import { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowRight,
  Calendar,
  Cloud,
  CloudOff,
  Flame,
  LogOut,
  Pencil,
  Play,
  Plus,
  Shuffle,
  Trash2,
  Trophy,
} from 'lucide-react';
import {
  WORKOUT_CATEGORIES,
  type WorkoutCategoryId,
  type WorkoutProgram,
} from '../data/workoutPlan';
import {
  computeDailyActivityStrip,
  computeHistoryStats,
  createWorkoutSessionRecord,
  filterWorkoutHistory,
  formatSessionDateHebrew,
  formatSessionDurationHebrew,
  getEffortLabelHebrew,
  type WorkoutSessionRecord,
} from '../utils/workoutHistory';

interface WorkoutHistoryPanelProps {
  sessions: WorkoutSessionRecord[];
  availablePrograms: WorkoutProgram[];
  cloudUser: User | null;
  isSyncingCloud: boolean;
  onSignInCloud: () => Promise<void>;
  onSignOutCloud: () => Promise<void>;
  onAddManualSession: (record: WorkoutSessionRecord) => void;
  onUpdateSessionFeedback: (
    sessionId: string,
    updates: { notes?: string; effortRating?: number }
  ) => void;
  onDeleteSession: (sessionId: string) => void;
  onRunWorkoutAgain: (session: WorkoutSessionRecord) => void;
  onRemixFromSession: (session: WorkoutSessionRecord) => void;
  onBackToWorkouts: () => void;
}

type HistoryFilter = WorkoutCategoryId | 'all' | 'remix';

export function WorkoutHistoryPanel({
  sessions,
  availablePrograms,
  cloudUser,
  isSyncingCloud,
  onSignInCloud,
  onSignOutCloud,
  onAddManualSession,
  onUpdateSessionFeedback,
  onDeleteSession,
  onRunWorkoutAgain,
  onRemixFromSession,
  onBackToWorkouts,
}: WorkoutHistoryPanelProps) {
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualProgramId, setManualProgramId] = useState<string>(
    availablePrograms[0]?.id ?? ''
  );
  const [manualDurationMin, setManualDurationMin] = useState<number>(35);
  const [manualEffort, setManualEffort] = useState<number>(4);
  const [manualNotes, setManualNotes] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editNotes, setEditNotes] = useState('');
  const [editEffort, setEditEffort] = useState<number>(4);

  const stats = useMemo(() => computeHistoryStats(sessions), [sessions]);
  const activityStrip = useMemo(() => computeDailyActivityStrip(sessions, 14), [sessions]);
  const filteredSessions = useMemo(
    () => filterWorkoutHistory(sessions, filter),
    [sessions, filter]
  );

  const categoryNameMap = useMemo(() => {
    const map = new Map<WorkoutCategoryId, string>();
    for (const c of WORKOUT_CATEGORIES) {
      map.set(c.id, c.name);
    }
    return map;
  }, []);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const program =
      availablePrograms.find((p) => p.id === manualProgramId) ?? availablePrograms[0];
    if (!program) return;

    const record = createWorkoutSessionRecord({
      workout: program,
      durationSec: Math.max(5, Math.min(240, manualDurationMin || 30)) * 60,
      completedSets: program.sets.length,
      effortRating: manualEffort,
      notes: manualNotes,
    });
    onAddManualSession(record);
    setManualNotes('');
    setShowManualForm(false);
  };

  const startEditing = (session: WorkoutSessionRecord) => {
    setEditingId(session.id);
    setEditNotes(session.notes ?? '');
    setEditEffort(session.effortRating ?? 4);
  };

  const saveEdit = (sessionId: string) => {
    onUpdateSessionFeedback(sessionId, {
      notes: editNotes,
      effortRating: editEffort,
    });
    setEditingId(null);
  };

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBackToWorkouts}
            className="text-xs font-bold text-zinc-400 hover:text-white inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            <span>חזרה לאימונים</span>
          </button>
          <h1 className="text-2xl sm:text-4xl font-black text-white tracking-tight">
            היסטוריית אימונים
          </h1>
          <p className="text-sm text-zinc-400">
            מעקב מלא אחר אימונים שהושלמו, דירוג מאמץ וגישה מהירה לרמיקסים.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {cloudUser ? (
            <div className="min-h-[44px] px-4 py-2 rounded-full bg-white/[0.06] border border-white/[0.1] flex items-center gap-2.5 text-xs">
              <Cloud className="w-4 h-4 text-[#c8ff2e] shrink-0" aria-hidden="true" />
              <span className="text-zinc-200 font-semibold max-w-[160px] truncate">
                {cloudUser.email ?? 'מסונכרן לענן'}
              </span>
              <button
                type="button"
                onClick={() => void onSignOutCloud()}
                aria-label="התנתק מסנכרון ענן"
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={isSyncingCloud}
              onClick={() => void onSignInCloud()}
              className="min-h-[44px] px-4 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-xs sm:text-sm font-bold text-white inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <CloudOff className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden="true" />
              <span>{isSyncingCloud ? 'מתחבר...' : 'סנכרן לענן (Google)'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowManualForm((prev) => !prev)}
            className="min-h-[44px] px-5 py-2 rounded-full bg-[#c8ff2e] hover:bg-[#d7ff62] text-black text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>תעד אימון ידנית</span>
          </button>
        </div>
      </div>

      {/* KPI Summary Bar */}
      <section
        aria-label="סיכום פעילות"
        className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4"
      >
        <div className="bg-[#0e0f12] border border-white/[0.08] rounded-[22px] p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs text-zinc-400 font-semibold">
            <span>סה״כ אימונים</span>
            <Trophy className="w-4 h-4 text-[#c8ff2e]" aria-hidden="true" />
          </div>
          <div className="mt-2 font-mono tabular-nums text-3xl font-black text-white">
            {stats.totalWorkouts}
          </div>
          <div className="mt-1 text-xs text-zinc-500">
            {stats.remixCount > 0 ? `מתוכם ${stats.remixCount} רמיקסים` : 'כולל כל הקטגוריות'}
          </div>
        </div>

        <div className="bg-[#0e0f12] border border-white/[0.08] rounded-[22px] p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs text-zinc-400 font-semibold">
            <span>השבוע</span>
            <Calendar className="w-4 h-4 text-[#64d2ff]" aria-hidden="true" />
          </div>
          <div className="mt-2 font-mono tabular-nums text-3xl font-black text-white">
            {stats.workoutsThisWeek}
          </div>
          <div className="mt-1 text-xs text-zinc-500">ב-7 הימים האחרונים</div>
        </div>

        <div className="bg-[#0e0f12] border border-white/[0.08] rounded-[22px] p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs text-zinc-400 font-semibold">
            <span>רצף ימים</span>
            <Flame className="w-4 h-4 text-[#ff9f0a]" aria-hidden="true" />
          </div>
          <div className="mt-2 font-mono tabular-nums text-3xl font-black text-white">
            {stats.currentStreakDays}
          </div>
          <div className="mt-1 text-xs text-zinc-500">ימי אימון רצופים</div>
        </div>

        <div className="bg-[#0e0f12] border border-white/[0.08] rounded-[22px] p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs text-zinc-400 font-semibold">
            <span>נפח מצטבר</span>
            <span className="font-mono text-[11px] text-zinc-500">דק׳</span>
          </div>
          <div className="mt-2 font-mono tabular-nums text-3xl font-black text-white">
            {stats.totalMinutes}
          </div>
          <div className="mt-1 text-xs text-zinc-500 font-mono tabular-nums">
            {stats.totalSets} סטים הושלמו
          </div>
        </div>
      </section>

      {/* 14-Day Training Rhythm Bar */}
      <section
        aria-label="קצב אימונים ב-14 הימים האחרונים"
        className="bg-[#0e0f12] border border-white/[0.08] rounded-[24px] p-5"
      >
        <div className="flex items-baseline justify-between gap-4 mb-4">
          <h2 className="text-sm font-extrabold text-white">קצב אימונים (14 ימים)</h2>
          <span className="text-xs text-zinc-500">היום בשמאל</span>
        </div>
        <div className="grid grid-cols-14 gap-1.5 sm:gap-2">
          {activityStrip.map((day) => {
            const hasActivity = day.count > 0;
            return (
              <div key={day.dateKey} className="flex flex-col items-center gap-1.5">
                <div
                  title={`${day.shortLabel}: ${
                    hasActivity ? `${day.count} אימונים (${day.totalMinutes} דק׳)` : 'יום מנוחה'
                  }`}
                  className={`w-full h-9 rounded-lg transition-colors ${
                    day.count >= 2
                      ? 'bg-[#c8ff2e]'
                      : day.count === 1
                        ? 'bg-[#c8ff2e]/65'
                        : 'bg-white/[0.06]'
                  }`}
                />
                <span className="text-[10px] font-mono tabular-nums text-zinc-500 hidden sm:block">
                  {day.shortLabel}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Manual Workout Log Form */}
      {showManualForm && (
        <form
          onSubmit={handleManualSubmit}
          className="bg-[#0e0f12] border border-[#c8ff2e]/30 rounded-[24px] p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-extrabold text-white">תיעוד אימון ידני</h2>
            <button
              type="button"
              onClick={() => setShowManualForm(false)}
              className="text-xs font-bold text-zinc-400 hover:text-white cursor-pointer"
            >
              סגור
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="manual-program-select" className="text-xs font-bold text-zinc-400 block">
                אימון
              </label>
              <select
                id="manual-program-select"
                value={manualProgramId}
                onChange={(e) => setManualProgramId(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-2xl bg-black border border-white/[0.12] text-sm text-white focus:outline-none focus:border-[#c8ff2e]"
              >
                {availablePrograms.map((prog) => {
                  const hasRemixWord = prog.title.includes('רמיקס');
                  const displayTitle =
                    prog.isRemix && !hasRemixWord ? `${prog.title} (רמיקס)` : prog.title;
                  return (
                    <option key={prog.id} value={prog.id}>
                      {displayTitle}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="manual-duration-input" className="text-xs font-bold text-zinc-400 block">
                משך האימון (דקות)
              </label>
              <input
                id="manual-duration-input"
                type="number"
                min={5}
                max={240}
                value={manualDurationMin}
                onChange={(e) => setManualDurationMin(Number(e.target.value) || 30)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-2xl bg-black border border-white/[0.12] text-sm font-mono text-white focus:outline-none focus:border-[#c8ff2e]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-bold text-zinc-400">
              רמת מאמץ ({getEffortLabelHebrew(manualEffort)}):
            </span>
            <div className="flex items-center gap-1.5">
              {[1, 2, 3, 4, 5].map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setManualEffort(lvl)}
                  aria-pressed={manualEffort === lvl}
                  className={`min-h-[38px] min-w-[38px] rounded-full font-mono text-xs font-extrabold cursor-pointer ${
                    manualEffort === lvl
                      ? 'bg-[#c8ff2e] text-black'
                      : 'bg-white/[0.07] text-zinc-300 hover:bg-white/[0.14]'
                  }`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="manual-notes-input" className="text-xs font-bold text-zinc-400 block">
              הערות (משקלים, תחושה)
            </label>
            <input
              id="manual-notes-input"
              type="text"
              maxLength={500}
              value={manualNotes}
              onChange={(e) => setManualNotes(e.target.value)}
              placeholder="למשל: העליתי 5 ק״ג בסקוואט, הרגיש חזק..."
              className="w-full min-h-[44px] px-4 py-2 rounded-2xl bg-black border border-white/[0.12] text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-[#c8ff2e]"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              className="min-h-[44px] px-6 py-2 rounded-full bg-[#c8ff2e] hover:bg-[#d7ff62] text-black text-sm font-extrabold cursor-pointer"
            >
              שמור בהיסטוריה
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'all', label: `הכל (${sessions.length})` },
            { id: 'remix', label: `רמיקסים (${stats.remixCount})` },
            ...WORKOUT_CATEGORIES.map((c) => ({ id: c.id, label: c.name })),
          ] as { id: HistoryFilter; label: string }[]
        ).map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              aria-pressed={active}
              className={`min-h-[40px] px-4 py-1.5 rounded-full text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-white text-black'
                  : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.12] hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Sessions Feed */}
      {filteredSessions.length === 0 ? (
        <div className="bg-[#0e0f12] border border-white/[0.08] rounded-[28px] p-8 sm:p-12 text-center space-y-3">
          <h3 className="text-lg font-extrabold text-white">אין עדיין אימונים מתועדים כאן</h3>
          <p className="text-sm text-zinc-400 max-w-md mx-auto">
            בסיום כל אימון בנגן האימון נשמר אוטומטית כאן, או שאפשר לתעד אימון ידנית בלחיצה למעלה.
          </p>
        </div>
      ) : (
        <div className="space-y-3.5">
          {filteredSessions.map((session) => {
            const isEditing = editingId === session.id;
            const catName = categoryNameMap.get(session.categoryId) ?? 'אימון';

            return (
              <article
                key={session.id}
                className="bg-[#0e0f12] border border-white/[0.08] rounded-[24px] p-5 space-y-3.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                      <span className="text-[#c8ff2e] font-bold">{catName}</span>
                      {session.isRemix && (
                        <>
                          <span aria-hidden="true" className="text-zinc-700">
                            ·
                          </span>
                          <span className="text-white font-bold">רמיקס</span>
                        </>
                      )}
                      <span aria-hidden="true" className="text-zinc-700">
                        ·
                      </span>
                      <span>{formatSessionDateHebrew(session.completedAt)}</span>
                    </div>

                    <h3 className="text-base sm:text-lg font-extrabold text-white leading-snug">
                      {session.workoutTitle}
                    </h3>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 font-mono tabular-nums">
                      <span>{formatSessionDurationHebrew(session.durationSec)}</span>
                      <span aria-hidden="true" className="text-zinc-700">
                        ·
                      </span>
                      <span>
                        {session.completedSets}/{session.totalSets} סטים
                      </span>
                      {session.totalReps > 0 && (
                        <>
                          <span aria-hidden="true" className="text-zinc-700">
                            ·
                          </span>
                          <span>{session.totalReps} חזרות</span>
                        </>
                      )}
                      {session.effortRating && (
                        <>
                          <span aria-hidden="true" className="text-zinc-700">
                            ·
                          </span>
                          <span className="font-sans text-zinc-200 font-semibold">
                            מאמץ {session.effortRating}/5 ({getEffortLabelHebrew(session.effortRating)})
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Card Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onRunWorkoutAgain(session)}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                      <span>בצע שוב</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => onRemixFromSession(session)}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-full bg-[#c8ff2e]/12 hover:bg-[#c8ff2e]/20 text-xs font-extrabold text-[#c8ff2e] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>רמיקס</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => startEditing(session)}
                      aria-label={`ערוך הערות עבור ${session.workoutTitle}`}
                      className="min-h-[38px] min-w-[38px] rounded-full bg-white/[0.05] hover:bg-white/[0.12] text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteSession(session.id)}
                      aria-label={`מחק רשומה ${session.workoutTitle}`}
                      className="min-h-[38px] min-w-[38px] rounded-full bg-white/[0.05] hover:bg-[#ff375f]/20 text-zinc-400 hover:text-[#ff375f] flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {/* Exercise Summary */}
                {session.exerciseNames.length > 0 && (
                  <p className="text-xs text-zinc-500 leading-relaxed">
                    {session.exerciseNames.join(' · ')}
                  </p>
                )}

                {/* Saved Notes */}
                {!isEditing && session.notes && (
                  <p className="text-xs sm:text-sm text-zinc-200 bg-black/50 border border-white/[0.06] rounded-2xl px-3.5 py-2.5 leading-relaxed">
                    {session.notes}
                  </p>
                )}

                {/* Inline Edit Panel */}
                {isEditing && (
                  <div className="pt-2 border-t border-white/[0.07] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-zinc-400 font-semibold">
                        דירוג מאמץ ({getEffortLabelHebrew(editEffort)}):
                      </span>
                      <div className="flex items-center gap-1.5">
                        {[1, 2, 3, 4, 5].map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => setEditEffort(lvl)}
                            className={`min-h-[34px] min-w-[34px] rounded-full font-mono text-xs font-extrabold cursor-pointer ${
                              editEffort === lvl
                                ? 'bg-[#c8ff2e] text-black'
                                : 'bg-white/[0.07] text-zinc-300'
                            }`}
                          >
                            {lvl}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        maxLength={500}
                        value={editNotes}
                        onChange={(e) => setEditNotes(e.target.value)}
                        placeholder="הערות לאימון..."
                        className="flex-1 min-w-[200px] min-h-[40px] px-3.5 py-1.5 rounded-full bg-black border border-white/[0.12] text-xs text-white focus:outline-none focus:border-[#c8ff2e]"
                      />
                      <button
                        type="button"
                        onClick={() => saveEdit(session.id)}
                        className="min-h-[40px] px-4 py-1.5 rounded-full bg-[#c8ff2e] text-black text-xs font-extrabold cursor-pointer"
                      >
                        שמור
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="min-h-[40px] px-4 py-1.5 rounded-full bg-white/[0.08] text-zinc-300 text-xs font-bold cursor-pointer"
                      >
                        ביטול
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
