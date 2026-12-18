import { Link } from 'react-router-dom';
import { Activity, CalendarClock, ClipboardCheck, IndianRupee, Siren, Users } from 'lucide-react';
import { useSocketEvent } from '../../context/SocketContext.jsx';
import { inr, PRO_KIND, timeAgo } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { BarChart } from '../../components/charts.jsx';
import { Async, Badge, Kpi, Meter, PageHead, StatusBadge } from '../../components/ui.jsx';

const monthLabel = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short' });
const kFormat = (v) => (v >= 100000 ? `₹${(v / 100000).toFixed(1)}L` : v >= 1000 ? `₹${Math.round(v / 1000)}k` : `₹${v}`);

export default function Overview() {
  useDocumentTitle('Operations overview');
  const state = useApi('/admin/overview');
  const alerts = useApi('/alerts?status=active&limit=8&emergencyOnly=true');
  useSocketEvent('alert', () => {
    alerts.reload();
    state.reload();
  });

  return (
    <Async state={state}>
      {(d) => {
        const change = d.revenue.lastMonth ? Math.round(((d.revenue.thisMonth - d.revenue.lastMonth) / d.revenue.lastMonth) * 100) : null;
        const att = d.attendance;
        return (
          <div className="stack" style={{ '--gap': '24px' }}>
            <PageHead eyebrow="Admin dashboard" title="Operations overview" />
            <div className="grid cols-4" style={{ '--gap': '12px' }}>
              <Kpi label="Active patients" icon={Users} value={d.patients.active} foot={`${d.patients.total} registered · ${d.patients.new_30d} new in 30 days`} />
              <Kpi
                label="Active bookings"
                icon={CalendarClock}
                value={d.totals.active_bookings}
                foot={
                  d.totals.unassigned ? (
                    <Link to="/admin/bookings?status=requested" style={{ color: 'var(--danger)', fontWeight: 700 }}>
                      {d.totals.unassigned} need assignment
                    </Link>
                  ) : (
                    'All assigned'
                  )
                }
              />
              <Kpi
                label="Emergency cases"
                icon={Siren}
                value={d.emergencies.active}
                foot={`${d.emergencies.critical_open} critical unacknowledged · avg response ${d.emergencies.avg_ack_minutes} min`}
              />
              <Kpi label="Revenue this month" icon={IndianRupee} value={inr(d.revenue.thisMonth)} foot={change === null ? 'Gross bookings, plans & store' : `${change >= 0 ? '+' : ''}${change}% vs last month`} />
            </div>

            <div className="grid cols-2" style={{ alignItems: 'start' }}>
              <section className="card">
                <div className="card-head">
                  <h2>Revenue analytics</h2>
                  <span className="sub">Platform share this month {inr(d.revenue.platformShareThisMonth)}</span>
                </div>
                <BarChart
                  ariaLabel="Revenue by month and stream"
                  data={d.revenue.months.map((m) => ({ label: monthLabel(m.month), values: { visits: m.visits, subscriptions: m.subscriptions, store: m.store } }))}
                  keys={[
                    { key: 'subscriptions', label: 'Care plans' },
                    { key: 'visits', label: 'Visits' },
                    { key: 'store', label: 'Pharmacy & equipment', color: 'var(--chart-3)' },
                  ]}
                  format={kFormat}
                />
              </section>

              <section className="card">
                <div className="card-head">
                  <h2>Live emergencies</h2>
                  <Link to="/admin/alerts" className="small strong">
                    Emergency console
                  </Link>
                </div>
                {alerts.data?.alerts.length ? (
                  <ul className="list">
                    {alerts.data.alerts.map((a) => (
                      <li key={a.id}>
                        <Link to={`/alerts/${a.id}`} className="row" style={{ '--gap': '10px', color: 'inherit', textDecoration: 'none' }}>
                          <StatusBadge kind="severity" value={a.severity} />
                          <div className="grow">
                            <div className="strong small">
                              {a.title} — {a.patient_name}
                            </div>
                            <div className="tiny muted">
                              {a.patient_city} · {timeAgo(a.created_at)}
                            </div>
                          </div>
                          <StatusBadge kind="alert" value={a.status} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">No active emergencies.</p>
                )}
              </section>
            </div>

            <div className="grid cols-2" style={{ alignItems: 'start' }}>
              <section className="card flush">
                <div className="card-head" style={{ padding: '20px 24px 0' }}>
                  <h2>
                    <Activity size={18} style={{ verticalAlign: '-3px' }} /> Professional availability
                  </h2>
                  {d.totals.pending_verification > 0 && (
                    <Link to="/admin/people" className="badge warn">
                      {d.totals.pending_verification} awaiting verification
                    </Link>
                  )}
                </div>
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Type</th>
                        <th className="right">Available</th>
                        <th className="right">On a visit</th>
                        <th className="right">Total</th>
                        <th style={{ width: '30%' }}>Free now</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.availability.map((r) => {
                        const free = Math.max(0, r.available - r.busy);
                        return (
                          <tr key={r.kind}>
                            <td className="strong">{PRO_KIND[r.kind]}</td>
                            <td className="right num">{r.available}</td>
                            <td className="right num">{r.busy}</td>
                            <td className="right num">{r.total}</td>
                            <td>
                              <Meter value={free} max={Math.max(1, r.total)} tone={free === 0 ? 'danger' : undefined} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="card">
                <div className="card-head">
                  <h2>
                    <ClipboardCheck size={18} style={{ verticalAlign: '-3px' }} /> Caregiver attendance today
                  </h2>
                </div>
                {att.scheduled === 0 ? (
                  <p className="muted">No home visits scheduled today.</p>
                ) : (
                  <div className="stack" style={{ '--gap': '14px' }}>
                    <div className="row between">
                      <span>
                        <strong className="display" style={{ fontSize: '1.8rem' }}>
                          {att.checked_in}
                        </strong>{' '}
                        <span className="muted">of {att.scheduled} visits checked in</span>
                      </span>
                    </div>
                    <Meter value={att.checked_in} max={att.scheduled} />
                    <div className="row wrap" style={{ '--gap': '8px' }}>
                      <Badge tone="ok">{att.on_time} on time</Badge>
                      <Badge tone="warn">{att.late} late</Badge>
                      <Badge tone={att.overdue ? 'danger' : ''}>{att.overdue} overdue (no check-in)</Badge>
                    </div>
                  </div>
                )}
              </section>
            </div>
          </div>
        );
      }}
    </Async>
  );
}
