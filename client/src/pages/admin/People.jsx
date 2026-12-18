import { useState } from 'react';
import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../lib/api.js';
import { fmtDate, inr, PRO_KIND, timeAgo } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { FileCheck2, Star } from 'lucide-react';
import MarkPaid from '../../components/MarkPaid.jsx';
import { Async, Badge, Dialog, Empty, PageHead } from '../../components/ui.jsx';

const DOC_KIND = { registration: 'Registration certificate', id_proof: 'ID proof', qualification: 'Qualification', other: 'Other' };
const DOC_TONE = { pending: 'warn', approved: 'ok', rejected: 'danger' };

function DocumentsDialog({ pro, onClose, onChanged }) {
  const toast = useToast();
  const state = useApi(pro ? `/admin/professionals/${pro.user_id}/documents` : null, { keepPrevious: false });
  const review = async (doc, status) => {
    let note;
    if (status === 'rejected') {
      note = window.prompt('What should they fix? (shown to the professional)', 'The photo is not readable. Please upload a clearer copy.');
      if (note === null) return;
    }
    try {
      await api(`/admin/pro-documents/${doc.id}/review`, { method: 'POST', body: { status, note: note || undefined } });
      toast(status === 'approved' ? 'Document approved' : 'Sent back to the professional');
      state.reload();
      onChanged();
    } catch (err) {
      toast('Could not save', { body: err.message, tone: 'danger' });
    }
  };
  return (
    <Dialog open={Boolean(pro)} onClose={onClose} title={pro ? `${pro.name}: documents` : ''} wide>
      <Async state={state}>
        {({ documents }) =>
          documents.length ? (
            <ul className="list">
              {documents.map((d) => (
                <li key={d.id} className="row wrap between" style={{ '--gap': '10px' }}>
                  <div>
                    <div className="strong">
                      {DOC_KIND[d.kind]} {d.number && <span className="muted small">· {d.number}</span>}
                    </div>
                    <div className="tiny muted">
                      {d.file_name} · uploaded {fmtDate(d.created_at)}
                      {d.reviewed_by_name && ` · reviewed by ${d.reviewed_by_name}`}
                    </div>
                    {d.review_note && <div className="tiny">Note: {d.review_note}</div>}
                  </div>
                  <div className="row wrap" style={{ '--gap': '6px' }}>
                    <Badge tone={DOC_TONE[d.status]}>{d.status}</Badge>
                    <a className="btn sm" href={`/api/admin/pro-documents/${d.id}/file`} target="_blank" rel="noreferrer">
                      View
                    </a>
                    {d.status !== 'approved' && (
                      <button type="button" className="btn sm primary" onClick={() => review(d, 'approved')}>
                        Approve
                      </button>
                    )}
                    {d.status !== 'rejected' && (
                      <button type="button" className="btn sm ghost" onClick={() => review(d, 'rejected')}>
                        Reject
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="No documents yet">Ask the professional to upload their registration certificate and ID from their profile.</Empty>
          )
        }
      </Async>
    </Dialog>
  );
}

function Plans() {
  const toast = useToast();
  const state = useApi('/admin/subscriptions');
  const markPaid = async (s, method) => {
    try {
      await api(`/subscriptions/${s.id}/mark-paid`, { method: 'POST', body: { method } });
      toast(`${s.plan_name} for ${s.patient_name} marked as paid`);
      state.reload();
    } catch (err) {
      toast('Could not record the payment', { body: err.message, tone: 'danger' });
    }
  };
  return (
    <Async state={state}>
      {({ subscriptions }) =>
        subscriptions.length ? (
          <div className="card flush">
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Patient</th>
                    <th>Plan</th>
                    <th>Started</th>
                    <th>Status</th>
                    <th className="right">Monthly</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {subscriptions.map((s) => (
                    <tr key={s.id}>
                      <td className="strong">{s.patient_name}</td>
                      <td>{s.plan_name}</td>
                      <td className="small">{fmtDate(s.started_at, { year: 'numeric' })}</td>
                      <td>
                        <div className="row wrap" style={{ '--gap': '4px' }}>
                          <Badge tone={s.status === 'active' ? 'ok' : ''}>{s.status}</Badge>
                          {s.status === 'active' && (s.sponsor_org_id ? <Badge tone="brand">Sponsored</Badge> : <Badge tone={s.payment_status === 'paid' ? 'ok' : 'warn'}>{s.payment_status}</Badge>)}
                        </div>
                      </td>
                      <td className="right num">{inr(s.price_monthly)}</td>
                      <td className="right">
                        {s.status === 'active' && !s.sponsor_org_id && s.payment_status !== 'paid' && <MarkPaid onPaid={(method) => markPaid(s, method)} />}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="card">
            <Empty title="No plans yet" />
          </div>
        )
      }
    </Async>
  );
}

function Professionals() {
  const toast = useToast();
  const state = useApi('/admin/professionals');
  const [kind, setKind] = useState('all');
  const [docsFor, setDocsFor] = useState(null);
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
                      <th className="right">Rating</th>
                      <th>Documents</th>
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
                        <td className="right num nowrap">
                          {p.avg_rating ? (
                            <>
                              <Star size={13} aria-hidden="true" /> {p.avg_rating}
                              <div className="tiny muted">{p.ratings} ratings</div>
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>
                          <button type="button" className="btn sm ghost" onClick={() => setDocsFor(p)}>
                            <FileCheck2 size={15} /> {p.documents ? `${p.documents_approved}/${p.documents}` : 'None'}
                          </button>
                          {p.documents_pending > 0 && <Badge tone="warn">{p.documents_pending} to check</Badge>}
                        </td>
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
            <DocumentsDialog pro={docsFor} onClose={() => setDocsFor(null)} onChanged={state.reload} />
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
      <PageHead eyebrow="Operations" title="People" lede="Check documents and verify professionals before they receive visits, see every patient, and record plan payments." />
      <div className="tabs" role="tablist" style={{ width: 'fit-content', maxWidth: '100%' }}>
        {[
          ['professionals', 'Professionals'],
          ['patients', 'Patients'],
          ['plans', 'Plans'],
        ].map(([k, l]) => (
          <button key={k} type="button" role="tab" className="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>
      {tab === 'professionals' ? <Professionals /> : tab === 'plans' ? <Plans /> : <Patients />}
    </div>
  );
}
