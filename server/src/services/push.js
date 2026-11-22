import webpush from 'web-push';
import { config } from '../config.js';
import { db } from '../db/index.js';

/**
 * Browser push notifications (Web Push with VAPID): free, no account needed. Works on
 * Android Chrome, desktop browsers and iPhones (iOS 16.4+) once CareCall is added to the
 * home screen. If VAPID keys are not configured, a key pair is generated once and kept in
 * the database so subscriptions survive restarts.
 */
let keysPromise;

export function vapidKeys() {
  if (config.vapid.publicKey && config.vapid.privateKey) {
    return Promise.resolve({ publicKey: config.vapid.publicKey, privateKey: config.vapid.privateKey });
  }
  keysPromise ??= (async () => {
    const existing = await db.one(`SELECT value FROM app_settings WHERE key = 'vapid'`);
    if (existing) return existing.value;
    const generated = webpush.generateVAPIDKeys();
    await db.query(`INSERT INTO app_settings (key, value) VALUES ('vapid', $1) ON CONFLICT (key) DO NOTHING`, [JSON.stringify(generated)]);
    return (await db.one(`SELECT value FROM app_settings WHERE key = 'vapid'`)).value;
  })().catch((err) => {
    keysPromise = undefined;
    throw err;
  });
  return keysPromise;
}

/** Test hook: forget cached keys (each test database generates its own). */
export const resetVapidCache = () => {
  keysPromise = undefined;
};

export async function saveSubscription(userId, sub, userAgent) {
  await db.query(
    `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, user_agent = EXCLUDED.user_agent`,
    [userId, sub.endpoint, sub.keys.p256dh, sub.keys.auth, userAgent?.slice(0, 300) ?? null],
  );
}

export async function removeSubscription(userId, endpoint) {
  await db.query('DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2', [userId, endpoint]);
}

/** Sends to every device the user enabled. Expired subscriptions are removed. Returns the number delivered. */
export async function sendPush(userId, { title, body, link, urgent = false, tag }) {
  const subs = await db.many('SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = $1', [userId]);
  if (!subs.length) return 0;
  const keys = await vapidKeys();
  const payload = JSON.stringify({ title, body, link: link || '/', urgent, tag });
  let delivered = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
        vapidDetails: { subject: config.vapid.subject, publicKey: keys.publicKey, privateKey: keys.privateKey },
        TTL: urgent ? 3600 : 24 * 3600,
        urgency: urgent ? 'high' : 'normal',
        timeout: 10_000,
      });
      delivered += 1;
      await db.query('UPDATE push_subscriptions SET last_used_at = now() WHERE id = $1', [s.id]);
    } catch (err) {
      if (err?.statusCode === 404 || err?.statusCode === 410) await db.query('DELETE FROM push_subscriptions WHERE id = $1', [s.id]);
      else console.error('[push] send failed:', err?.statusCode ?? '', err?.body ?? err?.message);
    }
  }
  return delivered;
}
