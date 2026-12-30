/**
 * Pure utilities for natural Hebrew fitness voice narration and TTS quota handling.
 */

const MIN_COOLDOWN_MS = 60_000;
const MAX_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const DEFAULT_COOLDOWN_MS = 60 * 60 * 1000;

/**
 * Formats workout labels and cues into clean, natural-sounding Hebrew speech text
 * (avoids awkward punctuation like slashes, parentheses, and raw abbreviations).
 */
export function formatCoachSpeechText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  return trimmed
    // "(סט 1/4)" -> ", סט 1 מתוך 4"
    .replace(/\(\s*סט\s+(\d+)\s*\/\s*(\d+)\s*\)/g, ', סט $1 מתוך $2')
    // Bare "סט 1/4" -> "סט 1 מתוך 4"
    .replace(/סט\s+(\d+)\s*\/\s*(\d+)/g, 'סט $1 מתוך $2')
    // "30 שנ׳" or "30 שנ'" -> "30 שניות"
    .replace(/שנ[׳']/g, 'שניות')
    // "40 ק״ג" or "40 ק"ג" -> "40 קילוגרם"
    .replace(/ק[״"]ג/g, 'קילוגרם')
    // Replace slashes between alternatives with natural Hebrew "או"
    .replace(/\s*\/\s*/g, ' או ')
    // Remove stray parentheses
    .replace(/[()]/g, ' ')
    // Normalize repeated commas / dots and whitespace
    .replace(/\s+,/g, ',')
    .replace(/\s+\./g, '.')
    .replace(/,\s*,+/g, ',')
    .replace(/\.\s*\.+/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Identifies single-number rep count utterances ("1".."50") so rep counting
 * runs with instant zero-latency local voice without burning daily AI TTS quota.
 */
export function isRepCountUtterance(raw: string): boolean {
  const trimmed = raw.trim();
  if (!/^\d{1,2}$/.test(trimmed)) return false;
  const num = Number(trimmed);
  return num >= 1 && num <= 50;
}

/**
 * Detects whether an upstream TTS error indicates HTTP 429 / quota exhaustion.
 */
export function isQuotaExceededError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('429') ||
    lower.includes('rate limit') ||
    lower.includes('quota') ||
    lower.includes('resource_exhausted')
  );
}

/**
 * Parses Gemini retry hints like "23h17m30s", "5m12s", or "45s" into cooldown milliseconds.
 */
export function parseQuotaRetryMs(message: string): number {
  const hmsMatch = message.match(/(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?\s*(?:(\d+)\s*s)\b/i);
  if (hmsMatch && (hmsMatch[1] || hmsMatch[2] || hmsMatch[3])) {
    const hours = Number(hmsMatch[1] || 0);
    const minutes = Number(hmsMatch[2] || 0);
    const seconds = Number(hmsMatch[3] || 0);
    const totalMs = (hours * 3600 + minutes * 60 + seconds) * 1000;
    if (totalMs > 0) {
      return Math.max(MIN_COOLDOWN_MS, Math.min(MAX_COOLDOWN_MS, totalMs));
    }
  }
  return DEFAULT_COOLDOWN_MS;
}
