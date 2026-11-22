import nodemailer from 'nodemailer';
import { config, smtpConfigured } from '../config.js';
import { db } from '../db/index.js';

/**
 * Email alerts over SMTP: free with a Gmail app password (about 500 a day) or the free plans
 * of Brevo, Mailjet or Zoho. Without SMTP settings the attempt is logged as `not_configured`.
 */
let transport;
function getTransport() {
  transport ??= nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.port === 465,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
  return transport;
}

const escapeHtml = (s) => String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c]);

export function renderAlertEmail({ title, body, link }) {
  const url = link && config.publicUrl ? `${config.publicUrl}${link}` : null;
  const text = `${title}\n\n${body}${url ? `\n\nOpen in CareCall: ${url}` : ''}\n\n— CareCall`;
  const button = url
    ? `<p style="margin:20px 0 0"><a href="${escapeHtml(url)}" style="display:inline-block;background:#1f5f52;color:#fff;text-decoration:none;padding:12px 18px;border-radius:8px;font-weight:700">Open in CareCall</a></p>`
    : '';
  const html = `<!doctype html><html><body style="margin:0;background:#f4f1ea;font-family:Arial,Helvetica,sans-serif;color:#1d2a26">
<div style="max-width:520px;margin:0 auto;padding:24px">
<div style="font-weight:700;font-size:18px;color:#1f5f52;margin-bottom:16px">CareCall</div>
<div style="background:#fff;border-radius:12px;padding:20px 22px;border:1px solid #e3ddd0">
<h1 style="font-size:20px;margin:0 0 10px">${escapeHtml(title)}</h1>
<p style="font-size:16px;line-height:1.5;margin:0">${escapeHtml(body)}</p>
${button}
</div>
<p style="font-size:12px;color:#6b746f;margin-top:16px">You get this email because you are part of a CareCall care circle.</p>
</div></body></html>`;
  return { text, html };
}

export async function sendEmail({ userId, to, subject, title, body, link }) {
  if (!to) return null;
  let status = 'not_configured';
  let providerRef = null;
  let error = null;
  if (smtpConfigured()) {
    try {
      const { text, html } = renderAlertEmail({ title, body, link });
      const info = await getTransport().sendMail({ from: config.smtp.from, to, subject, text, html });
      providerRef = info.messageId ?? null;
      status = 'sent';
    } catch (err) {
      status = 'failed';
      error = err.message;
    }
  }
  await db.query(
    `INSERT INTO outbound_messages (user_id, channel, to_number, body, status, provider_ref, error) VALUES ($1,'email',$2,$3,$4,$5,$6)`,
    [userId ?? null, to, `${subject}\n${body}`, status, providerRef, error],
  );
  return status;
}
