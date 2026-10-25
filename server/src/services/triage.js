import { z } from 'zod';
import { azureOpenAIConfigured, config } from '../config.js';
import { evaluateReading } from './alerts.js';

export const URGENCY_ORDER = ['routine', 'soon', 'urgent', 'emergency'];
const maxUrgency = (a, b) => (URGENCY_ORDER.indexOf(a) >= URGENCY_ORDER.indexOf(b) ? a : b);

export const DISCLAIMER =
  'This is an automated triage aid, not a medical diagnosis. In an emergency call 112 (or 108 for an ambulance) without waiting.';

/**
 * Symptom rules. Each rule: phrases that trigger it, the urgency it implies, a plain-language
 * reason and the service that best fits. Phrases are matched on word boundaries against the
 * lower-cased description, so "chest pain" matches "severe chest pain since morning".
 */
const RULES = [
  // ── Emergency red flags ────────────────────────────────────────────────────
  { id: 'chest_pain', urgency: 'emergency', service: 'doc-gp', terms: ['chest pain', 'chest pressure', 'chest tightness', 'pain in chest', 'heart attack', 'pain radiating to arm', 'pain in left arm'], reason: 'Chest pain or pressure can signal a heart attack.' },
  { id: 'breathing', urgency: 'emergency', service: 'doc-gp', terms: ['difficulty breathing', 'cannot breathe', "can't breathe", 'not able to breathe', 'shortness of breath', 'breathless', 'gasping', 'choking', 'blue lips'], reason: 'Severe breathing difficulty needs emergency care.' },
  { id: 'stroke', urgency: 'emergency', service: 'doc-geriatric', terms: ['face drooping', 'face droop', 'slurred speech', 'slurring', 'weakness on one side', 'numbness on one side', 'one side weak', 'cannot lift arm', 'sudden confusion', 'stroke', 'paralysis', 'sudden loss of vision'], reason: 'These are warning signs of a stroke (BE-FAST) — every minute matters.' },
  { id: 'unconscious', urgency: 'emergency', service: 'doc-gp', terms: ['unconscious', 'not responding', 'unresponsive', 'fainted', 'passed out', 'collapsed', 'blacked out'], reason: 'Loss of consciousness requires immediate assessment.' },
  { id: 'seizure', urgency: 'emergency', service: 'doc-gp', terms: ['seizure', 'fits', 'convulsion'], reason: 'Seizures need urgent medical attention.' },
  { id: 'bleeding', urgency: 'emergency', service: 'nurse-wound', terms: ['heavy bleeding', 'severe bleeding', 'bleeding a lot', 'vomiting blood', 'coughing blood', 'blood in vomit'], reason: 'Heavy bleeding can quickly become life-threatening.' },
  { id: 'head_injury', urgency: 'emergency', service: 'doc-gp', terms: ['head injury', 'hit his head', 'hit her head', 'hit my head', 'fell and cannot get up', "can't get up", 'hip fracture', 'broken bone'], reason: 'A fall with head injury or inability to get up needs emergency evaluation.' },
  { id: 'anaphylaxis', urgency: 'emergency', service: 'doc-gp', terms: ['swelling of face', 'swollen throat', 'throat swelling', 'tongue swelling', 'severe allergic'], reason: 'Facial or throat swelling may be a severe allergic reaction.' },
  { id: 'self_harm', urgency: 'emergency', service: 'doc-gp', terms: ['suicidal', 'want to die', 'kill myself', 'overdose', 'poisoning', 'swallowed poison'], reason: 'Risk of self-harm or poisoning — get immediate help (Tele-MANAS: 14416).' },

  // ── Urgent: doctor at home within a few hours ─────────────────────────────
  { id: 'dizziness', urgency: 'urgent', service: 'doc-geriatric', terms: ['dizziness', 'dizzy', 'giddiness', 'giddy', 'vertigo', 'lightheaded', 'light headed', 'room spinning'], reason: 'Dizziness in older adults is a common precursor to falls and can indicate BP or heart-rhythm problems.' },
  { id: 'high_bp', urgency: 'urgent', service: 'doc-geriatric', terms: ['high blood pressure', 'high bp', 'bp is high', 'bp high', 'hypertension', 'pressure is high'], reason: 'Raised blood pressure with symptoms should be checked by a doctor today.' },
  { id: 'high_fever', urgency: 'urgent', service: 'doc-gp', terms: ['high fever', 'fever 103', 'fever 104', '103 degrees', '104 degrees', 'fever for 3 days', 'fever since 3 days', 'fever with chills', 'shivering'], reason: 'High or persistent fever needs a doctor to rule out infection.' },
  { id: 'vomiting', urgency: 'urgent', service: 'doc-gp', terms: ['vomiting', 'diarrhoea', 'diarrhea', 'loose motions', 'dehydrated', 'dehydration', 'not drinking water'], reason: 'Vomiting or diarrhoea can dehydrate older adults quickly.' },
  { id: 'hypoglycemia', urgency: 'urgent', service: 'doc-gp', terms: ['low sugar', 'sugar dropped', 'hypoglycemia', 'sweating and shaking', 'sugar is very high', 'very high sugar'], reason: 'Blood sugar swings need prompt correction.' },
  { id: 'fall', urgency: 'urgent', service: 'doc-geriatric', terms: ['fell', 'fell down', 'had a fall', 'a fall', 'slipped', 'fell in bathroom'], reason: 'Any fall in an older adult should be assessed for hidden injury.' },
  { id: 'palpitations', urgency: 'urgent', service: 'doc-gp', terms: ['palpitations', 'heart racing', 'irregular heartbeat', 'heart beating fast'], reason: 'Palpitations may indicate a heart-rhythm problem.' },
  { id: 'confusion', urgency: 'urgent', service: 'doc-geriatric', terms: ['confused', 'confusion', 'disoriented', 'not recognising', 'not recognizing', 'memory getting worse'], reason: 'New or worsening confusion can be caused by infection, dehydration or medication.' },
  { id: 'urinary_retention', urgency: 'urgent', service: 'nurse-catheter', terms: ['cannot pass urine', 'not passing urine', 'catheter blocked', 'catheter leaking', 'blood in urine'], reason: 'Urinary blockage or bleeding needs same-day attention.' },
  { id: 'wound_infection', urgency: 'urgent', service: 'nurse-wound', terms: ['wound infected', 'pus', 'wound smelling', 'bed sore', 'bedsore', 'pressure sore', 'stitches opened'], reason: 'Infected wounds or pressure sores need professional dressing.' },
  { id: 'severe_pain', urgency: 'urgent', service: 'doc-gp', terms: ['severe pain', 'unbearable pain', 'severe abdominal pain', 'severe stomach pain', 'severe headache', 'worst headache'], reason: 'Severe pain should be evaluated the same day.' },

  // ── Soon: within 24–48 hours ──────────────────────────────────────────────
  { id: 'fever', urgency: 'soon', service: 'doc-gp', terms: ['fever', 'temperature', 'body pain', 'cold', 'cough', 'sore throat', 'flu'], reason: 'Mild fever or cold symptoms can usually be reviewed by video or a routine visit.' },
  { id: 'joint_pain', urgency: 'soon', service: 'physio-joint', terms: ['joint pain', 'knee pain', 'back pain', 'neck pain', 'shoulder pain', 'stiffness', 'arthritis'], reason: 'Joint and back pain respond well to home physiotherapy.' },
  { id: 'mobility', urgency: 'soon', service: 'physio-mobility', terms: ['difficulty walking', 'unsteady', 'balance problem', 'weak legs', 'cannot climb stairs', 'mobility'], reason: 'Mobility problems raise fall risk — a physiotherapist can help.' },
  { id: 'rehab', urgency: 'soon', service: 'physio-post-surgery', terms: ['after surgery', 'post surgery', 'post-surgery', 'knee replacement', 'hip replacement', 'operation'], reason: 'Post-operative recovery is faster with guided rehabilitation.' },
  { id: 'sugar_monitoring', urgency: 'soon', service: 'diag-diabetes', terms: ['sugar', 'diabetes', 'diabetic', 'hba1c'], reason: 'Regular sugar monitoring keeps diabetes under control.' },
  { id: 'tests', urgency: 'soon', service: 'diag-blood', terms: ['blood test', 'test report', 'checkup', 'check up', 'lab test'], reason: 'Home sample collection is available for routine tests.' },
  { id: 'injection', urgency: 'soon', service: 'nurse-injection', terms: ['injection', 'insulin', 'iv', 'drip', 'dressing'], reason: 'A nurse can administer this at home.' },
  { id: 'mood', urgency: 'soon', service: 'doc-geriatric', terms: ['lonely', 'sad', 'depressed', 'anxious', 'anxiety', 'not sleeping', 'insomnia', 'not eating', 'loss of appetite'], reason: 'Changes in mood, sleep or appetite deserve a gentle check-in with a doctor.' },
  { id: 'general', urgency: 'routine', service: 'doc-gp', terms: ['weakness', 'tired', 'fatigue', 'constipation', 'acidity', 'gas', 'rash', 'itching', 'burning urine'], reason: 'These symptoms can be reviewed in a routine consultation.' },
];

const ACTIONS = {
  emergency: 'Call 112 / 108 now or press SOS. Do not wait for a home visit.',
  urgent: 'Book a doctor home visit within the next few hours.',
  soon: 'Book a visit or video consultation within 24–48 hours.',
  routine: 'A routine consultation or video call is appropriate. Keep monitoring.',
};

const CARE_STEPS = {
  chest_pain: ['Help them sit upright and rest; loosen tight clothing.', 'If they have prescribed nitroglycerin/sorbitrate, they may take it as directed.', 'Do not let them walk or drive.'],
  breathing: ['Keep them sitting upright near fresh air.', 'Use their prescribed inhaler or oxygen if available.'],
  stroke: ['Note the time symptoms started — doctors will ask.', 'Do not give food, water or medicines by mouth.', 'Lay them on their side if drowsy.'],
  unconscious: ['Check breathing; place them in the recovery position.', 'Start CPR only if not breathing and you are trained.'],
  bleeding: ['Apply firm pressure with a clean cloth.', 'Keep the injured part raised if possible.'],
  head_injury: ['Do not try to lift them if they cannot move comfortably.', 'Keep them warm and still until help arrives.'],
  dizziness: ['Have them sit or lie down immediately to prevent a fall.', 'Check blood pressure if you have a monitor.', 'Offer water unless they are on fluid restriction.'],
  high_bp: ['Let them rest quietly for 10 minutes, then re-measure.', 'Confirm today’s BP medicines were taken — do not double the dose.'],
  fall: ['Check for pain, swelling or inability to bear weight before helping them up.'],
  vomiting: ['Give small, frequent sips of ORS.'],
  hypoglycemia: ['If sugar is low and they are awake, give glucose, sugar or juice.'],
  fever: ['Encourage fluids and rest; record temperature twice a day.'],
};

function normalise(text) {
  return ` ${text.toLowerCase().replace(/[^a-z0-9/'\s]/g, ' ').replace(/\s+/g, ' ')} `;
}

function matchRules(text) {
  const haystack = normalise(text);
  const hits = [];
  for (const rule of RULES) {
    const term = rule.terms.find((t) => haystack.includes(` ${t} `) || haystack.includes(` ${t}s `));
    if (term) hits.push({ ...rule, term });
  }
  // A specific fall rule (head injury) supersedes the generic "fall" match.
  if (hits.some((h) => h.id === 'head_injury')) return hits.filter((h) => h.id !== 'fall');
  return hits;
}

/** Extracts a blood-pressure reading like "180/110" from free text. */
function bpFromText(text) {
  const m = text.match(/\b(\d{2,3})\s*\/\s*(\d{2,3})\b/);
  if (!m) return null;
  const systolic = Number(m[1]);
  const diastolic = Number(m[2]);
  if (systolic < 70 || systolic > 260 || diastolic < 40 || diastolic > 160) return null;
  return { systolic, diastolic };
}

/**
 * Deterministic triage. Always runs — on its own when no LLM is configured, and as a
 * safety floor underneath the LLM otherwise.
 */
export function ruleBasedTriage(text, context = {}) {
  const { age = null, conditions = [], latestVitals = null } = context;
  const hits = matchRules(text);
  const reasons = [];
  let urgency = 'routine';
  let service = age !== null && age >= 60 ? 'doc-geriatric' : 'doc-gp';

  if (hits.length) {
    const top = hits.reduce((a, b) => (URGENCY_ORDER.indexOf(b.urgency) > URGENCY_ORDER.indexOf(a.urgency) ? b : a));
    urgency = top.urgency;
    service = top.service;
    for (const h of hits) reasons.push(h.reason);
  } else {
    reasons.push('No specific warning signs were recognised in the description.');
  }

  const bp = bpFromText(text);
  if (bp) {
    const flags = evaluateReading(bp);
    const critical = flags.find((f) => f.severity === 'critical');
    if (critical) {
      urgency = maxUrgency(urgency, 'emergency');
      reasons.push(`A reading of ${bp.systolic}/${bp.diastolic} mmHg is in the hypertensive-crisis range.`);
    } else if (flags.length) {
      urgency = maxUrgency(urgency, 'urgent');
      reasons.push(`A reading of ${bp.systolic}/${bp.diastolic} mmHg is above the safe range.`);
      service = 'doc-geriatric';
    }
  }

  const lowerConditions = conditions.map((c) => c.toLowerCase());
  const has = (word) => lowerConditions.some((c) => c.includes(word));
  const ids = new Set(hits.map((h) => h.id));
  if (age !== null && age >= 60 && urgency === 'soon' && ids.has('fever') && (has('diabet') || has('copd') || has('heart') || age >= 75)) {
    urgency = 'urgent';
    reasons.push('Fever in an older adult with chronic illness can progress quickly, so we raised the priority.');
  }
  if (ids.has('dizziness') && has('hypertens')) {
    reasons.push('Dizziness with known hypertension may mean BP is too high or medicines need adjusting.');
  }
  if (ids.has('dizziness') && has('diabet')) {
    reasons.push('In diabetes, dizziness can also be a sign of low blood sugar — check sugar if possible.');
  }

  if (latestVitals) {
    for (const flag of evaluateReading(latestVitals)) {
      urgency = maxUrgency(urgency, flag.severity === 'critical' ? 'emergency' : 'urgent');
      reasons.push(`Recent monitoring: ${flag.message}`);
    }
  }

  const careSteps = [...new Set(hits.flatMap((h) => CARE_STEPS[h.id] ?? []))].slice(0, 5);
  const recommendedMode = urgency === 'routine' || (urgency === 'soon' && !['physio-joint', 'physio-mobility', 'physio-post-surgery', 'diag-diabetes', 'diag-blood', 'nurse-injection'].includes(service)) ? 'video' : 'home';

  return {
    urgency,
    recommendedAction: ACTIONS[urgency],
    recommendedService: service,
    recommendedMode,
    reasons: [...new Set(reasons)],
    careSteps,
    matchedSymptoms: hits.map((h) => h.term),
    summary: null,
  };
}

const LlmSchema = z.object({
  urgency: z.enum(['routine', 'soon', 'urgent', 'emergency']),
  summary: z.string().max(600),
  reasons: z.array(z.string().max(300)).max(6),
  careSteps: z.array(z.string().max(300)).max(5),
  recommendedService: z.string(),
});

async function llmTriage(text, context, serviceCodes) {
  const { endpoint, apiKey, deployment, apiVersion } = config.azureOpenAI;
  const url = `${endpoint.replace(/\/$/, '')}/openai/deployments/${deployment}/chat/completions?api-version=${apiVersion}`;
  const system = [
    'You are the triage assistant of CareCall, an Indian home-healthcare service for older adults.',
    'Given a symptom description and patient context, assess urgency for a home-care setting.',
    'Urgency levels: emergency (call ambulance now), urgent (doctor within hours), soon (24-48h), routine.',
    'Be conservative: when in doubt choose the higher urgency. Never give a diagnosis or prescribe drugs.',
    `recommendedService must be one of: ${serviceCodes.join(', ')}.`,
    'Respond with JSON only: {"urgency","summary","reasons":[...],"careSteps":[...],"recommendedService"}.',
    'summary: 1-2 empathetic sentences addressed to the family. careSteps: safe first-aid style steps only.',
  ].join(' ');
  const user = JSON.stringify({ description: text, age: context.age, conditions: context.conditions, latestVitals: context.latestVitals });
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'api-key': apiKey },
    body: JSON.stringify({
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      temperature: 0.2,
      max_tokens: 700,
      response_format: { type: 'json_object' },
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Azure OpenAI responded ${res.status}`);
  const json = await res.json();
  const parsed = LlmSchema.parse(JSON.parse(json.choices?.[0]?.message?.content ?? '{}'));
  if (!serviceCodes.includes(parsed.recommendedService)) parsed.recommendedService = null;
  return parsed;
}

/**
 * Full triage: rules always; Azure OpenAI on top when configured. The final urgency is the
 * higher of the two so a model mistake can never downgrade a red flag.
 */
export async function triage(text, context, serviceCodes) {
  const rules = ruleBasedTriage(text, context);
  if (!azureOpenAIConfigured()) {
    return { ...rules, engine: 'rules', disclaimer: DISCLAIMER };
  }
  try {
    const ai = await llmTriage(text, context, serviceCodes);
    const urgency = maxUrgency(ai.urgency, rules.urgency);
    return {
      ...rules,
      urgency,
      recommendedAction: ACTIONS[urgency],
      recommendedService: URGENCY_ORDER.indexOf(rules.urgency) > URGENCY_ORDER.indexOf(ai.urgency) ? rules.recommendedService : ai.recommendedService || rules.recommendedService,
      summary: ai.summary,
      reasons: [...new Set([...ai.reasons, ...rules.reasons.filter((r) => !r.startsWith('No specific'))])].slice(0, 6),
      careSteps: [...new Set([...rules.careSteps, ...ai.careSteps])].slice(0, 5),
      engine: 'azure-openai',
      disclaimer: DISCLAIMER,
    };
  } catch (err) {
    if (!config.isTest) console.warn('[triage] Azure OpenAI unavailable, using rules:', err.message);
    return { ...rules, engine: 'rules', engineNote: 'AI service unavailable — safety rules used', disclaimer: DISCLAIMER };
  }
}
