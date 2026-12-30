import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COACH_VOICE_OPTIONS,
  getCoachVoicePreviewText,
  getLocalVoiceProfile,
} from './audioCoach.ts';
import {
  formatCoachSpeechText,
  isQuotaExceededError,
  isRepCountUtterance,
  parseQuotaRetryMs,
} from './speechFormatter.ts';

test('formatCoachSpeechText converts workout shorthand into natural Hebrew speech', () => {
  assert.equal(
    formatCoachSpeechText('Barbell Back Squat / Goblet Squat (סט 1/4). 8 חזרות. 40 ק״ג'),
    'Barbell Back Squat או Goblet Squat, סט 1 מתוך 4. 8 חזרות. 40 קילוגרם'
  );
  assert.equal(
    formatCoachSpeechText('מנוחה (90 שנ׳). הבא: Lying / Seated Leg Curl (סט 2/3)'),
    'מנוחה 90 שניות . הבא: Lying או Seated Leg Curl, סט 2 מתוך 3'.replace(' .', '.')
  );
});

test('isRepCountUtterance detects short rep numbers accurately', () => {
  assert.equal(isRepCountUtterance('1'), true);
  assert.equal(isRepCountUtterance('16'), true);
  assert.equal(isRepCountUtterance('50'), true);
  assert.equal(isRepCountUtterance('0'), false);
  assert.equal(isRepCountUtterance('51'), false);
  assert.equal(isRepCountUtterance('סט 1 מתוך 4'), false);
});

test('isQuotaExceededError and parseQuotaRetryMs handle Gemini 429 retry hints', () => {
  const errMsg =
    '429 Rate limit exceeded for model gemini-3.8-flash-lite-tts (limit: 10 requests per day on Free Tier). Please retry in 23h17m30s or upgrade your tier.';
  assert.equal(isQuotaExceededError(errMsg), true);
  assert.equal(isQuotaExceededError('Network timeout'), false);

  const expectedMs = (23 * 3600 + 17 * 60 + 30) * 1000;
  assert.equal(parseQuotaRetryMs(errMsg), expectedMs);
  assert.equal(parseQuotaRetryMs('Please retry in 5m10s'), (5 * 60 + 10) * 1000);
  assert.equal(parseQuotaRetryMs('No retry hint'), 60 * 60 * 1000);
});

test('all 4 coach voice personas have distinct local pitch, rate, and preview text', () => {
  assert.equal(COACH_VOICE_OPTIONS.length, 4);
  const pitches = new Set<number>();
  const rates = new Set<number>();
  const previews = new Set<string>();

  for (const opt of COACH_VOICE_OPTIONS) {
    const profile = getLocalVoiceProfile(opt.id);
    pitches.add(profile.pitch);
    rates.add(profile.rate);
    previews.add(getCoachVoicePreviewText(opt.id));
  }

  assert.equal(pitches.size, 4, 'Expected distinct pitch per coach voice persona');
  assert.equal(rates.size, 4, 'Expected distinct rate per coach voice persona');
  assert.equal(previews.size, 4, 'Expected distinct preview line per coach voice persona');
});
