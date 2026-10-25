import { useState } from 'react';
import { Printer } from 'lucide-react';
import { usePatient } from '../../context/PatientContext.jsx';
import { fmtDate, fmtDateTime } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { RISK_DISCLAIMER } from '../../components/care.jsx';
import { Async, Badge, Logo } from '../../components/ui.jsx';

function monthOptions() {
  const out = [];
  const d = new Date();
  for (let i = 0; i < 6; i++) {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
    out.push([`${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}`, m.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })]);
  }
  return out;
}

const Stat = ({ label, value, sub }) => (
  <div className="report-stat">
    <div className="tiny muted strong">{label}</div>
    <div className="display num" style={{ fontSize: '1.5rem' }}>
      {value ?? '—'}
    </div>
    {sub && <div className="tiny muted">{sub}</div>}
  </div>
);

export default function MonthlyReport() {
  const options = monthOptions();
  const [month, setMonth] = useState(options[0][0]);
  const { q } = usePatient();
  const state = useApi(q('/reports/monthly', { month }));
  useDocumentTitle('Monthly health report');

  return (
    <div className="stack" style={{ '--gap': '20px' }}>
      <div className="row wrap between no-print">
        <h1>Monthly health report</h1>
        <div className="row" style={{ '--gap': '8px' }}>
          <label className="sr-only" htmlFor="month">
            Month
          </label>
          <select id="month" className="select" style={{ width: 'auto' }} value={month} onChange={(e) => setMonth(e.target.value)}>
            {options.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <button type="button" className="btn primary" onClick={() => window.print()}>
            <Printer size={18} /> Print / save PDF
          </button>
        </div>
      </div>
      <Async state={state}>
        {(r) => (
          <article className="card report">
            <header className="row wrap between" style={{ borderBottom: '2px solid var(--brand)', paddingBottom: 16, marginBottom: 20 }}>
              <div>
                <Logo />
                <div className="small muted" style={{ marginTop: 6 }}>
                  Monthly health report · {options.find(([v]) => v === r.month)?.[1] ?? r.month}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div className="strong" style={{ fontSize: '1.2rem' }}>
                  {r.patient.name}
                </div>
                <div className="small muted">
                  {r.patient.age ? `${r.patient.age} yrs` : ''} {r.patient.blood_group ? `· ${r.patient.blood_group}` : ''} {r.patient.city ? `· ${r.patient.city}` : ''}
                </div>
                <div className="small muted">{(r.patient.conditions ?? []).join(', ')}</div>
              </div>
            </header>

            <h2 className="report-h">Vital signs</h2>
            <div className="report-stats">
              <Stat label="Readings" value={r.vitals.readings} />
              <Stat label="Avg blood pressure" value={r.vitals.sys_avg ? `${r.vitals.sys_avg}/${r.vitals.dia_avg}` : null} sub={r.vitals.sys_max ? `highest systolic ${r.vitals.sys_max}` : null} />
              <Stat label="Avg heart rate" value={r.vitals.hr_avg} sub={r.vitals.hr_min ? `range ${r.vitals.hr_min}–${r.vitals.hr_max}` : null} />
              <Stat label="Avg oxygen" value={r.vitals.spo2_avg ? `${r.vitals.spo2_avg}%` : null} sub={r.vitals.spo2_min ? `lowest ${r.vitals.spo2_min}%` : null} />
              <Stat label="Avg blood sugar" value={r.vitals.glucose_avg} sub={r.vitals.glucose_max ? `highest ${r.vitals.glucose_max}` : null} />
              <Stat label="Avg sleep" value={r.vitals.sleep_avg ? `${r.vitals.sleep_avg} h` : null} />
              <Stat label="Falls detected" value={r.vitals.falls} />
            </div>

            <h2 className="report-h">Medicines</h2>
            {r.adherence.due ? (
              <p>
                <strong>{r.adherence.rate}%</strong> of doses taken ({r.adherence.taken} of {r.adherence.due}); {r.adherence.missed} missed.
              </p>
            ) : (
              <p className="muted">No scheduled doses this month.</p>
            )}

            <h2 className="report-h">Visits ({r.visits.length})</h2>
            {r.visits.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Service</th>
                      <th>Professional</th>
                      <th>Assessment</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.visits.map((v) => (
                      <tr key={v.reference}>
                        <td className="nowrap">{fmtDate(v.scheduled_at)}</td>
                        <td>{v.service_name}</td>
                        <td>{v.professional_name}</td>
                        <td className="small">{v.diagnosis ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">No completed visits this month.</p>
            )}

            <h2 className="report-h">Alerts ({r.alerts.length})</h2>
            {r.alerts.length ? (
              <ul className="small">
                {r.alerts.map((a, i) => (
                  <li key={i}>
                    {fmtDateTime(a.created_at)} — <strong>{a.title}</strong> ({a.severity}, {a.status})
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No alerts this month.</p>
            )}

            <h2 className="report-h">Risk indicators (current)</h2>
            <div className="row wrap" style={{ '--gap': '8px' }}>
              {r.risks.map((x) => (
                <Badge key={x.id} tone={x.level === 'high' ? 'danger' : x.level === 'moderate' ? 'warn' : 'ok'}>
                  {x.label}: {x.level} ({x.score})
                </Badge>
              ))}
            </div>

            {r.notes.length > 0 && (
              <>
                <h2 className="report-h">Caregiver notes</h2>
                <ul className="small">
                  {r.notes.map((n, i) => (
                    <li key={i}>
                      {fmtDate(n.created_at)} · {n.author_name}: {n.note}
                    </li>
                  ))}
                </ul>
              </>
            )}

            <footer className="tiny muted" style={{ marginTop: 24, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
              Generated {fmtDateTime(r.generatedAt)} by CareCall. {r.triageSessions} health-assistant check(s) this month. {RISK_DISCLAIMER}
            </footer>
          </article>
        )}
      </Async>
    </div>
  );
}
