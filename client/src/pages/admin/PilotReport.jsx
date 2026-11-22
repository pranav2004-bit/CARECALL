import { useState } from 'react';
import { Activity, BellRing, CalendarCheck, Download, HeartPulse, Pill, Printer, Star, Users, Wallet } from 'lucide-react';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { fmtDate, inr } from '../../lib/format.js';
import { BarList } from '../../components/charts.jsx';
import { Async, Empty, Field, Kpi, PageHead } from '../../components/ui.jsx';

const isoDay = (d) => new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
const dash = (v, suffix = '') => (v === null || v === undefined ? '—' : `${v}${suffix}`);

function Section({ icon: Icon, title, children }) {
  return (
    <section className="card stack" style={{ '--gap': '12px' }}>
      <h2 className="row" style={{ fontFamily: 'var(--font-body)', fontSize: '1.05rem', '--gap': '8px' }}>
        <Icon size={18} /> {title}
      </h2>
      {children}
    </section>
  );
}

function Stats({ rows }) {
  return (
    <dl className="report-stats" style={{ margin: 0 }}>
      {rows.map(([label, value]) => (
        <div key={label} className="report-stat">
          <dt className="tiny muted">{label}</dt>
          <dd className="num strong" style={{ margin: '4px 0 0', fontSize: '1.25rem' }}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** The numbers to present at the end of the pilot batch, with CSV downloads. */
export default function PilotReport() {
  useDocumentTitle('Pilot results');
  const [range, setRange] = useState(() => ({ from: isoDay(new Date(Date.now() - 29 * 86_400_000)), to: isoDay(new Date()) }));
  const qs = `from=${range.from}&to=${range.to}`;
  const state = useApi(`/admin/pilot-report?${qs}`);
  const setDate = (k) => (e) => e.target.value && setRange((r) => ({ ...r, [k]: e.target.value }));

  return (
    <div className="stack report" style={{ '--gap': '20px', maxWidth: 1100 }}>
      <PageHead
        eyebrow="Pilot batch"
        title="Pilot results"
        lede="What the pilot achieved, computed from real activity on the platform. Download the CSVs for your report; the visit list has no names or contact details."
      />
      <div className="card row wrap" style={{ '--gap': '14px', alignItems: 'flex-end' }}>
        <Field label="From">{(p) => <input {...p} className="input" type="date" value={range.from} max={range.to} onChange={setDate('from')} />}</Field>
        <Field label="To">{(p) => <input {...p} className="input" type="date" value={range.to} min={range.from} onChange={setDate('to')} />}</Field>
        <div className="row wrap" style={{ '--gap': '8px', marginLeft: 'auto' }}>
          <a className="btn" href={`/api/admin/pilot-report/summary.csv?${qs}`} download>
            <Download size={17} /> Summary CSV
          </a>
          <a className="btn" href={`/api/admin/pilot-report/visits.csv?${qs}`} download>
            <Download size={17} /> Visits CSV
          </a>
          <button type="button" className="btn ghost" onClick={() => window.print()}>
            <Printer size={17} /> Print
          </button>
        </div>
      </div>

      <Async state={state}>
        {({ report: r }) => (
          <>
            <div className="grid cols-4" style={{ '--gap': '12px' }}>
              <Kpi icon={CalendarCheck} label="Visits completed" value={r.visits.completed} foot={`${dash(r.visits.completion_pct, '%')} of ${r.visits.requested} requested`} />
              <Kpi icon={Star} label="Average rating" value={dash(r.feedback.average_rating)} foot={`${r.feedback.responses} ratings · NPS ${dash(r.feedback.nps)}`} />
              <Kpi icon={Pill} label="Medicine adherence" value={dash(r.medicines.adherence_pct, '%')} foot={`${r.medicines.taken} doses taken, ${r.medicines.missed} missed`} />
              <Kpi icon={BellRing} label="Alerts handled" value={r.alerts.resolved} foot={`of ${r.alerts.total} · median ${dash(r.alerts.median_minutes_to_acknowledge)} min to respond`} />
            </div>

            <div className="grid cols-2" style={{ alignItems: 'start' }}>
              <Section icon={Users} title="People">
                <Stats
                  rows={[
                    ['Patients', r.people.patients],
                    ['Family members', r.people.families],
                    ['Verified professionals', r.people.verified_professionals],
                    ['New sign-ups', r.people.new_signups],
                    ['Active in period', r.people.active_users],
                    ['Phone alerts on', r.engagement.people_with_phone_alerts],
                  ]}
                />
              </Section>
              <Section icon={CalendarCheck} title="Visits">
                <Stats
                  rows={[
                    ['Requested', r.visits.requested],
                    ['Completed', r.visits.completed],
                    ['Cancelled', r.visits.cancelled],
                    ['Video consults', r.visits.video],
                    ['Minutes to assign', dash(r.visits.avg_minutes_to_assign)],
                    ['On time (±15 min)', dash(r.visits.on_time_pct, '%')],
                  ]}
                />
              </Section>
              <Section icon={HeartPulse} title="Safety">
                <Stats
                  rows={[
                    ['Alerts raised', r.alerts.total],
                    ['SOS', r.alerts.sos],
                    ['Falls', r.alerts.falls],
                    ['Critical', r.alerts.critical],
                    ['Median min to respond', dash(r.alerts.median_minutes_to_acknowledge)],
                    ['Median min to resolve', dash(r.alerts.median_minutes_to_resolve)],
                  ]}
                />
              </Section>
              <Section icon={Wallet} title="Payments and engagement">
                <Stats
                  rows={[
                    ['Collected', inr(r.money.collected)],
                    ['In person (cash/UPI)', inr(r.money.offline)],
                    ['Online', inr(r.money.online)],
                    ['Voice check-ins', r.engagement.voice_checkins],
                    ['Assistant chats', r.engagement.assistant_conversations],
                    ['Vital readings', r.engagement.vital_readings],
                  ]}
                />
              </Section>
            </div>

            <div className="grid cols-2" style={{ alignItems: 'start' }}>
              <Section icon={Activity} title="Most used services">
                {r.services.length ? (
                  <BarList items={r.services.map((s) => ({ label: s.name, value: s.visits }))} valueLabel={(v) => `${v} visits`} />
                ) : (
                  <Empty title="No visits in this period" />
                )}
              </Section>
              <Section icon={Star} title="What families said">
                <p className="small muted">
                  Response rate {dash(r.feedback.response_rate_pct, '%')} of completed visits. NPS is the share who would recommend CareCall (9–10) minus those who would not (0–6).
                </p>
                {r.comments.length ? (
                  <ul className="list">
                    {r.comments.map((c, i) => (
                      <li key={i}>
                        <div className="row small" style={{ '--gap': '8px' }}>
                          <span className="strong" aria-label={`${c.rating} out of 5 stars`}>
                            {'★'.repeat(c.rating)}
                            <span className="muted">{'★'.repeat(5 - c.rating)}</span>
                          </span>
                          <span className="muted tiny">
                            {c.service_name} · {fmtDate(c.created_at)}
                          </span>
                        </div>
                        <p style={{ margin: '4px 0 0' }}>{c.comment}</p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <Empty title="No written feedback yet">Families are asked to rate every completed visit.</Empty>
                )}
              </Section>
            </div>
          </>
        )}
      </Async>
    </div>
  );
}
