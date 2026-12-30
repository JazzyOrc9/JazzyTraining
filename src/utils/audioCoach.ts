import {
  formatCoachSpeechText,
  isRepCountUtterance,
} from './speechFormatter';

type AudioContextConstructor = typeof AudioContext;

export type VoiceEngineMode = 'ai' | 'device';
export type CoachVoiceId = 'Kore' | 'Fenrir' | 'Zephyr' | 'Puck';

export interface CoachVoiceOption {
  id: CoachVoiceId;
  label: string;
  description: string;
}

export interface LocalVoiceProfile {
  preferredGender: 'female' | 'male';
  pitch: number;
  rate: number;
  repRate: number;
  previewText: string;
}

export const COACH_VOICE_OPTIONS: CoachVoiceOption[] = [
  { id: 'Kore', label: 'מאמנת אנרגטית', description: 'קול נשי בהיר ונמרץ' },
  { id: 'Fenrir', label: 'מאמן סמכותי', description: 'קול גברי עמוק ויציב' },
  { id: 'Zephyr', label: 'מאמנת רגועה', description: 'קול נשי נינוח ומדויק' },
  { id: 'Puck', label: 'מאמן קצבי', description: 'קול גברי מהיר וממריץ' },
];

export const LOCAL_VOICE_PROFILES: Record<CoachVoiceId, LocalVoiceProfile> = {
  Kore: {
    preferredGender: 'female',
    pitch: 1.14,
    rate: 1.05,
    repRate: 1.1,
    previewText: 'יאללה, בוא נצא לדרך! שלוש, שתיים, אחת',
  },
  Fenrir: {
    preferredGender: 'male',
    pitch: 0.76,
    rate: 0.9,
    repRate: 0.96,
    previewText: 'ריכוז מלא, נשימה עמוקה, מתחילים סט חזק',
  },
  Zephyr: {
    preferredGender: 'female',
    pitch: 1.03,
    rate: 0.88,
    repRate: 0.95,
    previewText: 'שמור על קצב רגוע ושליטה מלאה בכל חזרה',
  },
  Puck: {
    preferredGender: 'male',
    pitch: 0.88,
    rate: 1.14,
    repRate: 1.18,
    previewText: 'קצב חד ומהיר! אחד, שתיים, שלוש, ממשיכים',
  },
};

export function getLocalVoiceProfile(voiceId: CoachVoiceId): LocalVoiceProfile {
  return LOCAL_VOICE_PROFILES[voiceId] ?? LOCAL_VOICE_PROFILES.Kore;
}

export function getCoachVoicePreviewText(voiceId: CoachVoiceId): string {
  return getLocalVoiceProfile(voiceId).previewText;
}

export interface SpeakOptions {
  voiceMode?: VoiceEngineMode;
  voiceId?: CoachVoiceId;
  onDone?: () => void;
}

const MAX_CLIENT_AUDIO_CACHE = 120;
const PERSISTENT_TTS_CACHE_NAME = 'jazzy-tts-wav-v1';
const QUOTA_COOLDOWN_STORAGE_KEY = 'jazzy_tts_quota_until_v1';

const FEMALE_HEBREW_VOICE_HINTS = ['carmit', 'hila', 'female', 'woman', 'siri', 'maya', 'noa'];
const MALE_HEBREW_VOICE_HINTS = ['avri', 'asaf', 'male', 'man', 'daniel', 'ron', 'ori'];

function scoreHebrewVoiceForPersona(
  v: SpeechSynthesisVoice,
  preferredGender: 'female' | 'male'
): number {
  const name = `${v.name} ${v.voiceURI}`.toLowerCase();
  let score = 0;
  if (name.includes('enhanced') || name.includes('premium') || name.includes('natural')) score += 60;
  if (name.includes('neural') || name.includes('online') || name.includes('wavenet')) score += 50;
  if (name.includes('google')) score += 32;
  if (name.includes('siri') || name.includes('apple')) score += 25;
  if (!v.localService) score += 12;
  if (v.default) score += 5;

  const isFemaleHint = FEMALE_HEBREW_VOICE_HINTS.some((h) => name.includes(h));
  const isMaleHint = MALE_HEBREW_VOICE_HINTS.some((h) => name.includes(h));
  if (preferredGender === 'female') {
    if (isFemaleHint) score += 45;
    if (isMaleHint) score -= 25;
  } else {
    if (isMaleHint) score += 45;
    if (isFemaleHint) score -= 20;
  }

  return score;
}

function pickBestHebrewVoiceForPersona(
  voices: SpeechSynthesisVoice[],
  voiceId: CoachVoiceId
): SpeechSynthesisVoice | null {
  if (!voices || voices.length === 0) return null;
  const hebrewVoices = voices.filter((v) => {
    const lang = (v.lang || '').toLowerCase();
    return lang === 'he-il' || lang === 'he' || lang.startsWith('he-') || lang.startsWith('iw');
  });
  if (hebrewVoices.length === 0) return null;
  const profile = getLocalVoiceProfile(voiceId);
  return (
    [...hebrewVoices].sort(
      (a, b) =>
        scoreHebrewVoiceForPersona(b, profile.preferredGender) -
        scoreHebrewVoiceForPersona(a, profile.preferredGender)
    )[0] ?? null
  );
}

function loadQuotaCooldownUntil(): number {
  try {
    if (typeof window === 'undefined') return 0;
    const raw = window.sessionStorage.getItem(QUOTA_COOLDOWN_STORAGE_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > Date.now() ? parsed : 0;
  } catch {
    return 0;
  }
}

function saveQuotaCooldownUntil(untilMs: number): void {
  try {
    if (typeof window === 'undefined') return;
    if (untilMs > Date.now()) {
      window.sessionStorage.setItem(QUOTA_COOLDOWN_STORAGE_KEY, String(untilMs));
    } else {
      window.sessionStorage.removeItem(QUOTA_COOLDOWN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

class AudioCoachEngine {
  private audioCtx: AudioContext | null = null;
  private wakeLock: WakeLockSentinel | null = null;
  private activeSource: AudioBufferSourceNode | null = null;
  private activeSpeechToken = 0;
  private activeFallbackTimer: number | null = null;
  private cachedVoices: SpeechSynthesisVoice[] = [];
  private aiQuotaCooldownUntil = loadQuotaCooldownUntil();
  private quotaListeners = new Set<(limited: boolean) => void>();
  private voiceListeners = new Set<() => void>();
  private preferredDeviceVoiceURI: string | null = null;

  // Decoded Web Audio cache keyed by `${voiceId}:${text}`
  private bufferCache = new Map<string, AudioBuffer>();
  private inflightFetches = new Map<string, Promise<AudioBuffer | null>>();

  constructor() {
    if (typeof window !== 'undefined') {
      if ('speechSynthesis' in window) {
        const refreshVoices = () => {
          try {
            this.cachedVoices = window.speechSynthesis.getVoices() || [];
            for (const listener of this.voiceListeners) {
              listener();
            }
          } catch {
            // Ignore voice lookup failures
          }
        };
        refreshVoices();
        try {
          window.speechSynthesis.addEventListener?.('voiceschanged', refreshVoices);
        } catch {
          // Ignore browsers without addEventListener on speechSynthesis
        }
      }
      void this.syncQuotaStatusFromServer();
    }
  }

  private async syncQuotaStatusFromServer(): Promise<void> {
    try {
      const res = await fetch('/api/tts/status', { method: 'GET' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        quotaLimited?: boolean;
        retryAfterSec?: number;
      };
      if (data.quotaLimited) {
        this.markAiQuotaLimited(data.retryAfterSec || 3600);
      } else if (this.aiQuotaCooldownUntil > 0) {
        this.aiQuotaCooldownUntil = 0;
        saveQuotaCooldownUntil(0);
        for (const listener of this.quotaListeners) {
          listener(false);
        }
      }
    } catch {
      // Non-fatal
    }
  }

  public getInstalledHebrewVoices(): Array<{ name: string; voiceURI: string }> {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
    if (this.cachedVoices.length === 0) {
      try {
        this.cachedVoices = window.speechSynthesis.getVoices() || [];
      } catch {
        return [];
      }
    }
    return this.cachedVoices
      .filter((v) => {
        const lang = (v.lang || '').toLowerCase();
        return lang === 'he-il' || lang === 'he' || lang.startsWith('he-') || lang.startsWith('iw');
      })
      .map((v) => ({ name: v.name, voiceURI: v.voiceURI }));
  }

  public subscribeVoices(listener: () => void): () => void {
    this.voiceListeners.add(listener);
    return () => {
      this.voiceListeners.delete(listener);
    };
  }

  public setPreferredDeviceVoiceURI(voiceURI: string | null): void {
    this.preferredDeviceVoiceURI = voiceURI;
  }

  public getPreferredDeviceVoiceURI(): string | null {
    return this.preferredDeviceVoiceURI;
  }

  public isAiQuotaLimited(): boolean {
    return Date.now() < this.aiQuotaCooldownUntil;
  }

  public subscribeQuotaStatus(listener: (limited: boolean) => void): () => void {
    this.quotaListeners.add(listener);
    listener(this.isAiQuotaLimited());
    return () => {
      this.quotaListeners.delete(listener);
    };
  }

  private markAiQuotaLimited(retryAfterSec: number): void {
    const clampedSec = Math.max(60, Math.min(24 * 3600, retryAfterSec || 3600));
    this.aiQuotaCooldownUntil = Date.now() + clampedSec * 1000;
    saveQuotaCooldownUntil(this.aiQuotaCooldownUntil);
    for (const listener of this.quotaListeners) {
      listener(true);
    }
  }

  private ensureContext(): AudioContext | null {
    try {
      if (!this.audioCtx) {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: AudioContextConstructor })
            .webkitAudioContext;
        if (!Ctx) return null;
        this.audioCtx = new Ctx();
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume();
      }
      return this.audioCtx;
    } catch {
      return null;
    }
  }

  private clearFallbackTimer(): void {
    if (this.activeFallbackTimer !== null) {
      window.clearTimeout(this.activeFallbackTimer);
      this.activeFallbackTimer = null;
    }
  }

  private stopActiveAiSource(): void {
    if (this.activeSource) {
      try {
        this.activeSource.onended = null;
        this.activeSource.stop();
        this.activeSource.disconnect();
      } catch {
        // Ignore already-stopped source errors
      }
      this.activeSource = null;
    }
  }

  private putCachedBuffer(key: string, buffer: AudioBuffer): void {
    if (this.bufferCache.has(key)) {
      this.bufferCache.delete(key);
    } else if (this.bufferCache.size >= MAX_CLIENT_AUDIO_CACHE) {
      const oldest = this.bufferCache.keys().next().value;
      if (oldest) this.bufferCache.delete(oldest);
    }
    this.bufferCache.set(key, buffer);
  }

  private buildPersistentCacheUrl(cacheKey: string): string {
    return `${window.location.origin}/__tts_cache__/${encodeURIComponent(cacheKey)}`;
  }

  private async readPersistentWav(cacheKey: string): Promise<ArrayBuffer | null> {
    try {
      if (typeof window === 'undefined' || !('caches' in window)) return null;
      const cache = await window.caches.open(PERSISTENT_TTS_CACHE_NAME);
      const match = await cache.match(this.buildPersistentCacheUrl(cacheKey));
      if (!match) return null;
      const buf = await match.arrayBuffer();
      return buf.byteLength >= 64 ? buf : null;
    } catch {
      return null;
    }
  }

  private async writePersistentWav(cacheKey: string, wavBuffer: ArrayBuffer): Promise<void> {
    try {
      if (typeof window === 'undefined' || !('caches' in window)) return;
      const cache = await window.caches.open(PERSISTENT_TTS_CACHE_NAME);
      await cache.put(
        this.buildPersistentCacheUrl(cacheKey),
        new Response(wavBuffer.slice(0), {
          headers: { 'Content-Type': 'audio/wav' },
        })
      );
    } catch {
      // Ignore CacheStorage errors (e.g. private browsing restrictions)
    }
  }

  private async fetchAndDecodeTts(
    text: string,
    voiceId: CoachVoiceId
  ): Promise<AudioBuffer | null> {
    const cleanText = text.trim().slice(0, 320);
    if (!cleanText) return null;

    const cacheKey = `${voiceId}:${cleanText}`;
    const cached = this.bufferCache.get(cacheKey);
    if (cached) return cached;

    const existingPromise = this.inflightFetches.get(cacheKey);
    if (existingPromise) return existingPromise;

    const fetchPromise = (async (): Promise<AudioBuffer | null> => {
      try {
        const ctx = this.ensureContext();
        if (!ctx) return null;

        // 1) Check persistent browser CacheStorage first (0 API requests, works offline & across reloads)
        const persistedWav = await this.readPersistentWav(cacheKey);
        if (persistedWav) {
          const decoded = await ctx.decodeAudioData(persistedWav.slice(0));
          this.putCachedBuffer(cacheKey, decoded);
          return decoded;
        }

        // 2) Respect quota cooldown — never hit /api/tts when Free Tier daily limit is active
        if (this.isAiQuotaLimited()) {
          return null;
        }

        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 6500);
        try {
          const res = await fetch('/api/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: cleanText, voice: voiceId }),
            signal: controller.signal,
          });

          if (res.status === 204 || res.headers.get('X-TTS-Fallback') === 'quota') {
            if (res.headers.get('X-TTS-Fallback') === 'quota') {
              const retrySec = Number(res.headers.get('X-TTS-Retry-After-Sec') || '3600');
              this.markAiQuotaLimited(retrySec);
            }
            return null;
          }

          if (!res.ok) return null;
          const arrayBuf = await res.arrayBuffer();
          if (arrayBuf.byteLength < 64) return null;

          // Persist raw WAV before decoding detaches the ArrayBuffer
          void this.writePersistentWav(cacheKey, arrayBuf);

          const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
          this.putCachedBuffer(cacheKey, decoded);
          return decoded;
        } finally {
          window.clearTimeout(timeoutId);
        }
      } catch {
        return null;
      } finally {
        this.inflightFetches.delete(cacheKey);
      }
    })();

    this.inflightFetches.set(cacheKey, fetchPromise);
    return fetchPromise;
  }

  private getBestHebrewLocalVoice(voiceId: CoachVoiceId): SpeechSynthesisVoice | null {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    try {
      if (this.cachedVoices.length === 0) {
        this.cachedVoices = window.speechSynthesis.getVoices() || [];
      }
      if (this.preferredDeviceVoiceURI) {
        const chosen = this.cachedVoices.find(
          (v) => v.voiceURI === this.preferredDeviceVoiceURI
        );
        if (chosen) return chosen;
      }
      return pickBestHebrewVoiceForPersona(this.cachedVoices, voiceId);
    } catch {
      return null;
    }
  }

  private speakLocal(
    text: string,
    token: number,
    voiceId: CoachVoiceId,
    onDone?: () => void
  ): void {
    const finishOnce = (() => {
      let called = false;
      return () => {
        if (called) return;
        called = true;
        this.clearFallbackTimer();
        if (token === this.activeSpeechToken) {
          onDone?.();
        }
      };
    })();

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      finishOnce();
      return;
    }

    try {
      window.speechSynthesis.cancel();
      const profile = getLocalVoiceProfile(voiceId);
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'he-IL';
      utterance.rate = isRepCountUtterance(text) ? profile.repRate : profile.rate;
      utterance.pitch = profile.pitch;

      const bestVoice = this.getBestHebrewLocalVoice(voiceId);
      if (bestVoice) {
        utterance.voice = bestVoice;
      }

      utterance.onend = () => finishOnce();
      utterance.onerror = () => finishOnce();

      // Safety fallback in case mobile Safari/Chrome fails to emit onend
      const estimatedMs = Math.max(1600, Math.min(12000, text.length * 85 + 1400));
      this.activeFallbackTimer = window.setTimeout(() => finishOnce(), estimatedMs);

      window.speechSynthesis.speak(utterance);
    } catch {
      finishOnce();
    }
  }

  public beep(freq = 880, dur = 0.12, volume = 0.15): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      // Smooth micro-envelope eliminates speaker clicks on earbuds
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.01);
      gain.gain.setValueAtTime(volume, Math.max(now + 0.015, now + dur - 0.02));
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + dur + 0.01);
    } catch {
      // Ignore audio errors on restricted devices
    }
  }

  public playCompleteChime(): void {
    this.beep(880, 0.14, 0.15);
    window.setTimeout(() => this.beep(1046, 0.35, 0.18), 150);
  }

  /**
   * Speaks Hebrew text using Gemini natural AI voice (with persistent CacheStorage
   * and distinct persona-tuned local Hebrew fallback) or the persona-tuned device voice directly.
   * Rep count numbers ("1".."50") always use instant local voice to preserve AI quota.
   */
  public speak(text: string, voiceEnabled: boolean, options?: SpeakOptions): void {
    const onDone = options?.onDone;
    if (!voiceEnabled || typeof window === 'undefined') {
      onDone?.();
      return;
    }

    const formattedText = formatCoachSpeechText(text);
    if (!formattedText) {
      onDone?.();
      return;
    }

    const token = ++this.activeSpeechToken;
    this.clearFallbackTimer();
    this.stopActiveAiSource();
    try {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Ignore
    }

    const voiceMode: VoiceEngineMode = options?.voiceMode ?? 'ai';
    const voiceId: CoachVoiceId = options?.voiceId ?? 'Kore';

    // Always unlock Web Audio synchronously inside user gestures
    const unlockedCtx = this.ensureContext();

    // Short rep counts ("1".."50") stay instant & local so they never exhaust Free-Tier AI TTS quota
    if (voiceMode === 'device' || isRepCountUtterance(formattedText)) {
      this.speakLocal(formattedText, token, voiceId, onDone);
      return;
    }

    const playDecodedBuffer = (buffer: AudioBuffer, ctx: AudioContext): boolean => {
      try {
        if (ctx.state === 'suspended') {
          void ctx.resume();
        }
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        this.activeSource = source;

        let finished = false;
        const finishOnce = () => {
          if (finished) return;
          finished = true;
          this.clearFallbackTimer();
          if (this.activeSource === source) {
            this.activeSource = null;
          }
          if (token === this.activeSpeechToken) {
            onDone?.();
          }
        };

        source.onended = finishOnce;
        const safetyMs = Math.max(1200, Math.ceil(buffer.duration * 1000) + 900);
        this.activeFallbackTimer = window.setTimeout(finishOnce, safetyMs);

        source.start(0);
        return true;
      } catch {
        return false;
      }
    };

    const cacheKey = `${voiceId}:${formattedText.slice(0, 320)}`;
    const memoryHit = this.bufferCache.get(cacheKey);
    if (memoryHit && unlockedCtx && playDecodedBuffer(memoryHit, unlockedCtx)) {
      return;
    }

    // CRITICAL for Safari/iOS/Chrome: if AI quota is already known to be exhausted,
    // fall back SYNCHRONOUSLY inside the user gesture before any await so speech is never muted!
    if (this.isAiQuotaLimited()) {
      this.speakLocal(formattedText, token, voiceId, onDone);
      return;
    }

    // Natural AI voice mode with persistent browser cache & persona-tuned local Hebrew fallback
    void (async () => {
      const buffer = await this.fetchAndDecodeTts(formattedText, voiceId);
      if (token !== this.activeSpeechToken) return;

      if (!buffer) {
        this.speakLocal(formattedText, token, voiceId, onDone);
        return;
      }

      const ctx = this.ensureContext();
      if (!ctx) {
        this.speakLocal(formattedText, token, voiceId, onDone);
        return;
      }

      if (ctx.state === 'suspended') {
        try {
          await ctx.resume();
        } catch {
          // Ignore resume errors
        }
      }
      if (token !== this.activeSpeechToken) return;

      if (!playDecodedBuffer(buffer, ctx) && token === this.activeSpeechToken) {
        this.speakLocal(formattedText, token, voiceId, onDone);
      }
    })();
  }

  public cancelSpeech(): void {
    this.activeSpeechToken += 1;
    this.clearFallbackTimer();
    this.stopActiveAiSource();
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Ignore
    }
  }

  public async requestWakeLock(): Promise<boolean> {
    try {
      if ('wakeLock' in navigator && navigator.wakeLock) {
        if (this.wakeLock && !this.wakeLock.released) {
          return true;
        }
        this.wakeLock = await navigator.wakeLock.request('screen');
        return true;
      }
    } catch {
      // Wake lock may be denied in background or iframes
    }
    return false;
  }

  public async releaseWakeLock(): Promise<void> {
    try {
      if (this.wakeLock && !this.wakeLock.released) {
        await this.wakeLock.release();
      }
      this.wakeLock = null;
    } catch {
      // Ignore
    }
  }
}

export const audioCoach = new AudioCoachEngine();
