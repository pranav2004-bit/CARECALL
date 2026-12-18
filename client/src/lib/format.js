const TZ = 'Asia/Kolkata';

export const inr = (n) =>
  n === null || n === undefined ? '—' : `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

export const priceRange = (s) =>
  s.price_max ? `${inr(s.price_min)} – ${inr(s.price_max)}` : `${inr(s.price_min)}${s.price_note ? ` ${s.price_note}` : ''}`;

export function fmtDate(d, opts = {}) {
  if (!d) return '—';
  return new Date(d).toLocaleDateString('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', ...opts });
}

export function fmtTime(d) {
  if (!d) return '—';
  return new Date(d).toLocaleTimeString('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
}

export function fmtDateTime(d) {
  if (!d) return '—';
  return `${fmtDay(d)}, ${fmtTime(d)}`;
}

/** "Today" / "Tomorrow" / "Mon 27 Oct" */
export function fmtDay(d) {
  const date = new Date(d);
  const key = (x) => x.toLocaleDateString('en-CA', { timeZone: TZ });
  const today = new Date();
  const tomorrow = new Date(Date.now() + 86_400_000);
  const yesterday = new Date(Date.now() - 86_400_000);
  if (key(date) === key(today)) return 'Today';
  if (key(date) === key(tomorrow)) return 'Tomorrow';
  if (key(date) === key(yesterday)) return 'Yesterday';
  return date.toLocaleDateString('en-IN', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' });
}

export function timeAgo(d) {
  if (!d) return '—';
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 0) return `in ${Math.round(-s / 60)} min`;
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const days = Math.round(h / 24);
  if (days < 30) return `${days} d ago`;
  return fmtDate(d, { year: 'numeric' });
}

export const initials = (name = '') =>
  name
    .replace(/^(Dr\.|Mr\.|Mrs\.|Ms\.)\s*/i, '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

export const firstName = (name = '') => name.replace(/^(Dr\.)\s*/i, 'Dr. ').split(' ').slice(0, name.startsWith('Dr.') ? 2 : 1).join(' ');

export const BOOKING_STATUS = {
  requested: { label: 'Finding professional', tone: 'warn' },
  assigned: { label: 'Confirmed', tone: 'brand' },
  en_route: { label: 'On the way', tone: 'info' },
  in_progress: { label: 'In progress', tone: 'info' },
  completed: { label: 'Completed', tone: 'ok' },
  cancelled: { label: 'Cancelled', tone: '' },
};

export const URGENCY = {
  emergency: { label: 'Emergency', tone: 'danger' },
  urgent: { label: 'Urgent', tone: 'accent' },
  soon: { label: 'Within 48 h', tone: 'warn' },
  routine: { label: 'Routine', tone: 'ok' },
};

export const SEVERITY = {
  critical: { label: 'Critical', tone: 'danger' },
  warning: { label: 'Warning', tone: 'warn' },
  info: { label: 'Info', tone: 'info' },
};

export const ALERT_STATUS = {
  open: { label: 'Open', tone: 'danger' },
  acknowledged: { label: 'Acknowledged', tone: 'warn' },
  dispatched: { label: 'Ambulance dispatched', tone: 'info' },
  resolved: { label: 'Resolved', tone: 'ok' },
};

export const ORDER_STATUS = {
  placed: { label: 'Placed', tone: 'warn' },
  confirmed: { label: 'Confirmed', tone: 'brand' },
  out_for_delivery: { label: 'Out for delivery', tone: 'info' },
  delivered: { label: 'Delivered', tone: 'ok' },
  cancelled: { label: 'Cancelled', tone: '' },
};

export const PRO_KIND = {
  doctor: 'Doctor',
  nurse: 'Nurse',
  physio: 'Physiotherapist',
  caregiver: 'Caregiver',
  lab_tech: 'Lab technician',
  ambulance: 'Ambulance',
};

export const CATEGORY = {
  doctor: 'Doctor visits',
  nursing: 'Home nursing',
  diagnostics: 'Diagnostics at home',
  physio: 'Physiotherapy & rehab',
  senior_living: 'Senior living support',
  icu: 'Home ICU',
};

export const RISK_TONE = { low: 'ok', moderate: 'warn', high: 'danger' };

export const plural = (n, word, pluralWord = `${word}s`) => `${n} ${n === 1 ? word : pluralWord}`;

/** Local 'YYYY-MM-DDTHH:MM' for <input type="datetime-local">. */
export function toLocalInput(date) {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
