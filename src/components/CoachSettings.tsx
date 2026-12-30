import { useEffect, useState } from 'react';
import {
  ChevronDown,
  Minus,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { WorkoutCoachState } from '../hooks/useWorkoutCoach';
import {
  audioCoach,
  COACH_VOICE_OPTIONS,
  getCoachVoicePreviewText,
  type CoachVoiceId,
} from '../utils/audioCoach';

interface CoachSettingsProps {
  coach: WorkoutCoachState;
}

export function CoachSettings({ coach }: CoachSettingsProps) {
  const {
    status,
    countMode,
    tempoSec,
    voiceEnabled,
    voiceMode,
    voiceId,
    setCountMode,
    setTempoSec,
    setVoiceEnabled,
    setVoiceMode,
    setVoiceId,
  } = coach;

  const [isOpen, setIsOpen] = useState(false);
  const [aiQuotaLimited, setAiQuotaLimited] = useState<boolean>(() =>
    audioCoach.isAiQuotaLimited()
  );
  const [installedHebrewVoices, setInstalledHebrewVoices] = useState<
    Array<{ name: string; voiceURI: string }>
  >(() => audioCoach.getInstalledHebrewVoices());
  const [selectedDeviceVoiceURI, setSelectedDeviceVoiceURI] = useState<string | null>(() =>
    audioCoach.getPreferredDeviceVoiceURI()
  );

  // Auto-collapse when a workout starts so the workout stage stays clean and distraction-free
  useEffect(() => {
    if (status === 'running') {
      setIsOpen(false);
    }
  }, [status]);

  useEffect(() => {
    const unsubQuota = audioCoach.subscribeQuotaStatus(setAiQuotaLimited);
    const unsubVoices = audioCoach.subscribeVoices(() => {
      setInstalledHebrewVoices(audioCoach.getInstalledHebrewVoices());
    });
    return () => {
      unsubQuota();
      unsubVoices();
    };
  }, []);

  const handleTestAudio = () => {
    audioCoach.beep(880, 0.12);
    if (voiceEnabled) {
      audioCoach.speak(getCoachVoicePreviewText(voiceId), true, {
        voiceMode,
        voiceId,
      });
    }
  };

  const handleSelectVoice = (nextVoiceId: CoachVoiceId) => {
    setVoiceId(nextVoiceId);
    if (voiceEnabled && status !== 'running') {
      audioCoach.speak(getCoachVoicePreviewText(nextVoiceId), true, {
        voiceMode,
        voiceId: nextVoiceId,
      });
    }
  };

  const compactSummary = [
    countMode === 'auto' ? `אוטומטי · ${tempoSec} שנ׳` : 'ספירה ידנית',
    voiceEnabled ? 'קריינות פעילה' : 'ביפים בלבד',
  ].join(' · ');

  return (
    <section
      aria-label="הגדרות קצב ושמע"
      className="bg-[#0e0f12] border border-white/[0.08] rounded-[24px] overflow-hidden"
    >
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-controls="coach-settings-panel"
        className="w-full px-5 sm:px-6 py-4 flex items-center justify-between gap-4 text-right hover:bg-white/[0.03] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#c8ff2e]"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-9 h-9 rounded-full bg-[#c8ff2e]/12 border border-[#c8ff2e]/25 flex items-center justify-center shrink-0">
            <SlidersHorizontal className="w-4 h-4 text-[#c8ff2e]" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-white leading-snug">
              הגדרות קצב ושמע
            </h3>
            <p className="text-xs text-zinc-400 truncate mt-0.5">{compactSummary}</p>
          </div>
        </div>

        <ChevronDown
          className={`w-5 h-5 text-zinc-400 shrink-0 transition-transform duration-200 ${
            isOpen ? 'rotate-180 text-[#c8ff2e]' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      {isOpen && (
        <div
          id="coach-settings-panel"
          className="px-5 sm:px-6 pb-5 sm:pb-6 border-t border-white/[0.07]"
        >
          <div className="divide-y divide-white/[0.06]">
            {/* Row 1: Count Mode */}
            <div className="py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-white">מצב ספירת חזרות</div>
                <div className="text-xs text-zinc-400 mt-0.5">
                  {countMode === 'auto'
                    ? 'קריינות אוטומטית לפי קצב קבוע'
                    : 'לחיצה על +1 בסיום כל חזרה'}
                </div>
              </div>

              <div
                role="group"
                aria-label="מצב ספירת חזרות"
                className="grid grid-cols-2 gap-1 p-1 bg-black border border-white/[0.08] rounded-full shrink-0"
              >
                <button
                  type="button"
                  onClick={() => setCountMode('auto')}
                  aria-pressed={countMode === 'auto'}
                  className={`min-h-[38px] px-4 py-1.5 rounded-full text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    countMode === 'auto'
                      ? 'bg-[#c8ff2e] text-black'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  אוטומטי
                </button>
                <button
                  type="button"
                  onClick={() => setCountMode('manual')}
                  aria-pressed={countMode === 'manual'}
                  className={`min-h-[38px] px-4 py-1.5 rounded-full text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    countMode === 'manual'
                      ? 'bg-[#c8ff2e] text-black'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  ידני
                </button>
              </div>
            </div>

            {/* Row 2: Tempo */}
            <div className="py-4 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-white">קצב חזרה אוטומטי</div>
                <div className="text-xs text-zinc-400 mt-0.5">משך זמן לכל חזרה בשניות (1–10)</div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setTempoSec(tempoSec - 1)}
                  disabled={tempoSec <= 1}
                  aria-label="הפחת שנייה מקצב החזרה"
                  className={`min-h-[42px] min-w-[42px] rounded-full flex items-center justify-center transition-colors ${
                    tempoSec <= 1
                      ? 'bg-white/[0.03] text-zinc-600 cursor-not-allowed'
                      : 'bg-white/[0.08] hover:bg-white/[0.15] text-white active:scale-[0.95] cursor-pointer'
                  }`}
                >
                  <Minus className="w-4 h-4" aria-hidden="true" />
                </button>

                <span className="min-w-[58px] text-center font-mono tabular-nums text-base font-bold text-white">
                  {tempoSec} שנ׳
                </span>

                <button
                  type="button"
                  onClick={() => setTempoSec(tempoSec + 1)}
                  disabled={tempoSec >= 10}
                  aria-label="הוסף שנייה לקצב החזרה"
                  className={`min-h-[42px] min-w-[42px] rounded-full flex items-center justify-center transition-colors ${
                    tempoSec >= 10
                      ? 'bg-white/[0.03] text-zinc-600 cursor-not-allowed'
                      : 'bg-white/[0.08] hover:bg-white/[0.15] text-white active:scale-[0.95] cursor-pointer'
                  }`}
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Row 3: Voice & Hebrew Narration */}
            <div className="py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <div className="text-sm font-semibold text-white">שמע וקריינות בעברית</div>
                <div className="text-xs text-zinc-400 mt-0.5">
                  {voiceEnabled ? 'דיבור בעברית + ביפים' : 'ביפים בלבד ללא דיבור'}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div
                  role="group"
                  aria-label="שמע וקריינות בעברית"
                  className="grid grid-cols-2 gap-1 p-1 bg-black border border-white/[0.08] rounded-full shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => setVoiceEnabled(true)}
                    aria-pressed={voiceEnabled}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      voiceEnabled
                        ? 'bg-white text-black'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Volume2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>פעיל</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setVoiceEnabled(false)}
                    aria-pressed={!voiceEnabled}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                      !voiceEnabled
                        ? 'bg-white/[0.16] text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <VolumeX className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>ביפים בלבד</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleTestAudio}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-zinc-200 transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e]"
                >
                  בדיקת שמע
                </button>
              </div>
            </div>

            {/* Row 4: Natural AI Coach Voice Selector */}
            {voiceEnabled && (
              <div className="pt-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-white flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-[#c8ff2e]" aria-hidden="true" />
                      <span>קול המאמן</span>
                    </div>
                    <div className="text-xs text-zinc-400 mt-0.5">
                      {voiceMode === 'ai'
                        ? aiQuotaLimited
                          ? 'מכסת הקול החינמית היומית נוצלה — פועל אוטומטית על הקול המקומי המשופר'
                          : 'קול AI טבעי להקראת תרגילים (נשמר במטמון במכשיר, עם גיבוי מקומי)'
                        : 'קול המכשיר המשופר בעברית (מיידי ואופליין ללא הגבלה)'}
                    </div>
                  </div>

                  <div
                    role="group"
                    aria-label="מנוע קול המאמן"
                    className="grid grid-cols-2 gap-1 p-1 bg-black border border-white/[0.08] rounded-full shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() => setVoiceMode('ai')}
                      aria-pressed={voiceMode === 'ai'}
                      className={`min-h-[38px] px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap ${
                        voiceMode === 'ai'
                          ? 'bg-[#c8ff2e] text-black'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      קול AI טבעי
                    </button>
                    <button
                      type="button"
                      onClick={() => setVoiceMode('device')}
                      aria-pressed={voiceMode === 'device'}
                      className={`min-h-[38px] px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-bold transition-colors cursor-pointer whitespace-nowrap ${
                        voiceMode === 'device'
                          ? 'bg-white text-black'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      קול מכשיר
                    </button>
                  </div>
                </div>

                {voiceMode === 'device' && installedHebrewVoices.length > 1 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold text-zinc-400">
                      קולות עברית זמינים במכשיר ({installedHebrewVoices.length}):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {installedHebrewVoices.map((v) => {
                        const active = selectedDeviceVoiceURI === v.voiceURI;
                        return (
                          <button
                            key={v.voiceURI}
                            type="button"
                            onClick={() => {
                              audioCoach.setPreferredDeviceVoiceURI(v.voiceURI);
                              setSelectedDeviceVoiceURI(v.voiceURI);
                              if (voiceEnabled && status !== 'running') {
                                audioCoach.speak(getCoachVoicePreviewText(voiceId), true, {
                                  voiceMode: 'device',
                                  voiceId,
                                });
                              }
                            }}
                            aria-pressed={active}
                            className={`min-h-[34px] px-3 py-1 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#c8ff2e] text-black border-[#c8ff2e]'
                                : 'bg-black/60 text-zinc-300 border-white/[0.10] hover:border-white/[0.22]'
                            }`}
                          >
                            {v.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {voiceMode === 'device' && installedHebrewVoices.length <= 1 && (
                  <p className="text-[11px] text-zinc-500">
                    {installedHebrewVoices.length === 1
                      ? `במכשיר זה מותקן קול עברית אחד (${installedHebrewVoices[0].name}) — בחירת הסגנון מתאימה בעיקר את קצב הדיבור.`
                      : 'במכשיר זה זמין קול עברית ברירת מחדל אחד — בחירת הסגנון מתאימה בעיקר את קצב הדיבור.'}
                  </p>
                )}

                <div
                  role="group"
                  aria-label="בחירת סגנון קול מאמן"
                  className="grid grid-cols-2 gap-2"
                >
                  {COACH_VOICE_OPTIONS.map((opt) => {
                    const active = voiceId === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSelectVoice(opt.id)}
                        aria-pressed={active}
                        className={`text-right px-3.5 py-2.5 rounded-2xl border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8ff2e] ${
                          active
                            ? 'bg-[#c8ff2e]/12 border-[#c8ff2e]/50 text-white'
                            : 'bg-black/60 border-white/[0.08] text-zinc-300 hover:border-white/[0.18] hover:text-white'
                        }`}
                      >
                        <div className="text-xs sm:text-sm font-bold flex items-center justify-between gap-2">
                          <span>{opt.label}</span>
                          {active && (
                            <span className="w-2 h-2 rounded-full bg-[#c8ff2e] shrink-0" />
                          )}
                        </div>
                        <div className="text-[11px] text-zinc-400 mt-0.5">{opt.description}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
