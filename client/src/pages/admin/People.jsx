import { useState } from 'react';
import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../lib/api.js';
import { fmtDate, PRO_KIND, timeAgo } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { Async, Badge, PageHead } from '../../components/ui.jsx';

function Professionals() {
  const toast = useToast();
  const state = useApi('/admin/professionals');
  const [kind, setKind] = useState('all');
  const update = async (p, patch, message) => {
    await api(`/admin/professionals/${p.user_id}`, { method: 'PATCH', body: patch });
    toast(message);
    state.reload();
  };
  return (
    <Async state={state}>
      {({ professionals }) => {
        const list = professionals.filter((p) => kind === 'all' || p.kind === kind);
        return (
          <div className="stack">
            <div className="choices">
              {['all', ...Object.keys(PRO_KIND)].map((k) => (
                <label key={k} className="choice">
                  <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />
                  <span>{k === 'all' ? 'All' : PRO_KIND[k]}</span>
                </label>
              ))}
            </div>
            <div className="card flush">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Type</th>
                      <th>City</th>
                      <th className="right">Visits</th>
                      <th className="right">On time</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((p) => (
                      <tr key={p.user_id}>
                        <td>
                          <div className="strong">{p.name}</div>
                          <div className="tiny muted">
                            {p.qualification} · {p.experience_years} yrs · {p.phone}
                          </div>
                        </td>
                        <td className="small">
                          {PRO_KIND[p.kind]}
                          {p.specialization && <div className="tiny muted">{p.specialization}</div>}
                        </td>
                        <td className="small">{p.city}</td>
                        <td className="right num">
                          {p.completed_visits}
                          {p.active_visits > 0 && <div className="tiny muted">{p.active_visits} active</div>}
                        </td>
                        <td className="right num">{p.on_time_pct === null ? '—' : `${p.on_time_pct}%`}</td>
                        <td>
                          <div className="row wrap" style={{ '--gap': '4px' }}>
                            {p.verified ? <Badge tone="ok">Verified</Badge> : <Badge tone="warn">Pending</Badge>}
                            {p.verified && (p.available ? <Badge tone="brand">Available</Badge> : <Badge>Off duty</Badge>)}
                          </div>
                        </td>
                        <td className="right nowrap">
                          {!p.verified ? (
                            <button type="button" className="btn sm primary" onClick={() => update(p, { verified: true }, `${p.name} verified`)}>
                              Verify
                            </button>
                          ) : (
                            <button type="button" className="btn sm ghost" onClick={() => update(p, { verified: false }, `${p.name} suspended`)}>
                              Suspend
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        );
      }}
    </Async>
  );
}

function Patients() {
  const state = useApi('/admin/patients');
  return (
    <Async state={state}>
      {({ patients }) => (
        <div className="card flush">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>City</th>
                  <th>Conditions</th>
                  <th>Plan</th>
                  <th className="right">Family</th>
                  <th>Last reading</th>
                  <th className="right">Open alerts</th>
                </tr>
              </thead>
              <tbody>
                {patients.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div className="strong">{p.name}</div>
                      <div className="tiny muted">
                        {p.phone} · joined {fmtDate(p.created_at, { year: 'numeric' })}
                      </div>
                    </td>
                    <td className="small">{p.city}</td>
                    <td className="small">{(p.conditions ?? []).join(', ') || '—'}</td>
                    <td>{p.plan ? <Badge tone="brand">{p.plan}</Badge> : <span className="muted small">Pay per visit</span>}</td>
                    <td className="right num">{p.family_members}</td>
                    <td className="small">{p.last_vitals_at ? timeAgo(p.last_vitals_at) : '—'}</td>
                    <td className="right">{p.open_alerts ? <Badge tone="danger">{p.open_alerts}</Badge> : <span className="muted">0</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Async>
  );
}

export default function People() {
  useDocumentTitle('People');
  const [tab, setTab] = useState('professionals');
  return (
    <div className="stack" style={{ '--gap': '20px' }}>
      <PageHead eyebrow="Operations" title="People" lede="Verify professionals before they receive visits, and see every registered patient." />
      <div className="tabs" role="tablist" style={{ width: 'fit-content', maxWidth: '100%' }}>
        {[
          ['professionals', 'Professionals'],
          ['patients', 'Patients'],
        ].map(([k, l]) => (
          <button key={k} type="button" role="tab" className="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>
      {tab === 'professionals' ? <Professionals /> : <Patients />}
    </div>
  );
}
