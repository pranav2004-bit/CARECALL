import { config, twilioConfigured } from '../config.js';
import { db } from '../db/index.js';
import { sendEmail } from './email.js';
import { sendPush } from './push.js';
import { emitToUser } from './realtime.js';

/** Normalises Indian mobile numbers to E.164 (+91XXXXXXXXXX); leaves other E.164 numbers alone. */
export function toE164(phone) {
  if (!phone) return null;
  const digits = phone.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return digits;
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith('91')) return `+${digits}`;
  return null;
}

async function twilioRequest(resource, form) {
  const { accountSid, authToken } = config.twilio;
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${accountSid}/${resource}.json`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams(form),
    signal: AbortSignal.timeout(10_000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.message || `Twilio responded ${res.status}`);
  return json.sid;
}

const escapeXml = (s) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);

/**
 * Sends an SMS / WhatsApp message / voice call. Every attempt is logged in outbound_messages
 * so admins can see exactly what was (or could not be) delivered. Without Twilio credentials
 * the attempt is recorded as `not_configured` — nothing is pretended to have been sent.
 */
export async function sendExternal({ userId, phone, channel, body }) {
  const to = toE164(phone);
  if (!to) return null;
  let status = 'not_configured';
  let providerRef = null;
  let error = null;
  const { smsFrom, whatsappFrom } = config.twilio;
  const fromForChannel = channel === 'whatsapp' ? whatsappFrom : smsFrom;
  if (twilioConfigured() && fromForChannel) {
    try {
      if (channel === 'sms') providerRef = await twilioRequest('Messages', { To: to, From: smsFrom, Body: body });
      if (channel === 'whatsapp')
        providerRef = await twilioRequest('Messages', { To: `whatsapp:${to}`, From: `whatsapp:${whatsappFrom}`, Body: body });
      if (channel === 'voice')
        providerRef = await twilioRequest('Calls', {
          To: to,
          From: smsFrom,
          Twiml: `<Response><Say voice="Polly.Aditi">${escapeXml(body)}</Say><Pause length="1"/><Say voice="Polly.Aditi">${escapeXml(body)}</Say></Response>`,
        });
      status = 'sent';
    } catch (err) {
      status = 'failed';
      error = err.message;
    }
  }
  await db.query(
    `INSERT INTO outbound_messages (user_id, channel, to_number, body, status, provider_ref, error)
     VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [userId ?? null, channel, to, body, status, providerRef, error],
  );
  return status;
}

/**
 * In-app notification (persisted + pushed live over Socket.IO) plus a browser push to every
 * device the person enabled. Urgent events (sms / whatsapp / voice requested) and explicit
 * email requests also go out by email, and by SMS / WhatsApp / voice when Twilio is set up.
 * Email and push are free and sent in the background, so a slow mail server never delays an SOS.
 */
export async function notify(userIds, { kind, title, body, link = null }, channels = {}) {
  const ids = [...new Set(userIds.filter(Boolean))];
  const urgent = Boolean(channels.sms || channels.whatsapp || channels.voice);
  for (const userId of ids) {
    const row = await db.one(
      `INSERT INTO notifications (user_id, kind, title, body, link) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [userId, kind, title, body, link],
    );
    emitToUser(userId, 'notification', row);
    background(sendPush(userId, { title, body, link, urgent, tag: `${kind}-${row.id}` }));
    if (urgent || channels.email) {
      const user = await db.one('SELECT phone, email FROM users WHERE id = $1', [userId]);
      background(sendEmail({ userId, to: user?.email, subject: `CareCall: ${title}`, title, body, link }));
      const text = `CareCall: ${title}. ${body}`;
      if (channels.sms) await sendExternal({ userId, phone: user?.phone, channel: 'sms', body: text });
      if (channels.whatsapp) await sendExternal({ userId, phone: user?.phone, channel: 'whatsapp', body: text });
      if (channels.voice) await sendExternal({ userId, phone: user?.phone, channel: 'voice', body: `${title}. ${body}` });
    }
  }
}

/** Background sends are tracked so tests and shutdown can wait for them. */
const pending = new Set();
function background(promise) {
  const p = Promise.resolve(promise)
    .catch((err) => console.error('[notify] background send failed:', err.message))
    .finally(() => pending.delete(p));
  pending.add(p);
}
export const settleBackgroundSends = () => Promise.all([...pending]);

export async function adminIds() {
  return (await db.many(`SELECT id FROM users WHERE role = 'admin'`)).map((r) => r.id);
}
