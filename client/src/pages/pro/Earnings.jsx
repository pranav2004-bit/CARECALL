import { Link } from 'react-router-dom';
import { Wallet } from 'lucide-react';
import { fmtDate, fmtDateTime, inr } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { BarChart } from '../../components/charts.jsx';
import { Async, Badge, Empty, Kpi, PageHead } from '../../components/ui.jsx';

export default function Earnings() {
  useDocumentTitle('Earnings');
  const state = useApi('/pro/earnings');
  return (
    <Async state={state}>
      {(e) => (
        <div className="stack" style={{ '--gap': '24px' }}>
          <PageHead eyebrow="Earnings dashboard" title="Earnings" lede={`You receive ${Math.round(e.share * 100)}% of every visit fee. Plan-covered visits are paid at the standard rate by CareCall.`} />
          <div className="grid cols-4" style={{ '--gap': '12px' }}>
            <Kpi label="Today" value={inr(e.payout.today)} />
            <Kpi label="Last 7 days" value={inr(e.payout.week)} />
            <Kpi label="This month" value={inr(e.payout.month)} foot={`${e.planVisits} plan visits all-time`} />
            <Kpi label="All time" value={inr(e.payout.lifetime)} foot={`${e.visits} visits · ${e.onTimePct}% on time${e.rating?.count ? ` · ${e.rating.average}★ from ${e.rating.count} ratings` : ""}`} />
          </div>
          {e.uncollectedCash > 0 && (
            <div className="callout warn">
              <Wallet size={20} />
              <div>{inr(e.uncollectedCash)} from completed visits is still marked as not collected. Mark payments on each visit once received.</div>
            </div>
          )}
          <section className="card">
            <div className="card-head">
              <h2>Last 14 days</h2>
              <span className="sub">Your payout per day</span>
            </div>
            <BarChart ariaLabel="Payout per day for the last 14 days" data={e.daily.map((d) => ({ label: fmtDate(d.day).split(' ')[0], values: { payout: d.payout } }))} keys={[{ key: 'payout', label: 'Payout' }]} format={(v) => `₹${v >= 1000 ? `${Math.round(v / 100) / 10}k` : v}`} />
          </section>
          <section className="card flush">
            <div className="card-head" style={{ padding: '20px 24px 0' }}>
              <h2>Completed visits</h2>
            </div>
            {e.recent.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Patient</th>
                      <th>Service</th>
                      <th className="right">Fee</th>
                      <th>Payment</th>
                    </tr>
                  </thead>
                  <tbody>
                    {e.recent.map((b) => (
                      <tr key={b.id}>
                        <td className="small nowrap">{fmtDateTime(b.scheduled_at)}</td>
                        <td>{b.patient_name}</td>
                        <td>
                          <Link to={`/pro/visits/${b.id}`}>{b.service_name}</Link>
                        </td>
                        <td className="right num">{b.covered_by_plan ? 'Plan' : inr(b.price)}</td>
                        <td>{b.covered_by_plan || b.payment_status === 'paid' ? <Badge tone="ok">Settled</Badge> : <Badge tone="warn">Due</Badge>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty title="No completed visits yet">Your completed visits and fees appear here.</Empty>
            )}
          </section>
        </div>
      )}
    </Async>
  );
}
