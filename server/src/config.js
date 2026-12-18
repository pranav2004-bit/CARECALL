import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(here, '..');

dotenv.config({ path: path.join(SERVER_ROOT, '.env'), quiet: true });

const env = process.env;
const isProduction = env.NODE_ENV === 'production';
const isTest = env.NODE_ENV === 'test';

function required(name, devFallback) {
  const value = env[name];
  if (value) return value;
  if (isProduction) throw new Error(`Missing required environment variable ${name}`);
  return devFallback;
}

export const config = {
  isProduction,
  isTest,
  port: Number(env.PORT || 4000),
  // Comma-separated list of browser origins allowed to call the API (dev: Vite on 5173).
  corsOrigins: (env.CORS_ORIGINS || 'http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean),
  jwtSecret: required('JWT_SECRET', 'dev-only-secret-change-me'),
  jwtTtlHours: Number(env.JWT_TTL_HOURS || 72),
  // When DATABASE_URL is set we connect to a real PostgreSQL server; otherwise an
  // embedded PGlite instance (PostgreSQL compiled to WASM) persists to dataDir.
  databaseUrl: env.DATABASE_URL || '',
  dataDir: path.resolve(SERVER_ROOT, env.DATA_DIR || 'data'),
  uploadDir: path.resolve(SERVER_ROOT, env.UPLOAD_DIR || 'uploads'),
  // 'database' keeps uploaded files in PostgreSQL (survives free hosts that wipe their disk
  // on restart); 'disk' writes them to uploadDir.
  fileStorage: env.FILE_STORAGE === 'disk' ? 'disk' : 'database',
  // Public address of the portal, used for links in emails.
  publicUrl: (env.PUBLIC_URL || '').replace(/\/$/, ''),
  clientDist: path.resolve(SERVER_ROOT, '..', 'client', 'dist'),
  azureOpenAI: {
    endpoint: env.AZURE_OPENAI_ENDPOINT || '',
    apiKey: env.AZURE_OPENAI_API_KEY || '',
    deployment: env.AZURE_OPENAI_DEPLOYMENT || '',
    apiVersion: env.AZURE_OPENAI_API_VERSION || '2024-10-21',
  },
  twilio: {
    accountSid: env.TWILIO_ACCOUNT_SID || '',
    authToken: env.TWILIO_AUTH_TOKEN || '',
    smsFrom: env.TWILIO_SMS_FROM || '',
    whatsappFrom: env.TWILIO_WHATSAPP_FROM || '',
  },
  // Email alerts over any SMTP server (Gmail app password, Brevo, Mailjet, Zoho…).
  smtp: {
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT || 587),
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.SMTP_FROM || env.SMTP_USER || '',
  },
  // Browser push. Keys are generated and stored in the database when not set here.
  vapid: {
    publicKey: env.VAPID_PUBLIC_KEY || '',
    privateKey: env.VAPID_PRIVATE_KEY || '',
    subject: env.VAPID_SUBJECT || 'mailto:alerts@carecall.local',
  },
  razorpay: {
    keyId: env.RAZORPAY_KEY_ID || '',
    keySecret: env.RAZORPAY_KEY_SECRET || '',
    webhookSecret: env.RAZORPAY_WEBHOOK_SECRET || '',
  },
  // Doses still pending this many minutes after their scheduled time become "missed".
  missedDoseGraceMinutes: Number(env.MISSED_DOSE_GRACE_MINUTES || 60),
  schedulerIntervalMs: Number(env.SCHEDULER_INTERVAL_MS || 60_000),
  timezone: env.APP_TIMEZONE || 'Asia/Kolkata',
};

export const azureOpenAIConfigured = () =>
  Boolean(config.azureOpenAI.endpoint && config.azureOpenAI.apiKey && config.azureOpenAI.deployment);

export const twilioConfigured = () => Boolean(config.twilio.accountSid && config.twilio.authToken);

export const smtpConfigured = () => Boolean(config.smtp.host && config.smtp.from);

export const razorpayConfigured = () => Boolean(config.razorpay.keyId && config.razorpay.keySecret);
