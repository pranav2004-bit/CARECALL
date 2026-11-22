import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarClock, Check, Droplet, HeartPulse, MapPin, Moon, SkipForward, Video, Wind } from 'lucide-react';
import { api } from '../lib/api.js';
import { fmtDay, fmtTime, inr, RISK_TONE, timeAgo } from '../lib/format.js';
import { Avatar, Badge, Meter, StatusBadge } from './ui.jsx';
import { t, useLang } from '../lib/i18n.js';

const VITAL_DEFS = [
  { key: 'blood_pressure', label: 'Blood pressure', unit: 'mmHg', icon: HeartPulse, value: (v) => `${v.systolic}/${v.diastolic}`, bad: (v) => v.systolic >= 140 || v.diastolic >= 90 || v.systolic < 90 },
  { key: 'heart_rate', label: 'Heart rate', unit: 'bpm', icon: HeartPulse, value: (v) => v.value, bad: (v) => v.value > 100 || v.value < 55 },
  { key: 'spo2', label: 'Oxygen', unit: '%', icon: Wind, value: (v) => v.value, bad: (v) => v.value < 94 },
  { key: 'glucose', label: 'Blood sugar', unit: 'mg/dL', icon: Droplet, value: (v) => v.value, bad: (v) => v.value > 180 || v.value < 70 },
  { key: 'sleep', label: 'Sleep', unit: 'hrs', icon: Moon, value: (v) => v.value, bad: (v) => v.value < 5 },
];

/** latest: the `latestVitals` object from /family/overview */
export function VitalTiles({ latest }) {
  return (
    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', '--gap': '12px' }}>
      {VITAL_DEFS.map((d) => {
        const v = latest?.[d.key];
        const bad = v && d.bad(v);
        return (
          <div key={d.key} className="card tight" style={{ borderColor: bad ? 'var(--warn)' : undefined }}>
            <div className="row between">
              <span className="small muted strong">{d.label}</span>
              <d.icon size={17} color={bad ? 'var(--warn)' : 'var(--brand)'} aria-hidden="true" />
            </div>
            <div className="display num" style={{ fontSize: '1.7rem', marginTop: 6 }}>
              {v ? d.value(v) : '—'}
              <span className="small muted" style={{ fontFamily: 'var(--font-body)', marginLeft: 4 }}>
                {v ? d.unit : ''}
              </span>
            </div>
            <div className="tiny muted">{v ? timeAgo(v.recorded_at) : 'No reading yet'}</div>
            {bad && <Badge tone="warn">Outside healthy range</Badge>}
          </div>
        );
      })}
    </div>
  );
}

/** Today's doses with Taken / Skip buttons. */
export function DoseList({ doses, onChange, readOnly = false }) {
  const [busy, setBusy] = useState(null);
  useLang();
  if (!doses.length) return <p className="muted">{t('No medicines scheduled today.')}</p>;
  const mark = async (dose, status) => {
    setBusy(dose.id);
    try {
      const { dose: updated } = await api(`/doses/${dose.id}`, { method: 'POST', body: { status } });
      onChange?.(updated);
    } finally {
      setBusy(null);
    }
  };
  return (
    <ul className="list">
      {doses.map((d) => {
        const due = new Date(d.scheduled_for).getTime() <= Date.now() + 2 * 3600_000;
        return (
          <li key={d.id} id={d.id} className="row" style={{ '--gap': '14px' }}>
            <div className="num strong" style={{ width: 70, flex: 'none' }}>
              {fmtTime(d.scheduled_for)}
            </div>
            <div className="grow">
              <div className="strong">{d.name}</div>
              <div className="small muted">
                {d.dosage}
                {d.instructions ? ` · ${d.instructions}` : ''}
              </div>
            </div>
            {d.status === 'taken' && <Badge tone="ok" dot>{t('Taken')} {d.responded_at ? fmtTime(d.responded_at) : ''}</Badge>}
            {d.status === 'missed' && <Badge tone="danger" dot>{t('Missed')}</Badge>}
            {d.status === 'skipped' && <Badge dot>{t('Skipped')}</Badge>}
            {d.status === 'pending' &&
              (readOnly || !due ? (
                <Badge tone="info">{due ? t('Due') : t('Upcoming')}</Badge>
              ) : (
                <div className="row" style={{ '--gap': '6px' }}>
                  <button type="button" className="btn primary sm" disabled={busy === d.id} onClick={() => mark(d, 'taken')}>
                    <Check size={17} /> {t('Mark taken')}
                  </button>
                  <button type="button" className="btn ghost icon sm" disabled={busy === d.id} onClick={() => mark(d, 'skipped')} aria-label={`Skip ${d.name}`} title={t('Skip this dose')}>
                    <SkipForward size={17} />
                  </button>
                </div>
              ))}
          </li>
        );
      })}
    </ul>
  );
}

export function BookingRow({ b, to, showPatient = false }) {
  return (
    <Link to={to ?? `/bookings/${b.id}`} className="card tight card-link">
      <div className="row top" style={{ '--gap': '14px' }}>
        <div className="stack" style={{ '--gap': '0px', width: 64, flex: 'none', textAlign: 'center' }}>
          <span className="tiny muted strong">{fmtDay(b.scheduled_at)}</span>
          <span className="strong num">{fmtTime(b.scheduled_at)}</span>
        </div>
        <div className="grow">
          <div className="row wrap" style={{ '--gap': '8px' }}>
            <span className="strong">{b.service_name}</span>
            {b.mode === 'video' && (
              <Badge tone="info">
                <Video size={13} /> Video
              </Badge>
            )}
            {b.is_follow_up && <Badge>Follow-up</Badge>}
            {(b.urgency === 'urgent' || b.urgency === 'emergency') && <StatusBadge kind="urgency" value={b.urgency} />}
          </div>
          <div className="small muted">
            {showPatient ? b.patient_name : (b.professional_name ?? 'Assigning a professional…')}
          </div>
          {showPatient && b.mode === 'home' && (
            <div className="tiny muted row" style={{ '--gap': '4px', marginTop: 2 }}>
              <MapPin size={12} /> <span className="truncate">{b.address}</span>
            </div>
          )}
        </div>
        <div className="stack" style={{ '--gap': '6px', alignItems: 'flex-end' }}>
          <StatusBadge kind="booking" value={b.status} />
          <span className="tiny muted">{b.covered_by_plan ? 'In plan' : inr(b.price)}</span>
        </div>
      </div>
    </Link>
  );
}

export function NextVisit({ booking }) {
  useLang();
  if (!booking) {
    return (
      <div className="row" style={{ '--gap': '14px' }}>
        <div className="icon-tile">
          <CalendarClock size={22} />
        </div>
        <div className="grow">
          <div className="strong">{t('No upcoming visits')}</div>
          <div className="small muted">{t('Book a doctor, nurse or therapist to come home.')}</div>
        </div>
        <Link to="/book" className="btn primary sm">
          Book
        </Link>
      </div>
    );
  }
  return (
    <Link to={`/bookings/${booking.id}`} className="row" style={{ '--gap': '14px', textDecoration: 'none', color: 'inherit' }}>
      <Avatar name={booking.professional_name ?? '?'} size="lg" />
      <div className="grow">
        <div className="strong">{booking.service_name}</div>
        <div className="small muted">
          {booking.professional_name ?? t('Finding the nearest professional')} · {fmtDay(booking.scheduled_at)}, {fmtTime(booking.scheduled_at)}
        </div>
      </div>
      <StatusBadge kind="booking" value={booking.status} />
    </Link>
  );
}

/** Predictive risk indicator cards with expandable factor breakdown. */
export function RiskCards({ risks, compact = false }) {
  return (
    <div className="grid" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${compact ? 200 : 240}px, 1fr))`, '--gap': '12px' }}>
      {risks.map((r) => (
        <details key={r.id} className="card tight" style={{ cursor: 'pointer' }}>
          <summary style={{ listStyle: 'none' }}>
            <div className="row between">
              <span className="strong small">{r.label}</span>
              <Badge tone={RISK_TONE[r.level]} dot>
                {r.level[0].toUpperCase() + r.level.slice(1)}
              </Badge>
            </div>
            <div style={{ margin: '10px 0 6px' }}>
              <Meter value={r.score} tone={RISK_TONE[r.level] === 'ok' ? 'ok' : RISK_TONE[r.level]} />
            </div>
            <div className="tiny muted">
              Score {r.score}/100{r.confidence === 'limited' ? ' · limited data' : ''} · {r.factors.length ? 'tap for reasons' : r.note ?? 'no risk factors found'}
            </div>
          </summary>
          {r.factors.length > 0 && (
            <ul className="small" style={{ margin: '10px 0 0', paddingLeft: 18 }}>
              {r.factors.map((f) => (
                <li key={f.label}>
                  {f.label} <span className="muted">(+{f.points})</span>
                </li>
              ))}
            </ul>
          )}
          {r.note && r.factors.length > 0 && <p className="tiny muted" style={{ marginTop: 8 }}>{r.note}</p>}
          {r.recommendations?.length > 0 && (
            <ul className="small" style={{ margin: '8px 0 0', paddingLeft: 18 }}>
              {r.recommendations.map((x) => (
                <li key={x.kind}>{x.text}</li>
              ))}
            </ul>
          )}
        </details>
      ))}
    </div>
  );
}

export const RISK_DISCLAIMER = 'Risk indicators are rule-based screening scores from recorded data. They flag who may need attention sooner; they are not a diagnosis.';
