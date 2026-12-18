import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CalendarPlus, CheckCircle2, ClipboardCheck, FileText, HeartHandshake, MessageCircleHeart, PhoneCall, ShieldAlert, Siren, UserCheck } from 'lucide-react';
import { usePatient } from '../../context/PatientContext.jsx';
import { useSocketEvent } from '../../context/SocketContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../lib/api.js';
import { fmtDateTime, fmtDay, fmtTime, timeAgo } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { RISK_DISCLAIMER, RiskCards, VitalTiles } from '../../components/care.jsx';
import { IcuBanner } from '../../components/icu.jsx';
import { Async, Badge, Dialog, Field, FormError, Meter, StatusBadge } from '../../components/ui.jsx';

const HEALTH = {
  stable: { label: 'Stable', tone: 'ok', icon: CheckCircle2, text: 'Readings are within their usual range.' },
  watch: { label: 'Keep an eye', tone: 'warn', icon: AlertTriangle, text: 'Some readings are outside the healthy range.' },
  needs_attention: { label: 'Needs attention', tone: 'danger', icon: ShieldAlert, text: 'There is an open critical alert.' },
};

function StayConnected({ patient, onLogged }) {
  const toast = useToast();
  const [open, setOpen] = useState(null);
  const [minutes, setMinutes] = useState('15');
  const [message, setMessage] = useState('');
  const [state, setState] = useState({ pending: false, error: null });

  const submit = async (e) => {
    e.preventDefault();
    setState({ pending: true, error: null });
    try {
      await api('/family/checkin', {
        method: 'POST',
        body: { patientId: patient.id, kind: open, durationMinutes: open === 'video_call' ? Number(minutes) || undefined : undefined, message: message || undefined },
      });
      toast(open === 'video_call' ? 'Call logged' : 'Check-in sent', { body: message ? `${patient.name.split(' ')[0]} will see your message.` : undefined });
      setOpen(null);
      setMessage('');
      setState({ pending: false, error: null });
      onLogged();
    } catch (error) {
      setState({ pending: false, error });
    }
  };

  return (
    <section className="card stack" style={{ '--gap': '12px' }}>
      <h2 className="row" style={{ fontFamily: 'var(--font-body)', fontSize: '1.05rem', '--gap': '8px' }}>
        <HeartHandshake size={18} /> Stay connected
      </h2>
      <p className="small muted">Regular contact matters. Logging calls and check-ins also helps CareCall spot loneliness early.</p>
      <div className="row wrap" style={{ '--gap': '8px' }}>
        <button type="button" className="btn soft" onClick={() => setOpen('video_call')}>
          <PhoneCall size={17} /> Log a call
        </button>
        <button type="button" className="btn soft" onClick={() => setOpen('family_checkin')}>
          <MessageCircleHeart size={17} /> Send a check-in
        </button>
      </div>
      <Dialog open={Boolean(open)} onClose={() => setOpen(null)} title={open === 'video_call' ? 'Log a call' : `Send ${patient.name.split(' ')[0]} a check-in`}>
        <form className="stack" onSubmit={submit}>
          {open === 'video_call' && (
            <Field label="How long did you talk? (minutes)">{(p) => <input {...p} className="input" type="number" min="1" max="600" value={minutes} onChange={(e) => setMinutes(e.target.value)} />}</Field>
          )}
          <Field label={open === 'video_call' ? 'Note' : 'Message'} optional={open === 'video_call'} hint={open === 'family_checkin' ? 'Shown to them as a notification' : undefined}>
            {(p) => <textarea {...p} className="textarea" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={240} placeholder={open === 'family_checkin' ? 'Thinking of you, Amma! Call you this evening.' : ''} />}
          </Field>
          <FormError error={state.error} />
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn primary" disabled={state.pending || (open === 'family_checkin' && !message.trim())}>
              {state.pending && <span className="spinner" />} {open === 'video_call' ? 'Save' : 'Send'}
            </button>
          </div>
        </form>
      </Dialog>
    </section>
  );
}

export default function FamilyDashboard() {
  useDocumentTitle('Family dashboard');
  const { q, patient } = usePatient();
  const state = useApi(q('/family/overview'));
  useSocketEvent('vitals', (v) => v.patient_id === patient?.id && state.reload());
  useSocketEvent('alert', (a) => a.patient_id === patient?.id && state.reload());
  useSocketEvent('booking:update', () => state.reload());

  return (
    <Async state={state}>
      {(d) => {
        const health = HEALTH[d.healthStatus];
        const p = d.patient;
        const upcoming = d.visits.filter((v) => ['assigned', 'en_route', 'in_progress', 'requested'].includes(v.status)).reverse();
        const recent = d.visits.filter((v) => v.status === 'completed');
        const activeAlerts = d.alerts.filter((a) => a.status !== 'resolved');
        return (
          <div className="stack" style={{ '--gap': '24px' }}>
            <div className="family-hero card">
              <div className="row wrap top between" style={{ '--gap': '20px' }}>
                <div>
                  <div className="small muted strong">Family dashboard</div>
                  <h1>{p.name}</h1>
                  <p className="muted">
                    {p.age ? `${p.age} years` : ''}
                    {p.city ? ` · ${p.city}` : ''}
                    {d.plan ? ` · ${d.plan.name}` : ' · Pay per visit'}
                  </p>
                  <div className="row wrap" style={{ '--gap': '6px', marginTop: 10 }}>
                    {(p.conditions ?? []).map((c) => (
                      <Badge key={c}>{c}</Badge>
                    ))}
                  </div>
                </div>
                <div className={`health-pill ${health.tone}`}>
                  <health.icon size={26} />
                  <div>
                    <div className="strong" style={{ fontSize: '1.1rem' }}>
                      {health.label}
                    </div>
                    <div className="small">{d.statusDetail.outOfRange.length ? `${d.statusDetail.outOfRange.join(', ')} outside range` : health.text}</div>
                  </div>
                </div>
              </div>
              <div className="row wrap" style={{ marginTop: 18, '--gap': '8px' }}>
                <Link to="/book" className="btn primary">
                  <CalendarPlus size={18} /> Book a visit for {p.name.split(' ')[0]}
                </Link>
                {p.phone && (
                  <a href={`tel:${p.phone}`} className="btn">
                    <PhoneCall size={18} /> Call {p.name.split(' ')[0]}
                  </a>
                )}
                {p.care_manager_name && (
                  <a href={p.care_manager_phone ? `tel:${p.care_manager_phone}` : undefined} className="btn ghost">
                    <UserCheck size={18} /> Care manager: {p.care_manager_name}
                  </a>
                )}
              </div>
            </div>

            <IcuBanner path={`/icu?patientId=${p.id}`} />

            {activeAlerts.map((a) => (
              <Link key={a.id} to={`/alerts/${a.id}`} className={`callout ${a.severity === 'critical' ? 'danger' : 'warn'}`} style={{ textDecoration: 'none', color: 'inherit' }}>
                <Siren size={22} />
                <div className="grow">
                  <strong>{a.title}</strong> · {timeAgo(a.created_at)}
                  <div className="small">{a.message}</div>
                </div>
                <StatusBadge kind="alert" value={a.status} />
              </Link>
            ))}

            <section>
              <div className="row between" style={{ marginBottom: 12 }}>
                <h2>Health status</h2>
                <Link to="/health" className="small strong">
                  Trends &amp; digital twin
                </Link>
              </div>
              <VitalTiles latest={d.latestVitals} />
            </section>

            <div className="grid cols-2" style={{ alignItems: 'start' }}>
              <section className="card">
                <div className="card-head">
                  <h2>Doctor visits</h2>
                  <Link to="/bookings" className="small strong">
                    All visits
                  </Link>
                </div>
                {upcoming.length > 0 && (
                  <>
                    <div className="small muted strong" style={{ marginBottom: 6 }}>
                      Upcoming
                    </div>
                    <ul className="list" style={{ marginBottom: 16 }}>
                      {upcoming.map((v) => (
                        <li key={v.id}>
                          <Link to={`/bookings/${v.id}`} className="row" style={{ color: 'inherit', textDecoration: 'none', '--gap': '10px' }}>
                            <div className="grow">
                              <div className="strong">{v.service_name}</div>
                              <div className="small muted">
                                {fmtDay(v.scheduled_at)}, {fmtTime(v.scheduled_at)} · {v.professional_name ?? 'Assigning…'}
                              </div>
                            </div>
                            <StatusBadge kind="booking" value={v.status} />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                <div className="small muted strong" style={{ marginBottom: 6 }}>
                  Last 30 days
                </div>
                {recent.length ? (
                  <ul className="list">
                    {recent.slice(0, 5).map((v) => (
                      <li key={v.id}>
                        <Link to={`/bookings/${v.id}`} style={{ color: 'inherit', textDecoration: 'none' }}>
                          <div className="row between">
                            <span className="strong">{v.service_name}</span>
                            <span className="tiny muted">{fmtDay(v.scheduled_at)}</span>
                          </div>
                          <div className="small muted">
                            {v.professional_name}
                            {v.diagnosis ? ` — ${v.diagnosis}` : ''}
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="small muted">No completed visits in the last 30 days.</p>
                )}
              </section>

              <div className="stack">
                <section className="card">
                  <div className="card-head">
                    <h2>Medication adherence</h2>
                    <Link to="/medicines" className="small strong">
                      Schedule
                    </Link>
                  </div>
                  {d.adherence.month === null ? (
                    <p className="small muted">No medicine schedule yet.</p>
                  ) : (
                    <div className="stack" style={{ '--gap': '14px' }}>
                      {[
                        ['This week', d.adherence.week],
                        ['Last 30 days', d.adherence.month],
                      ].map(([label, v]) => (
                        <div key={label}>
                          <div className="row between small" style={{ marginBottom: 6 }}>
                            <span className="strong">{label}</span>
                            <span className="num">{v ?? '—'}%</span>
                          </div>
                          <Meter value={v ?? 0} tone={v >= 90 ? 'ok' : v >= 70 ? 'warn' : 'danger'} />
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="card">
                  <div className="card-head">
                    <h2>
                      <ClipboardCheck size={18} style={{ verticalAlign: '-3px' }} /> Caregiver attendance
                    </h2>
                  </div>
                  {d.attendance.length ? (
                    <ul className="list">
                      {d.attendance.slice(0, 5).map((a) => (
                        <li key={a.reference} className="row" style={{ '--gap': '10px' }}>
                          <div className="grow">
                            <div className="strong small">{a.professional_name}</div>
                            <div className="tiny muted">
                              {a.service_name} · in {fmtDateTime(a.check_in_at)}
                              {a.check_out_at ? ` · out ${fmtTime(a.check_out_at)}` : ''}
                              {a.check_in_distance_m !== null ? ` · GPS ${a.check_in_distance_m} m from home` : ''}
                            </div>
                          </div>
                          {a.minutes_late > 15 ? <Badge tone="warn">{a.minutes_late} min late</Badge> : <Badge tone="ok">On time</Badge>}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="small muted">Check-ins appear here as soon as a professional arrives.</p>
                  )}
                </section>
              </div>
            </div>

            <section>
              <div className="row between" style={{ marginBottom: 12 }}>
                <h2>Risk indicators</h2>
              </div>
              <RiskCards risks={d.risks} compact />
              <p className="tiny muted" style={{ marginTop: 8 }}>
                {RISK_DISCLAIMER}
              </p>
            </section>

            <div className="grid cols-2" style={{ alignItems: 'start' }}>
              <StayConnected patient={p} onLogged={state.reload} />
              <section className="card row top" style={{ '--gap': '14px' }}>
                <div className="icon-tile accent">
                  <FileText size={22} />
                </div>
                <div className="grow stack" style={{ '--gap': '8px' }}>
                  <h2 style={{ fontFamily: 'var(--font-body)', fontSize: '1.05rem' }}>Monthly health report</h2>
                  <p className="small muted">Vitals, visits, adherence and alerts for the month — ready to print or share with a doctor.</p>
                  <Link to="/report" className="btn sm" style={{ alignSelf: 'flex-start' }}>
                    Open report
                  </Link>
                </div>
              </section>
            </div>

            <section className="card">
              <div className="card-head">
                <h2>Alert history</h2>
              </div>
              {d.alerts.length ? (
                <ul className="list">
                  {d.alerts.map((a) => (
                    <li key={a.id}>
                      <Link to={`/alerts/${a.id}`} className="row" style={{ color: 'inherit', textDecoration: 'none', '--gap': '10px' }}>
                        <StatusBadge kind="severity" value={a.severity} />
                        <div className="grow">
                          <span className="strong">{a.title}</span>
                          <div className="small muted">{a.message}</div>
                        </div>
                        <span className="tiny muted nowrap">{fmtDay(a.created_at)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="small muted">No alerts — that’s good news.</p>
              )}
            </section>
          </div>
        );
      }}
    </Async>
  );
}
