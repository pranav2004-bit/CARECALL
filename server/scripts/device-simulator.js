#!/usr/bin/env node
/**
 * Wearable simulator — stands in for a real wristband / IoT bridge during development and demos.
 * It posts readings to the same endpoint a real device would use.
 *
 *   npm run simulate:device -- --key ccd_xxx [--url http://localhost:4000] [--every 5] [--scenario normal|fall|tachycardia|hypoxia|hypertension] [--count 0]
 *
 * Create the device key in the app: Health monitor → Connected devices → Connect device.
 */
const args = Object.fromEntries(
  process.argv
    .slice(2)
    .join(' ')
    .split('--')
    .filter(Boolean)
    .map((s) => {
      const [k, ...v] = s.trim().split(/\s+/);
      return [k, v.join(' ') || 'true'];
    }),
);

const key = args.key || process.env.DEVICE_KEY;
const base = (args.url || 'http://localhost:4000').replace(/\/$/, '');
const every = Number(args.every || 5) * 1000;
const scenario = args.scenario || 'normal';
const count = Number(args.count || 0);

if (!key) {
  console.error('Missing --key. Create a device in the app (Health monitor → Connected devices) and pass its key.');
  process.exit(1);
}

const jitter = (base0, spread) => Math.round(base0 + (Math.random() - 0.5) * 2 * spread);

function reading(i) {
  const r = { heartRate: jitter(76, 6), spo2: Math.min(100, jitter(97, 1)), systolic: jitter(128, 6), diastolic: jitter(80, 4) };
  if (scenario === 'tachycardia') r.heartRate = jitter(138, 4);
  if (scenario === 'hypoxia') r.spo2 = jitter(87, 1);
  if (scenario === 'hypertension') Object.assign(r, { systolic: jitter(184, 4), diastolic: jitter(112, 3) });
  // The fall scenario sends normal data, then a fall event on the third reading.
  if (scenario === 'fall' && i === 2) Object.assign(r, { fallDetected: true, heartRate: jitter(108, 4) });
  return r;
}

let i = 0;
async function tick() {
  const body = reading(i);
  try {
    const res = await fetch(`${base}/api/ingest/vitals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Key': key },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    const alerts = json.alerts?.length ? ` → alerts: ${json.alerts.map((a) => `${a.type} (${a.severity})`).join(', ')}` : '';
    console.log(`${new Date().toLocaleTimeString()}  ${res.status}  ${JSON.stringify(body)}${alerts}${res.ok ? '' : `  ${json.error ?? ''}`}`);
    if (res.status === 401) process.exit(1);
  } catch (err) {
    console.error(`Could not reach ${base}: ${err.message}`);
  }
  i += 1;
  if (count && i >= count) process.exit(0);
}

console.log(`Sending "${scenario}" readings to ${base} every ${every / 1000}s. Ctrl+C to stop.`);
tick();
setInterval(tick, every);
