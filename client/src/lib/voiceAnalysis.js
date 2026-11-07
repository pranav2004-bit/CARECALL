/**
 * Speech measurements from a recorded reading of a known passage, computed in the browser
 * (no audio is uploaded). Pure functions so they can be checked without a microphone.
 */

/** Fundamental frequency of one frame by autocorrelation, or null when not voiced. */
export function detectPitch(samples, sampleRate, minHz = 75, maxHz = 400) {
  const n = samples.length;
  let energy = 0;
  for (let i = 0; i < n; i++) energy += samples[i] * samples[i];
  if (energy / n < 1e-5) return null;
  const minLag = Math.floor(sampleRate / maxHz);
  const maxLag = Math.min(Math.floor(sampleRate / minHz), n - 1);
  let bestLag = -1;
  let best = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    for (let i = 0; i + lag < n; i++) sum += samples[i] * samples[i + lag];
    const r = sum / energy;
    if (r > best) {
      best = r;
      bestLag = lag;
    }
  }
  return best > 0.5 && bestLag > 0 ? sampleRate / bestLag : null;
}

const percentile = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))];
};

/**
 * frames: [{ db, pitch }] sampled every `hopMs`. Returns the measurements sent to the server,
 * or { error } when the recording cannot be measured reliably.
 */
export function analyseReading(frames, { hopMs, wordCount }) {
  if (frames.length < 40) return { error: 'The recording was too short. Read the whole sentence, then press Stop.' };
  const dbs = frames.map((f) => f.db);
  const noise = percentile(dbs, 0.15);
  const loud = percentile(dbs, 0.95);
  if (loud - noise < 15) return { error: 'We could not hear clear speech. Move closer to the microphone or find a quieter room.' };
  const threshold = noise + Math.max(10, (loud - noise) * 0.35);
  // Voiced if above threshold; bridge gaps under 150 ms (the space between syllables).
  const voiced = dbs.map((d) => d > threshold);
  const bridge = Math.round(150 / hopMs);
  for (let i = 0; i < voiced.length; i++) {
    if (!voiced[i]) continue;
    for (let j = 1; j <= bridge && i + j < voiced.length; j++) {
      if (voiced[i + j]) {
        for (let k = 1; k < j; k++) voiced[i + k] = true;
        break;
      }
    }
  }
  const first = voiced.indexOf(true);
  const last = voiced.lastIndexOf(true);
  if (first < 0 || last - first < 20) return { error: 'We could not hear clear speech. Please try again.' };

  const minPause = Math.round(250 / hopMs);
  const pauses = [];
  let run = 0;
  let voicedFrames = 0;
  for (let i = first; i <= last; i++) {
    if (voiced[i]) {
      voicedFrames++;
      if (run >= minPause) pauses.push(run);
      run = 0;
    } else run++;
  }
  const activeS = ((last - first + 1) * hopMs) / 1000;
  const pitches = frames.slice(first, last + 1).map((f) => f.pitch).filter((p) => p != null);
  let pitchVariability = null;
  if (pitches.length >= 10) {
    const lo = percentile(pitches, 0.1);
    const hi = percentile(pitches, 0.9);
    const kept = pitches.filter((p) => p >= lo && p <= hi);
    const mean = kept.reduce((s, p) => s + p, 0) / kept.length;
    pitchVariability = Math.round(Math.sqrt(kept.reduce((s, p) => s + (p - mean) ** 2, 0) / kept.length) * 10) / 10;
  }
  const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;
  return {
    durationS: round(activeS, 2),
    wordsPerMinute: round((wordCount / activeS) * 60, 1),
    speechRatio: round(voicedFrames / (last - first + 1), 3),
    pauseCount: pauses.length,
    meanPause: pauses.length ? round((pauses.reduce((s, p) => s + p, 0) * hopMs) / pauses.length / 1000, 2) : 0,
    pitchVariability,
  };
}
