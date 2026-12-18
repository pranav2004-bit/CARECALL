import { db } from '../db/index.js';
import { ageFromDob, round } from './util.js';

/**
 * Predictive health indicators. These are transparent, rule-based screening scores built from
 * the patient's own data (profile, 30 days of vitals, medication adherence, interactions).
 * Every point added is listed as a factor so clinicians and families can see *why*.
 * They flag who needs attention sooner — they are not validated clinical risk calculators.
 */

const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const stdev = (xs) => {
  if (xs.length < 2) return null;
  const m = avg(xs);
  return Math.sqrt(avg(xs.map((x) => (x - m) ** 2)));
};
const quantile = (xs, q) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
};
const levelFor = (score) => (score >= 60 ? 'high' : score >= 30 ? 'moderate' : 'low');

function scoreCard(id, label, factors, { minData = true, note } = {}) {
  const score = Math.min(100, factors.reduce((s, f) => s + f.points, 0));
  return { id, label, score, level: levelFor(score), factors, confidence: minData ? 'normal' : 'limited', note };
}

export async function loadPatientData(patientId) {
  const profile = await db.one(
    `SELECT u.name, p.date_of_birth, p.conditions FROM users u
     LEFT JOIN patient_profiles p ON p.user_id = u.id WHERE u.id = $1`,
    [patientId],
  );
  const vitals = await db.many(
    `SELECT heart_rate, systolic, diastolic, spo2, glucose, temperature::float AS temperature,
            sleep_hours::float AS sleep_hours, fall_detected, recorded_at
     FROM vitals WHERE patient_id = $1 AND recorded_at > now() - interval '30 days' ORDER BY recorded_at`,
    [patientId],
  );
  const adherence = await db.one(
    `SELECT
       count(*) FILTER (WHERE status = 'taken' AND scheduled_for > now() - interval '14 days')::int AS taken_recent,
       count(*) FILTER (WHERE status IN ('taken','missed') AND scheduled_for > now() - interval '14 days')::int AS due_recent,
       count(*) FILTER (WHERE status = 'taken' AND scheduled_for <= now() - interval '14 days')::int AS taken_prev,
       count(*) FILTER (WHERE status IN ('taken','missed') AND scheduled_for <= now() - interval '14 days')::int AS due_prev
     FROM medication_doses WHERE patient_id = $1 AND scheduled_for > now() - interval '28 days'`,
    [patientId],
  );
  return {
    profile,
    age: ageFromDob(profile?.date_of_birth),
    conditions: (profile?.conditions ?? []).map((c) => c.toLowerCase()),
    vitals,
    adherence,
  };
}

export function adherenceRate(a) {
  return a.due_recent ? Math.round((a.taken_recent / a.due_recent) * 100) : null;
}

export function computeRisks({ age, conditions, vitals, adherence }) {
  const has = (...words) => conditions.some((c) => words.some((w) => c.includes(w)));
  const series = (key) => vitals.map((v) => v[key]).filter((x) => x !== null && x !== undefined);
  const sys = series('systolic');
  const hr = series('heart_rate');
  const glu = series('glucose');
  const spo2 = series('spo2');
  const avgSys = avg(sys);
  const avgHr = avg(hr);
  const avgGlu = avg(glu);
  const rate = adherenceRate(adherence);

  const ageFactor = (points75, points65, points60) =>
    age === null ? [] : age >= 75 ? [{ label: `Age ${age}`, points: points75 }] : age >= 65 ? [{ label: `Age ${age}`, points: points65 }] : age >= 60 ? [{ label: `Age ${age}`, points: points60 }] : [];

  // Stroke
  const stroke = [...ageFactor(20, 12, 8)];
  if (has('hypertens')) stroke.push({ label: 'Known hypertension', points: 15 });
  if (avgSys !== null && avgSys >= 160) stroke.push({ label: `Average systolic BP ${Math.round(avgSys)} mmHg (≥160)`, points: 25 });
  else if (avgSys !== null && avgSys >= 140) stroke.push({ label: `Average systolic BP ${Math.round(avgSys)} mmHg (≥140)`, points: 15 });
  if (has('diabet')) stroke.push({ label: 'Diabetes', points: 10 });
  if (has('atrial', 'afib', 'arrhythm')) stroke.push({ label: 'Atrial fibrillation / arrhythmia', points: 20 });
  if (has('stroke', 'tia')) stroke.push({ label: 'Previous stroke / TIA', points: 20 });
  if (rate !== null && rate < 80) stroke.push({ label: `Medication adherence ${rate}% (<80%)`, points: 10 });

  // Diabetes complications
  const diabetic = has('diabet');
  const diabetes = [];
  let diabetesNote;
  if (diabetic) {
    diabetes.push({ label: 'Diabetes diagnosis', points: 10 });
    if (avgGlu !== null && avgGlu > 250) diabetes.push({ label: `Average glucose ${Math.round(avgGlu)} mg/dL (>250)`, points: 35 });
    else if (avgGlu !== null && avgGlu > 180) diabetes.push({ label: `Average glucose ${Math.round(avgGlu)} mg/dL (>180)`, points: 25 });
    const sd = stdev(glu);
    if (sd !== null && sd > 50) diabetes.push({ label: `Large glucose swings (±${Math.round(sd)} mg/dL)`, points: 10 });
    if (glu.some((g) => g < 70)) diabetes.push({ label: 'Low-sugar episodes recorded', points: 15 });
    if (rate !== null && rate < 80) diabetes.push({ label: `Medication adherence ${rate}%`, points: 15 });
    if (has('kidney', 'ckd', 'neuropathy', 'retinopathy')) diabetes.push({ label: 'Existing diabetic complication', points: 20 });
    if (age !== null && age >= 70) diabetes.push({ label: `Age ${age}`, points: 10 });
  } else if (avgGlu !== null && avgGlu >= 200) {
    diabetes.push({ label: `Average glucose ${Math.round(avgGlu)} mg/dL without a diabetes diagnosis`, points: 40 });
    diabetesNote = 'Readings suggest possible undiagnosed diabetes — consider an HbA1c test.';
  } else {
    diabetesNote = 'No diabetes recorded.';
  }

  // Cardiac
  const cardiac = [...ageFactor(15, 10, 5)];
  if (has('heart', 'cardiac', 'coronary', 'cad', 'heart failure')) cardiac.push({ label: 'Known heart disease', points: 20 });
  if (avgHr !== null && (avgHr > 100 || avgHr < 50)) cardiac.push({ label: `Average heart rate ${Math.round(avgHr)} bpm`, points: 15 });
  const abnormalHr = hr.filter((h) => h > 110 || h < 50).length;
  if (abnormalHr) cardiac.push({ label: `${abnormalHr} abnormal heart-rate reading${abnormalHr > 1 ? 's' : ''}`, points: Math.min(20, abnormalHr * 5) });
  if (avgSys !== null && avgSys >= 140) cardiac.push({ label: 'Elevated blood pressure', points: 10 });
  const lowO2 = spo2.filter((s) => s < 92).length;
  if (lowO2) cardiac.push({ label: `${lowO2} low-oxygen reading${lowO2 > 1 ? 's' : ''}`, points: Math.min(15, lowO2 * 5) });
  if (diabetic) cardiac.push({ label: 'Diabetes', points: 5 });
  if (has('cholesterol', 'lipid')) cardiac.push({ label: 'High cholesterol', points: 10 });

  // Medication non-compliance
  const compliance = [];
  let complianceNote;
  if (rate === null) {
    complianceNote = 'No medication schedule recorded yet.';
  } else {
    if (rate < 70) compliance.push({ label: `Only ${rate}% of doses taken in the last 14 days`, points: 60 });
    else if (rate < 90) compliance.push({ label: `${rate}% of doses taken in the last 14 days`, points: 30 });
    const prevRate = adherence.due_prev ? Math.round((adherence.taken_prev / adherence.due_prev) * 100) : null;
    if (prevRate !== null && rate < prevRate - 10) compliance.push({ label: `Adherence falling (was ${prevRate}%)`, points: 15 });
    if (age !== null && age >= 75 && rate < 90) compliance.push({ label: 'Age 75+ (memory-related misses more common)', points: 5 });
    if (has('dementia', 'alzheim', 'memory')) compliance.push({ label: 'Memory impairment', points: 20 });
  }

  const enough = vitals.length >= 5;
  return [
    scoreCard('stroke', 'Stroke risk', stroke, { minData: enough }),
    scoreCard('diabetes', 'Diabetes complications', diabetes, { minData: enough, note: diabetesNote }),
    scoreCard('cardiac', 'Cardiac issues', cardiac, { minData: enough }),
    scoreCard('adherence', 'Medication non-compliance', compliance, { minData: rate !== null, note: complianceNote }),
  ];
}

/** Social-isolation signal from the last 14 days of human contact recorded on the platform. */
export async function lonelinessAssessment(patientId) {
  const counts = await db.one(
    `SELECT
       count(*) FILTER (WHERE kind = 'family_checkin')::int AS family_checkins,
       count(*) FILTER (WHERE kind = 'video_call')::int AS video_calls,
       count(*) FILTER (WHERE kind = 'companion_visit')::int AS companion_visits,
       count(*) FILTER (WHERE kind = 'visit')::int AS visits,
       max(created_at) FILTER (WHERE kind IN ('family_checkin','video_call','companion_visit','visit')) AS last_contact
     FROM interactions WHERE patient_id = $1 AND created_at > now() - interval '14 days'`,
    [patientId],
  );
  const lowMood = await db.one(
    `SELECT count(*)::int AS n FROM care_notes WHERE patient_id = $1 AND mood IN ('low','anxious','withdrawn')
     AND created_at > now() - interval '14 days'`,
    [patientId],
  );
  const contacts = counts.family_checkins + counts.video_calls + counts.companion_visits + counts.visits;
  const factors = [];
  if (contacts === 0) factors.push({ label: 'No recorded social contact in 14 days', points: 60 });
  else if (contacts <= 2) factors.push({ label: `Only ${contacts} social contact${contacts > 1 ? 's' : ''} in 14 days`, points: 35 });
  else if (contacts <= 4) factors.push({ label: `${contacts} social contacts in 14 days`, points: 15 });
  if (counts.family_checkins === 0) factors.push({ label: 'No family check-ins', points: 15 });
  if (lowMood.n) factors.push({ label: `Low mood noted by caregivers ${lowMood.n}×`, points: Math.min(30, lowMood.n * 10) });
  const card = scoreCard('loneliness', 'Loneliness risk', factors);
  const recommendations = [];
  if (card.level !== 'low') {
    if (counts.video_calls < 2) recommendations.push({ kind: 'video_call', text: 'Schedule a family video call this week' });
    if (counts.companion_visits === 0) recommendations.push({ kind: 'companion_visit', text: 'Book a companion visit (Senior Living Support)' });
    if (card.level === 'high') recommendations.push({ kind: 'family_alert', text: 'Family has been alerted to check in' });
  }
  return { ...card, counts, recommendations };
}

function linearTrend(points) {
  // points: [{ t: ms, y }] → slope per day and projection 30 days ahead.
  if (points.length < 4) return null;
  const t0 = points[0].t;
  const xs = points.map((p) => (p.t - t0) / 86_400_000);
  const ys = points.map((p) => p.y);
  const mx = avg(xs);
  const my = avg(ys);
  const den = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  if (!den) return null;
  const slope = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / den;
  const lastX = xs[xs.length - 1];
  const projected = my + slope * (lastX + 30 - mx);
  return { slopePerDay: round(slope, 2), projected30d: round(projected, 0) };
}

const METRICS = [
  { key: 'systolic', label: 'Systolic BP', unit: 'mmHg', normal: [90, 140] },
  { key: 'diastolic', label: 'Diastolic BP', unit: 'mmHg', normal: [60, 90] },
  { key: 'heart_rate', label: 'Heart rate', unit: 'bpm', normal: [55, 100] },
  { key: 'spo2', label: 'Oxygen (SpO₂)', unit: '%', normal: [94, 100] },
  { key: 'glucose', label: 'Blood glucose', unit: 'mg/dL', normal: [70, 180] },
  { key: 'sleep_hours', label: 'Sleep', unit: 'hrs', normal: [6, 9] },
];

/**
 * Digital Health Twin: a per-patient model of their *personal* baseline for each vital
 * (median and typical range over 30 days), how today compares with it, and where the
 * 30-day trend is heading if nothing changes.
 */
export async function healthTwin(patientId) {
  const data = await loadPatientData(patientId);
  const metrics = METRICS.map((m) => {
    const pts = data.vitals.filter((v) => v[m.key] !== null && v[m.key] !== undefined).map((v) => ({ t: new Date(v.recorded_at).getTime(), y: Number(v[m.key]) }));
    const ys = pts.map((p) => p.y);
    const latest = pts.at(-1) ?? null;
    const median = quantile(ys, 0.5);
    const p10 = quantile(ys, 0.1);
    const p90 = quantile(ys, 0.9);
    const trend = linearTrend(pts);
    let status = 'no_data';
    if (latest) {
      const outsideNormal = latest.y < m.normal[0] || latest.y > m.normal[1];
      const outsidePersonal = ys.length >= 5 && (latest.y < p10 || latest.y > p90);
      status = outsideNormal ? 'out_of_range' : outsidePersonal ? 'unusual_for_patient' : 'stable';
    }
    let projection = null;
    if (trend && trend.projected30d !== null) {
      const crosses = trend.projected30d < m.normal[0] || trend.projected30d > m.normal[1];
      projection = { ...trend, crossesNormalRange: crosses && median !== null && median >= m.normal[0] && median <= m.normal[1] };
    }
    return {
      key: m.key,
      label: m.label,
      unit: m.unit,
      normalRange: m.normal,
      readings: ys.length,
      latest: latest ? { value: latest.y, at: new Date(latest.t).toISOString() } : null,
      baseline: median === null ? null : { median: round(median, 0), low: round(p10, 0), high: round(p90, 0) },
      status,
      projection,
      series: pts.slice(-60).map((p) => ({ t: new Date(p.t).toISOString(), y: p.y })),
    };
  });
  const risks = computeRisks(data);
  const loneliness = await lonelinessAssessment(patientId);
  return {
    patient: { name: data.profile?.name, age: data.age, conditions: data.profile?.conditions ?? [] },
    adherenceRate: adherenceRate(data.adherence),
    metrics,
    risks: [...risks, loneliness],
    generatedAt: new Date().toISOString(),
  };
}
