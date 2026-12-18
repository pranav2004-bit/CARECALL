import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, FileUp, FlaskConical, Package, ShieldCheck, Truck, UserPlus, Users } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../lib/api.js';
import { fmtDate, fmtDateTime, inr } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import MarkPaid from '../../components/MarkPaid.jsx';
import { Async, Badge, Dialog, Empty, Field, FormError, Kpi, PageHead, StatusBadge } from '../../components/ui.jsx';

const KIND = {
  lab: { label: 'Diagnostic lab', icon: FlaskConical, work: '/partner/lab', workLabel: 'Lab visits' },
  pharmacy: { label: 'Pharmacy', icon: Package, work: '/partner/orders', workLabel: 'Orders' },
  supplier: { label: 'Equipment supplier', icon: Truck, work: '/partner/orders', workLabel: 'Orders' },
  corporate: { label: 'Corporate wellness', icon: Building2, work: '/partner/members', workLabel: 'Members' },
  insurer: { label: 'Insurer', icon: ShieldCheck, work: '/partner/policyholders', workLabel: 'Policyholders' },
};

const thisMonth = () => new Date().toISOString().slice(0, 7);

export function PartnerHome() {
  useDocumentTitle('Partner portal');
  const { user } = useAuth();
  const state = useApi('/partner/summary');
  const kind = user.profile?.org_kind;
  const meta = KIND[kind] ?? KIND.lab;
  return (
    <Async state={state}>
      {({ organisation: o, figures: f, commissionThisMonth }) => (
        <div className="stack" style={{ '--gap': '24px' }}>
          <PageHead
            eyebrow={`${meta.label} partner`}
            title={o.name}
            lede="Your CareCall partner portal. Figures cover this calendar month unless they say otherwise."
            actions={
              <Link to={meta.work} className="btn primary">
                <meta.icon size={18} /> {meta.workLabel}
              </Link>
            }
          />
          <div className="grid cols-4" style={{ '--gap': '12px' }}>
            {kind === 'lab' && (
              <>
                <Kpi label="Open visits" value={f.open_visits} />
                <Kpi label="Samples collected" value={f.completed_month} foot="This month" />
                <Kpi label="Reports to upload" value={f.reports_pending} foot="Completed visits without a report" />
                <Kpi label="Visit value" value={inr(f.revenue_month)} foot={`Commission ${inr(commissionThisMonth)} at ${Number(o.commission_pct)}%`} />
              </>
            )}
            {(kind === 'pharmacy' || kind === 'supplier') && (
              <>
                <Kpi label="Open orders" value={f.open_orders} />
                <Kpi label="Delivered" value={f.delivered_month} foot="This month" />
                <Kpi label="Sales" value={inr(f.revenue_month)} foot="Delivered, excluding delivery fees" />
                <Kpi label="CareCall commission" value={inr(commissionThisMonth)} foot={`${Number(o.commission_pct)}% of sales`} />
              </>
            )}
            {kind === 'corporate' && (
              <>
                <Kpi label="Covered parents" value={f.members} />
                <Kpi label="Monthly cost" value={inr(f.monthly_cost)} foot="Active sponsored plans" />
              </>
            )}
            {kind === 'insurer' && (
              <>
                <Kpi label="Policyholders" value={f.policyholders} foot="Patients who added your policy" />
                <Kpi label="Visit spend" value={inr(f.visit_spend_month)} foot="Completed visits this month" />
              </>
            )}
          </div>
          <div className="callout brand small">
            Questions about your partnership or payouts? Contact the CareCall operations desk. Your login only shows information for {o.name}.
          </div>
        </div>
      )}
    </Async>
  );
}

function ReportUpload({ booking, onDone, onCancel }) {
  const [title, setTitle] = useState(`${booking.service_name} report`);
  const [state, setState] = useState({ pending: false, error: null });
  const fileRef = useRef(null);
  const submit = async (e) => {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) return setState({ pending: false, error: new Error('Choose the report file') });
    const form = new FormData();
    form.append('title', title);
    form.append('file', file);
    setState({ pending: true, error: null });
    try {
      await api(`/partner/lab/bookings/${booking.id}/report`, { method: 'POST', form });
      onDone();
    } catch (error) {
      setState({ pending: false, error });
    }
  };
  return (
    <form className="stack" onSubmit={submit}>
      <p className="muted small">
        For {booking.patient_name} · sample collected {fmtDateTime(booking.completed_at)}. The patient and their family are notified as soon as you upload.
      </p>
      <Field label="Report title">{(p) => <input {...p} className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} />}</Field>
      <Field label="Report file" hint="PDF, JPG or PNG, up to 10 MB">
        {(p) => <input {...p} ref={fileRef} className="input" type="file" accept="application/pdf,image/jpeg,image/png" />}
      </Field>
      <FormError error={state.error} />
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn primary" disabled={state.pending}>
          {state.pending ? <span className="spinner" /> : <FileUp size={18} />} Upload report
        </button>
      </div>
    </form>
  );
}

export function LabVisits() {
  useDocumentTitle('Lab visits');
  const toast = useToast();
  const state = useApi('/partner/lab/bookings');
  const [uploading, setUploading] = useState(null);
  return (
    <div className="stack" style={{ '--gap': '20px' }}>
      <PageHead eyebrow="Diagnostic lab" title="Lab visits" lede="Home sample collections done by your technicians. Upload each report once the result is ready." />
      <Async state={state}>
        {({ bookings }) =>
          bookings.length ? (
            <div className="card flush">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Patient</th>
                      <th>Test</th>
                      <th>Technician</th>
                      <th>Status</th>
                      <th>Report</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bookings.map((b) => (
                      <tr key={b.id}>
                        <td className="small nowrap">
                          {fmtDateTime(b.scheduled_at)}
                          <div className="tiny muted">{b.reference}</div>
                        </td>
                        <td>{b.patient_name}</td>
                        <td>{b.service_name}</td>
                        <td className="small">{b.technician_name ?? '—'}</td>
                        <td>
                          <StatusBadge kind="booking" value={b.status} />
                        </td>
                        <td>
                          {b.reports?.length ? (
                            <Badge tone="ok">Uploaded {fmtDate(b.reports[0].created_at)}</Badge>
                          ) : b.status === 'completed' ? (
                            <button type="button" className="btn sm primary" onClick={() => setUploading(b)}>
                              <FileUp size={16} /> Upload
                            </button>
                          ) : (
                            <span className="small muted">After collection</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="card">
              <Empty icon={FlaskConical} title="No lab visits yet">
                Visits appear here when CareCall assigns one of your technicians.
              </Empty>
            </div>
          )
        }
      </Async>
      <Dialog open={Boolean(uploading)} onClose={() => setUploading(null)} title="Upload lab report">
        {uploading && (
          <ReportUpload
            booking={uploading}
            onCancel={() => setUploading(null)}
            onDone={() => {
              setUploading(null);
              toast('Report uploaded', { body: 'The patient and family have been notified.' });
              state.reload();
            }}
          />
        )}
      </Dialog>
    </div>
  );
}

const NEXT = {
  placed: [['confirmed', 'Confirm'], ['cancelled', 'Decline']],
  confirmed: [['out_for_delivery', 'Out for delivery'], ['cancelled', 'Cancel']],
  out_for_delivery: [['delivered', 'Mark delivered']],
};

export function PartnerOrders() {
  useDocumentTitle('Orders');
  const { user } = useAuth();
  const toast = useToast();
  const state = useApi('/partner/orders');
  const markPaid = async (o, method) => {
    try {
      await api(`/partner/orders/${o.id}/mark-paid`, { method: 'POST', body: { method } });
      toast(`Payment recorded for ${o.reference}`);
      state.reload();
    } catch (err) {
      toast('Could not record the payment', { body: err.message, tone: 'danger' });
    }
  };
  const move = async (o, status) => {
    try {
      await api(`/partner/orders/${o.id}/status`, { method: 'POST', body: { status } });
      toast(`Order ${o.reference} updated`, { body: 'The customer has been notified.' });
      state.reload();
    } catch (err) {
      toast('Could not update the order', { body: err.message, tone: 'danger' });
    }
  };
  return (
    <div className="stack" style={{ '--gap': '20px' }}>
      <PageHead
        eyebrow={user.profile?.org_kind === 'supplier' ? 'Equipment supplier' : 'Pharmacy'}
        title="Orders"
        lede="Orders routed to you by CareCall. Check the prescription before confirming prescription-only items."
      />
      <Async state={state}>
        {({ orders }) =>
          orders.length ? (
            <div className="stack" style={{ '--gap': '10px' }}>
              {orders.map((o) => (
                <article key={o.id} className="card tight stack" style={{ '--gap': '8px' }}>
                  <div className="row wrap between">
                    <div>
                      <div className="strong">
                        {o.reference} · {o.patient_name}
                      </div>
                      <div className="small muted">
                        {fmtDateTime(o.created_at)} · {o.address} · {o.patient_phone}
                      </div>
                    </div>
                    <div className="row" style={{ '--gap': '8px' }}>
                      <StatusBadge kind="order" value={o.status} />
                      <Badge tone={o.payment_status === 'paid' ? 'ok' : 'warn'}>{o.payment_status === 'paid' ? 'Paid' : 'Collect on delivery'}</Badge>
                      <span className="strong">{inr(o.total)}</span>
                    </div>
                  </div>
                  <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                    {o.items.map((i) => (
                      <li key={i.productId}>
                        {i.quantity} × {i.name} {i.rxRequired && <Badge tone="accent">Rx</Badge>}
                      </li>
                    ))}
                  </ul>
                  <div className="row wrap" style={{ '--gap': '8px' }}>
                    {o.prescription_document_id && (
                      <a className="btn sm" href={`/api/partner/orders/${o.id}/prescription`} target="_blank" rel="noreferrer">
                        View prescription
                      </a>
                    )}
                    {(NEXT[o.status] ?? []).map(([s, label]) => (
                      <button key={s} type="button" className={`btn sm ${s === 'cancelled' ? 'ghost' : 'primary'}`} onClick={() => move(o, s)}>
                        {label}
                      </button>
                    ))}
                    {o.payment_status !== 'paid' && o.status !== 'cancelled' && <MarkPaid label="Collected…" onPaid={(method) => markPaid(o, method)} />}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="card">
              <Empty icon={Package} title="No orders yet">
                Orders from CareCall patients in your area appear here.
              </Empty>
            </div>
          )
        }
      </Async>
    </div>
  );
}

export function CorporateMembers() {
  useDocumentTitle('Members');
  const toast = useToast();
  const members = useApi('/partner/members');
  const [month, setMonth] = useState(thisMonth());
  const invoice = useApi(`/partner/invoice?month=${month}`);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ familyCode: '', planCode: 'gold' });
  const [state, setState] = useState({ pending: false, error: null });
  const fe = state.error?.fieldErrors ?? {};

  const add = async (e) => {
    e.preventDefault();
    setState({ pending: true, error: null });
    try {
      const res = await api('/partner/members', { method: 'POST', body: form });
      toast(`${res.patient.name} is now covered`, { body: `${res.plan.name} is active.` });
      setAdding(false);
      setForm({ familyCode: '', planCode: 'gold' });
      setState({ pending: false, error: null });
      members.reload();
      invoice.reload();
    } catch (error) {
      setState({ pending: false, error });
    }
  };
  const end = async (m) => {
    await api(`/partner/members/${m.subscription_id}`, { method: 'DELETE' });
    toast(`Coverage ended for ${m.patient_name}`);
    members.reload();
    invoice.reload();
  };

  return (
    <div className="stack" style={{ '--gap': '20px' }}>
      <PageHead
        eyebrow="Corporate wellness"
        title="Covered parents"
        lede="Employees share their parent’s 8-character CareCall family code. You choose the plan; CareCall bills you monthly."
        actions={
          <button type="button" className="btn primary" onClick={() => setAdding(true)}>
            <UserPlus size={18} /> Add a parent
          </button>
        }
      />
      <Async state={members}>
        {({ members: list }) =>
          list.length ? (
            <div className="card flush">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Parent</th>
                      <th>City</th>
                      <th>Plan</th>
                      <th className="right">Monthly</th>
                      <th>Since</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((m) => (
                      <tr key={m.subscription_id}>
                        <td className="strong">{m.patient_name}</td>
                        <td className="small">{m.city}</td>
                        <td>
                          <Badge tone="brand">{m.plan_name}</Badge>
                        </td>
                        <td className="right num">{inr(m.price_monthly)}</td>
                        <td className="small">{fmtDate(m.started_at, { year: 'numeric' })}</td>
                        <td className="right">
                          <button type="button" className="btn ghost sm" onClick={() => end(m)}>
                            End coverage
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="card">
              <Empty icon={Users} title="No parents covered yet">
                Add your first employee’s parent with their family code.
              </Empty>
            </div>
          )
        }
      </Async>
      <section className="card">
        <div className="card-head">
          <h2>Invoice</h2>
          <input className="input" type="month" aria-label="Invoice month" value={month} onChange={(e) => setMonth(e.target.value)} style={{ width: 'auto', minHeight: 40 }} />
        </div>
        <Async state={invoice} rows={2}>
          {(inv) => (
            <>
              <ul className="list small">
                {inv.lines.map((l, i) => (
                  <li key={i} className="row between">
                    <span>
                      {l.patient_name} · {l.plan_name}
                    </span>
                    <span className="num">{inr(l.amount)}</span>
                  </li>
                ))}
                {!inv.lines.length && <li className="muted">No covered plans in this month.</li>}
              </ul>
              <div className="row between" style={{ marginTop: 12 }}>
                <span className="strong">Total for {inv.month}</span>
                <span className="display" style={{ fontSize: '1.4rem' }}>
                  {inr(inv.total)}
                </span>
              </div>
            </>
          )}
        </Async>
      </section>
      <Dialog open={adding} onClose={() => setAdding(false)} title="Cover a parent’s care plan">
        <form className="stack" onSubmit={add}>
          <Field label="Family code" error={fe.familyCode} hint="From the parent’s CareCall profile">
            {(p) => <input {...p} className="input" value={form.familyCode} onChange={(e) => setForm((f) => ({ ...f, familyCode: e.target.value.toUpperCase() }))} maxLength={8} style={{ letterSpacing: '0.15em' }} />}
          </Field>
          <Field label="Plan">
            {(p) => (
              <select {...p} className="select" value={form.planCode} onChange={(e) => setForm((f) => ({ ...f, planCode: e.target.value }))}>
                <option value="silver">Silver Care · ₹2,999/month</option>
                <option value="gold">Gold Care · ₹4,999/month</option>
                <option value="platinum">Platinum Care · ₹9,999/month</option>
              </select>
            )}
          </Field>
          <FormError error={state.error && !Object.keys(fe).length ? state.error : null} />
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn primary" disabled={state.pending}>
              {state.pending && <span className="spinner" />} Activate plan
            </button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function Policyholders() {
  useDocumentTitle('Policyholders');
  const state = useApi('/partner/policyholders');
  const [open, setOpen] = useState(null);
  const [month, setMonth] = useState(thisMonth());
  const statement = useApi(open ? `/partner/policyholders/${open.id}/statement?month=${month}` : null);
  return (
    <div className="stack" style={{ '--gap': '20px' }}>
      <PageHead eyebrow="Insurer" title="Policyholders" lede="CareCall patients who added your policy. Statements show services and amounts only; clinical notes stay with the patient." />
      <Async state={state}>
        {({ policyholders }) =>
          policyholders.length ? (
            <div className="card flush">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Policyholder</th>
                      <th>Policy</th>
                      <th>Plan</th>
                      <th className="right">Visits (90 days)</th>
                      <th className="right">Spend (90 days)</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {policyholders.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <div className="strong">{p.name}</div>
                          <div className="tiny muted">{p.city}</div>
                        </td>
                        <td className="small">{p.policy_number ?? '—'}</td>
                        <td className="small">{p.plan_name ?? 'Pay per visit'}</td>
                        <td className="right num">{p.visits_90d}</td>
                        <td className="right num">{inr(p.spend_90d)}</td>
                        <td className="right">
                          <button type="button" className="btn sm" onClick={() => setOpen(p)}>
                            Statement
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="card">
              <Empty icon={ShieldCheck} title="No policyholders yet">
                Patients add their insurer and policy number in their CareCall profile.
              </Empty>
            </div>
          )
        }
      </Async>
      <Dialog open={Boolean(open)} onClose={() => setOpen(null)} title={open ? `Statement — ${open.name}` : ''} wide>
        {open && (
          <div className="stack">
            <input className="input" type="month" aria-label="Statement month" value={month} onChange={(e) => setMonth(e.target.value)} style={{ width: 'auto' }} />
            <Async state={statement} rows={2}>
              {(st) => (
                <>
                  <div className="table-wrap">
                    <table className="table">
                      <thead>
                        <tr>
                          <th>Date</th>
                          <th>Item</th>
                          <th className="right">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {st.visits.map((v) => (
                          <tr key={v.reference}>
                            <td className="small nowrap">{fmtDate(v.date, { year: 'numeric' })}</td>
                            <td>
                              {v.service} <span className="tiny muted">{v.reference}</span> {v.covered_by_plan && <Badge>In plan</Badge>}
                            </td>
                            <td className="right num">{inr(v.amount)}</td>
                          </tr>
                        ))}
                        {st.orders.map((o) => (
                          <tr key={o.reference}>
                            <td className="small nowrap">{fmtDate(o.date, { year: 'numeric' })}</td>
                            <td>
                              Pharmacy / equipment order <span className="tiny muted">{o.reference}</span>
                            </td>
                            <td className="right num">{inr(o.amount)}</td>
                          </tr>
                        ))}
                        {!st.visits.length && !st.orders.length && (
                          <tr>
                            <td colSpan={3} className="muted">
                              Nothing billed in this month.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div className="row between">
                    <span className="strong">Total</span>
                    <span className="strong num">{inr(st.total)}</span>
                  </div>
                </>
              )}
            </Async>
          </div>
        )}
      </Dialog>
    </div>
  );
}
