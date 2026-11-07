import { db } from '../db/index.js';
import { patientWatchers } from './access.js';
import { raiseAlert } from './alerts.js';
import { notify } from './notify.js';

/**
 * Voice check-ins: the person reads a short standard passage aloud; the browser measures
 * reading pace, how much of the time they were speaking, and their pauses (no audio leaves
 * the device). Each person's own baseline is learned from earlier check-ins, and a change
 * that persists across check-ins is flagged for a clinician to review.
 *
 * This is a screening signal, not a diagnosis. Slowing speech and longer pauses are
 * associated with cognitive decline, Parkinson's and low mood, but also with tiredness, a
 * cold or a noisy room — which is why a single check-in never raises an alert.
 */

export const PROMPTS = {
  morning: 'Good morning. Today I will drink enough water, take my medicines on time and go for a short walk in the evening.',
  garden: 'The garden behind our house has a mango tree, a small tulsi plant and a bench where we sit and talk after dinner.',
  market: 'On Sunday we went to the market and bought tomatoes, onions, bananas and fresh coriander for the week.',
};

const MIN_BASELINE = 3;
const BASELINE_SIZE = 10;
// A change must be at least this large against the person's own median to count.
export const LIMITS = { paceDrop: 0.2, speechRatioDrop: 0.2, pauseRise: 0.5 };

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Pure: compares one check-in with earlier ones (newest first). */
export function compareToBaseline(current, previous) {
  const base = previous.slice(0, BASELINE_SIZE);
  if (base.length < MIN_BASELINE) return { baseline: null, flags: [] };
  const baseline = {
    wordsPerMinute: median(base.map((c) => Number(c.words_per_minute))),
    speechRatio: median(base.map((c) => Number(c.speech_ratio))),
    meanPause: median(base.map((c) => Number(c.mean_pause_s))),
  };
  const flags = [];
  if (current.wordsPerMinute < baseline.wordsPerMinute * (1 - LIMITS.paceDrop)) flags.push('slower_speech');
  if (current.speechRatio < baseline.speechRatio * (1 - LIMITS.speechRatioDrop)) flags.push('less_continuous_speech');
  if (current.meanPause > baseline.meanPause * (1 + LIMITS.pauseRise) && current.meanPause - baseline.meanPause >= 0.15) flags.push('longer_pauses');
  return { baseline, flags };
}

export const FLAG_TEXT = {
  slower_speech: 'reading more slowly than usual',
  less_continuous_speech: 'speaking less continuously',
  longer_pauses: 'pausing longer than usual',
};

export async function recordVoiceCheckin(patientId, m, recordedBy) {
  const previous = await db.many(
    `SELECT words_per_minute, speech_ratio, mean_pause_s, flags FROM voice_checkins WHERE patient_id = $1 ORDER BY created_at DESC LIMIT 20`,
    [patientId],
  );
  const { baseline, flags } = compareToBaseline(m, previous);
  const row = await db.one(
    `INSERT INTO voice_checkins (patient_id, recorded_by, prompt_id, duration_s, words_per_minute, speech_ratio, pause_count, mean_pause_s, pitch_variability, flags)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [patientId, recordedBy, m.promptId, m.durationS, m.wordsPerMinute, m.speechRatio, m.pauseCount, m.meanPause, m.pitchVariability ?? null, flags],
  );
  // Alert only when the change persists: this check-in and at least one of the two before it.
  const persistent = flags.length > 0 && previous.slice(0, 2).some((p) => p.flags?.length);
  let alert = null;
  if (persistent) {
    const patient = await db.one('SELECT name FROM users WHERE id = $1', [patientId]);
    const what = flags.map((f) => FLAG_TEXT[f]).join(' and ');
    ({ alert } = await raiseAlert(patientId, {
      type: 'voice_change',
      severity: 'info',
      title: 'Change in speech pattern',
      message: `${patient.name} has been ${what} in recent voice check-ins. This can have everyday causes, but a doctor's review is worthwhile.`,
      data: { checkinId: row.id, flags },
    }));
    const watchers = await patientWatchers(patientId);
    await notify(watchers.map((w) => w.id), {
      kind: 'wellbeing',
      title: `Speech pattern change — ${patient.name}`,
      body: 'Consider booking a geriatric doctor visit to check memory, mood and movement.',
      link: '/book?service=doc-geriatric',
    });
  }
  return { checkin: row, baseline, flags, alert };
}
