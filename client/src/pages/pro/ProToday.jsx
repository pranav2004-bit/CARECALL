import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarCheck2, CheckCircle2, Lightbulb, Wallet } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useSocketEvent } from '../../context/SocketContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../lib/api.js';
import { fmtDay, inr } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { BookingRow } from '../../components/care.jsx';
import MapView, { PIN } from '../../components/MapView.jsx';
import { Async, Badge, Empty, Kpi, PageHead } from '../../components/ui.jsx';
import { CARE_LEVEL, EpisodeActions, ICU_STATUS, vitalsOverdue } from '../../components/icu.jsx';
import { timeAgo } from '../../lib/format.js';

function AvailabilityToggle() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const available = user.profile?.available;
  const toggle = async () => {
    setSaving(true);
    try {
      const { user: u } = await api('/auth/me', { method: 'PATCH', body: { available: !available } });
      setUser(u);
      toast(u.profile.available ? 'You are available for new visits' : 'You will not receive new visits');
    } finally {
      setSaving(false);
    }
  };
  return (
    <button type="button" className={`availability ${available ? 'on' : ''}`} onClick={toggle} disabled={saving} aria-pressed={available}>
      <span className="knob" />
      {available ? 'Available' : 'Off duty'}
    </button>
  );
}

export default function ProToday() {
  useDocumentTitle('Today');
  const { user } = useAuth();
  const schedule = useApi('/pro/schedule');
  const recs = useApi('/pro/recommendations');
  const earnings = useApi('/pro/earnings');
  const icu = useApi('/icu');
  useSocketEvent('notification', (n) => n.kind === 'booking' && schedule.reload());
  useSocketEvent('booking:update', () => schedule.reload());

  const upcoming = schedule.data?.upcoming ?? [];
  const groups = upcoming.reduce((acc, b) => {
    const k = fmtDay(b.scheduled_at);
    (acc[k] ??= []).push(b);
    return acc;
  }, {});
  const todays = groups.Today ?? [];

  return (
    <div className="stack" style={{ '--gap': '24px' }}>
      <PageHead eyebrow="Caregiver app" title={`Hello, ${user.name.startsWith('Dr.') ? user.name.split(' ').slice(0, 2).join(' ') : user.name.split(' ')[0]}`} actions={<AvailabilityToggle />} />

      {!user.profile?.verified && (
        <div className="callout warn">
          <CalendarCheck2 size={20} />
          <div>Your profile is being verified by the CareCall team. You will start receiving visits once it is approved.</div>
        </div>
      )}

      <div className="grid cols-4" style={{ '--gap': '12px' }}>
        <Kpi label="Visits today" value={todays.length} icon={CalendarCheck2} />
        <Kpi label="Completed today" value={schedule.data?.completedToday ?? '—'} icon={CheckCircle2} />
        <Kpi label="Earned today" value={earnings.data ? inr(earnings.data.payout.today) : '—'} icon={Wallet} foot="Your share after commission" />
        <Kpi label="This month" value={earnings.data ? inr(earnings.data.payout.month) : '—'} icon={Wallet} foot={earnings.data ? `${earnings.data.onTimePct}% on-time arrivals` : null} />
      </div>

      <div className="grid cols-2" style={{ alignItems: 'start' }}>
        <section className="stack" style={{ '--gap': '16px' }}>
          <h2>Schedule</h2>
          <Async state={schedule} rows={3}>
            {() =>
              upcoming.length ? (
                Object.entries(groups).map(([day, list]) => (
                  <div key={day} className="stack" style={{ '--gap': '8px' }}>
                    <div className="small muted strong">{day}</div>
                    {list.map((b) => (
                      <BookingRow key={b.id} b={b} to={`/pro/visits/${b.id}`} showPatient />
                    ))}
                  </div>
                ))
              ) : (
                <div className="card">
                  <Empty icon={CalendarCheck2} title="No visits scheduled">
                    New requests near you are assigned automatically while you are available.
                  </Empty>
                </div>
              )
            }
          </Async>
        </section>

        <div className="stack">
          {upcoming.some((b) => b.mode === 'home') && (
            <section className="card">
              <div className="card-head">
                <h2>Route</h2>
                <span className="sub">{upcoming.filter((b) => b.mode === 'home').length} home visits</span>
              </div>
              <MapView
                ariaLabel="Map of upcoming home visits"
                markers={[
                  ...(user.lat ? [{ id: 'me', lat: user.lat, lng: user.lng, icon: PIN.pro('•'), popup: 'You' }] : []),
                  ...upcoming
                    .filter((b) => b.mode === 'home' && b.lat)
                    .map((b, i) => ({ id: b.id, lat: b.lat, lng: b.lng, icon: PIN.home(String(i + 1)), popup: `${i + 1}. ${b.patient_name} — ${b.service_name}` })),
                ]}
              />
            </section>
          )}

          {icu.data?.episodes.some((e) => e.status !== 'closed') && (
            <section className="card">
              <div className="card-head">
                <h2>Home ICU patients</h2>
              </div>
              <ul className="list">
                {icu.data.episodes
                  .filter((e) => e.status !== 'closed')
                  .map((e) => (
                    <li key={e.id} className="row wrap" style={{ '--gap': '10px' }}>
                      <div className="grow">
                        <Link to={`/pro/patients/${e.patient_id}`} className="strong">
                          {e.patient_name}
                        </Link>
                        <div className="small muted">
                          {CARE_LEVEL[e.care_level]} · vitals every {e.vitals_every_minutes} min · last {e.last_vitals_at ? timeAgo(e.last_vitals_at) : 'none'}
                        </div>
                      </div>
                      <Badge tone={ICU_STATUS[e.status].tone} dot>
                        {ICU_STATUS[e.status].label}
                      </Badge>
                      {vitalsOverdue(e) && <Badge tone="danger">Vitals overdue</Badge>}
                      <EpisodeActions episode={e} onChange={icu.reload} />
                    </li>
                  ))}
              </ul>
            </section>
          )}

          <section className="card">
            <div className="card-head">
              <h2>
                <Lightbulb size={18} style={{ verticalAlign: '-3px' }} /> AI recommendations
              </h2>
            </div>
            <Async state={recs} rows={2}>
              {({ recommendations }) =>
                recommendations.length ? (
                  <div className="stack" style={{ '--gap': '16px' }}>
                    {recommendations.map((r) => (
                      <div key={r.patientId}>
                        <Link to={`/pro/patients/${r.patientId}`} className="strong">
                          {r.patientName}
                        </Link>
                        <ul className="list" style={{ marginTop: 6 }}>
                          {r.tips.map((t) => (
                            <li key={t.text} className="row top small" style={{ '--gap': '8px' }}>
                              <Badge tone={t.priority === 'high' ? 'danger' : t.priority === 'moderate' ? 'warn' : 'info'}>{t.priority}</Badge>
                              <span>{t.text}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="muted small">Personalised checks for your next patients appear here, based on their vitals, medicines and risk indicators.</p>
                )
              }
            </Async>
          </section>
        </div>
      </div>
    </div>
  );
}
