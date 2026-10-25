import { Lightbulb, MapPinned } from 'lucide-react';
import { CATEGORY, fmtDate, PRO_KIND } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { BarChart, BarList } from '../../components/charts.jsx';
import MapView, { PIN } from '../../components/MapView.jsx';
import { Async, Badge, Kpi, PageHead } from '../../components/ui.jsx';

const CAT_COLORS = { doctor: 'var(--chart-1)', nursing: 'var(--chart-2)', diagnostics: 'var(--chart-3)', physio: 'var(--chart-4)', senior_living: '#8a6fb0' };

export default function Insights() {
  useDocumentTitle('AI insights');
  const state = useApi('/admin/insights');
  return (
    <Async state={state}>
      {({ diseaseTrends, demand, geo, optimisation }) => {
        const weeks = [...new Set(demand.weekly.map((w) => w.week))].sort();
        const cats = Object.keys(CATEGORY).filter((c) => demand.weekly.some((w) => w.category === c));
        const symptomTotals = Object.entries(
          diseaseTrends.symptomWeeks.reduce((acc, s) => {
            acc[s.symptom] = (acc[s.symptom] ?? 0) + s.n;
            return acc;
          }, {}),
        )
          .map(([label, value]) => ({ label, value }))
          .sort((a, b) => b.value - a.value)
          .slice(0, 8);
        const maxBookings = Math.max(1, ...geo.patients.map((p) => p.bookings));
        return (
          <div className="stack" style={{ '--gap': '24px' }}>
            <PageHead eyebrow="AI insights" title="Population health & operations" lede="Computed live from bookings, triage checks, vitals and alerts on the platform." />

            <section className="card">
              <div className="card-head">
                <h2>
                  <Lightbulb size={18} style={{ verticalAlign: '-3px' }} /> Service optimisation
                </h2>
              </div>
              {optimisation.recommendations.length ? (
                <ul className="list">
                  {optimisation.recommendations.map((r) => (
                    <li key={r.text} className="row top" style={{ '--gap': '10px' }}>
                      <Badge tone={r.priority === 'high' ? 'danger' : r.priority === 'moderate' ? 'warn' : 'info'}>{r.priority}</Badge>
                      <span>{r.text}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">Supply is meeting demand everywhere right now.</p>
              )}
            </section>

            <div className="grid cols-4" style={{ '--gap': '12px' }}>
              <Kpi label="Avg time to assign" value={`${optimisation.avg_assign_minutes} min`} foot="Last 30 days" />
              <Kpi label="Matched instantly" value={optimisation.total ? `${Math.round((optimisation.instant / optimisation.total) * 100)}%` : '—'} foot={`${optimisation.instant} of ${optimisation.total} requests`} />
              <Kpi label="Bookings for 60+" value={demand.ageShare.seniorsPct === null ? '—' : `${demand.ageShare.seniorsPct}%`} foot={`${demand.ageShare.over_75} for patients 75+`} />
              <Kpi label="Cities served" value={geo.cities.filter((c) => c.patients).length} foot={`${geo.patients.length} patients mapped`} />
            </div>

            <div className="grid cols-2" style={{ alignItems: 'start' }}>
              <section className="card">
                <div className="card-head">
                  <h2>Disease trends · conditions</h2>
                  <span className="sub">Registered patients</span>
                </div>
                <BarList items={diseaseTrends.conditions.map((c) => ({ label: c.condition, value: c.patients }))} valueLabel={(v) => `${v} patient${v > 1 ? 's' : ''}`} />
              </section>
              <section className="card">
                <div className="card-head">
                  <h2>Reported symptoms</h2>
                  <span className="sub">Health-assistant checks, 8 weeks</span>
                </div>
                {symptomTotals.length ? <BarList items={symptomTotals.map((s) => ({ ...s, color: 'var(--accent)' }))} /> : <p className="muted">No assistant checks yet.</p>}
              </section>
            </div>

            <section className="card">
              <div className="card-head">
                <h2>Senior care demand</h2>
                <span className="sub">Bookings created per week, by service line</span>
              </div>
              {weeks.length ? (
                <BarChart
                  ariaLabel="Bookings per week by service category"
                  data={weeks.map((w) => ({ label: fmtDate(w), values: Object.fromEntries(cats.map((c) => [c, demand.weekly.find((x) => x.week === w && x.category === c)?.n ?? 0])) }))}
                  keys={cats.map((c) => ({ key: c, label: CATEGORY[c], color: CAT_COLORS[c] }))}
                />
              ) : (
                <p className="muted">No bookings in the last 8 weeks.</p>
              )}
              {demand.topServices.length > 0 && (
                <div className="row wrap" style={{ marginTop: 16, '--gap': '8px' }}>
                  <span className="small muted strong">Most requested (30 days):</span>
                  {demand.topServices.map((s) => (
                    <Badge key={s.name}>
                      {s.name} · {s.n}
                    </Badge>
                  ))}
                </div>
              )}
            </section>

            <section className="card">
              <div className="card-head">
                <h2>
                  <MapPinned size={18} style={{ verticalAlign: '-3px' }} /> Geographic health mapping
                </h2>
                <span className="sub">Circle size = bookings (30 days); red = open alerts</span>
              </div>
              <MapView
                tall
                ariaLabel="Map of patients and professionals"
                circles={geo.patients.map((p) => ({
                  id: p.id,
                  lat: p.lat,
                  lng: p.lng,
                  radius: 300 + (p.bookings / maxBookings) * 900,
                  color: p.open_alerts ? '#b3261e' : '#1d4f45',
                  popup: `${(p.conditions ?? []).join(', ') || 'No conditions recorded'} · ${p.bookings} bookings`,
                }))}
                markers={geo.professionals.map((p) => ({ id: p.id, lat: p.lat, lng: p.lng, icon: p.available ? PIN.pro(p.kind[0].toUpperCase()) : PIN.muted(p.kind[0].toUpperCase()), popup: `${p.name} · ${PRO_KIND[p.kind]}` }))}
              />
              <div className="table-wrap" style={{ marginTop: 16 }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>City</th>
                      <th className="right">Patients</th>
                      <th className="right">Professionals</th>
                      <th className="right">Bookings (30d)</th>
                      <th className="right">Alerts (30d)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {geo.cities.map((c) => (
                      <tr key={c.city}>
                        <td className="strong">{c.city}</td>
                        <td className="right num">{c.patients}</td>
                        <td className="right num">{c.professionals}</td>
                        <td className="right num">{c.bookings_30d}</td>
                        <td className="right num">{c.alerts_30d}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="card flush">
              <div className="card-head" style={{ padding: '20px 24px 0' }}>
                <h2>Supply vs demand (30 days)</h2>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>City</th>
                      <th>Professional type</th>
                      <th className="right">Requests</th>
                      <th className="right">Unassigned</th>
                      <th className="right">Available now</th>
                      <th className="right">Requests per professional</th>
                    </tr>
                  </thead>
                  <tbody>
                    {optimisation.supply.map((r) => (
                      <tr key={`${r.city}-${r.kind}`}>
                        <td>{r.city}</td>
                        <td>{PRO_KIND[r.kind]}</td>
                        <td className="right num">{r.requests}</td>
                        <td className="right num">{r.unassigned ? <Badge tone="danger">{r.unassigned}</Badge> : 0}</td>
                        <td className="right num">{r.available}</td>
                        <td className="right num">{r.available ? (r.requests / r.available).toFixed(1) : '∞'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        );
      }}
    </Async>
  );
}
