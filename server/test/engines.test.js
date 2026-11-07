import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateReading } from '../src/services/alerts.js';
import { computeRisks } from '../src/services/risk.js';
import { ruleBasedTriage } from '../src/services/triage.js';
import { haversineKm, zonedDateTime } from '../src/services/util.js';

describe('rule-based triage', () => {
  const cases = [
    ['Sudden slurred speech and face drooping on one side', 'emergency', 'stroke'],
    ['He fell in the bathroom and hit his head', 'emergency', null],
    ['Mild cough and cold', 'soon', null],
    ['Knee pain while climbing stairs', 'soon', 'physio-joint'],
    ['BP reading 190/125 and headache', 'emergency', null],
    ['Feeling a bit tired lately', 'routine', null],
    ['Wound is smelling and has pus', 'urgent', 'nurse-wound'],
  ];
  for (const [text, urgency, extra] of cases) {
    test(`"${text}" → ${urgency}`, () => {
      const r = ruleBasedTriage(text, { age: 72, conditions: [] });
      assert.equal(r.urgency, urgency);
      if (extra && extra.includes('-')) assert.equal(r.recommendedService, extra);
    });
  }

  test('fever is escalated for an older diabetic', () => {
    assert.equal(ruleBasedTriage('fever since morning', { age: 40, conditions: [] }).urgency, 'soon');
    assert.equal(ruleBasedTriage('fever since morning', { age: 70, conditions: ['Type 2 Diabetes'] }).urgency, 'urgent');
  });

  test('critical recent vitals escalate even a mild description', () => {
    const r = ruleBasedTriage('feeling tired', { age: 70, conditions: [], latestVitals: { spo2: 85 } });
    assert.equal(r.urgency, 'emergency');
  });

  test('"fall asleep" is not mistaken for a fall', () => {
    assert.notEqual(ruleBasedTriage('cannot fall asleep at night', { age: 70 }).urgency, 'urgent');
  });
});

describe('vital thresholds', () => {
  test('normal reading raises nothing', () => {
    assert.deepEqual(evaluateReading({ heart_rate: 75, systolic: 125, diastolic: 80, spo2: 97, glucose: 120 }), []);
  });
  test('hypertensive crisis is critical', () => {
    const [a] = evaluateReading({ systolic: 185, diastolic: 110 });
    assert.equal(a.severity, 'critical');
  });
  test('low sugar is critical', () => {
    assert.equal(evaluateReading({ glucose: 55 })[0].severity, 'critical');
  });
});

describe('predictive risk indicators', () => {
  const vitals = Array.from({ length: 10 }, () => ({ systolic: 165, heart_rate: 115, glucose: 260, spo2: 90 }));
  test('high-risk profile scores high with explained factors', () => {
    const risks = computeRisks({
      age: 78,
      conditions: ['hypertension', 'type 2 diabetes', 'atrial fibrillation'],
      vitals,
      adherence: { taken_recent: 10, due_recent: 20, taken_prev: 18, due_prev: 20 },
    });
    const byId = Object.fromEntries(risks.map((r) => [r.id, r]));
    assert.equal(byId.stroke.level, 'high');
    assert.equal(byId.diabetes.level, 'high');
    assert.equal(byId.adherence.level, 'high');
    assert.ok(byId.stroke.factors.every((f) => f.label && f.points > 0));
  });
  test('healthy profile scores low', () => {
    const risks = computeRisks({ age: 61, conditions: [], vitals: [{ systolic: 120, heart_rate: 70, glucose: 100, spo2: 98 }], adherence: { taken_recent: 0, due_recent: 0, taken_prev: 0, due_prev: 0 } });
    assert.ok(risks.every((r) => r.level === 'low'));
  });
});

describe('utilities', () => {
  test('haversine distance Bengaluru → Hyderabad ≈ 500 km', () => {
    const d = haversineKm(12.9716, 77.5946, 17.385, 78.4867);
    assert.ok(d > 490 && d < 510);
  });
  test('IST wall-clock conversion', () => {
    assert.equal(zonedDateTime('2026-10-25', '08:00', 'Asia/Kolkata').toISOString(), '2026-10-25T02:30:00.000Z');
  });
});

describe('voice check-in baseline', async () => {
  const { compareToBaseline } = await import('../src/services/voice.js');
  const prev = Array.from({ length: 5 }, () => ({ words_per_minute: 130, speech_ratio: 0.8, mean_pause_s: 0.4 }));
  test('needs three earlier check-ins before judging', () => {
    assert.deepEqual(compareToBaseline({ wordsPerMinute: 60, speechRatio: 0.3, meanPause: 2 }, prev.slice(0, 2)).flags, []);
  });
  test('a normal check-in raises no flags', () => {
    assert.deepEqual(compareToBaseline({ wordsPerMinute: 124, speechRatio: 0.78, meanPause: 0.45 }, prev).flags, []);
  });
  test('slower, broken-up speech is flagged against the person’s own baseline', () => {
    const r = compareToBaseline({ wordsPerMinute: 95, speechRatio: 0.55, meanPause: 0.9 }, prev);
    assert.deepEqual(r.flags.sort(), ['less_continuous_speech', 'longer_pauses', 'slower_speech']);
    assert.equal(r.baseline.wordsPerMinute, 130);
  });
});
