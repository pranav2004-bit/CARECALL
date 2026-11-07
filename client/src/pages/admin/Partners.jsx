import { useState } from 'react';
import { Building2, KeyRound, Link2, Plus } from 'lucide-react';
import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../lib/api.js';
import { inr } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { Async, Badge, Dialog, Empty, Field, FormError, Kpi, PageHead } from '../../components/ui.jsx';

const KIND = { lab: 'Diagnostic lab', pharmacy: 'Pharmacy', supplier: 'Equipment supplier', corporate: 'Corporate wellness', insurer: 'Insurer' };

function OrgForm({ onDone }) {
  const [f, setF] = useState({ kind: 'lab', name: '', contactEmail: '', phone: '', city: '', commissionPct: '10' });
  const [state, setState] = useState({ pending: false, error: null });
  const fe = state.error?.fieldErrors ?? {};
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    setState({ pending: true, error: null });
    try {
      await api('/admin/partners', {
        method: 'POST',
        body: {
          kind: f.kind,
          name: f.name,
          contactEmail: f.contactEmail || undefined,
          phone: f.phone || undefined,
          city: f.city || undefined,
          commissionPct: ['lab', 'pharmacy', 'supplier'].includes(f.kind) ? Number(f.commissionPct) || 0 : 0,
        },
      });
      onDone();
    } catch (error) {
      setState({ pending: false, error });
    }
  };
  return (
    <form className="stack" onSubmit={submit} noValidate>
      <div className="grid cols-2">
        <Field label="Type">
          {(p) => (
            <select {...p} className="select" value={f.kind} onChange={set('kind')}>
              {Object.entries(KIND).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Name" error={fe.name}>
          {(p) => <input {...p} className="input" value={f.name} onChange={set('name')} />}
        </Field>
        <Field label="Contact email" error={fe.contactEmail} optional>
          {(p) => <input {...p} className="input" type="email" value={f.contactEmail} onChange={set('contactEmail')} />}
        </Field>
        <Field label="Phone" optional>
          {(p) => <input {...p} className="input" value={f.phone} onChange={set('phone')} />}
        </Field>
        <Field label="City" optional hint="Orders are routed to partners in the patient’s city first">
          {(p) => <input {...p} className="input" value={f.city} onChange={set('city')} />}
        </Field>
        {['lab', 'pharmacy', 'supplier'].includes(f.kind) && (
          <Field label="Commission (%)" error={fe.commissionPct}>
            {(p) => <input {...p} className="input" type="number" min="0" max="50" step="0.5" value={f.commissionPct} onChange={set('commissionPct')} />}
          </Field>
        )}
      </div>
      <FormError error={state.error && !Object.keys(fe).length ? state.error : null} />
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn primary" disabled={state.pending}>
          {state.pending && <span className="spinner" />} Add partner
        </button>
      </div>
    </form>
  );
}

function LoginForm({ org, onDone }) {
  const [f, setF] = useState({ name: '', email: '', phone: '', password: '' });
  const [state, setState] = useState({ pending: false, error: null });
  const fe = state.error?.fieldErrors ?? {};
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    setState({ pending: true, error: null });
    try {
      await api(`/admin/partners/${org.id}/users`, { method: 'POST', body: { ...f, phone: f.phone || undefined } });
      onDone(f.email);
    } catch (error) {
      setState({ pending: false, error });
    }
  };
  return (
    <form className="stack" onSubmit={submit} noValidate>
      <p className="muted small">Creates a portal login for {org.name}. Share the password with them privately; they can change it under Profile.</p>
      <div className="grid cols-2">
        <Field label="Name" error={fe.name}>{(p) => <input {...p} className="input" value={f.name} onChange={set('name')} />}</Field>
        <Field label="Email" error={fe.email}>{(p) => <input {...p} className="input" type="email" value={f.email} onChange={set('email')} />}</Field>
        <Field label="Phone" optional>{(p) => <input {...p} className="input" value={f.phone} onChange={set('phone')} />}</Field>
        <Field label="Temporary password" error={fe.password} hint="At least 10 characters">
          {(p) => <input {...p} className="input" type="password" autoComplete="new-password" value={f.password} onChange={set('password')} />}
        </Field>
      </div>
      <FormError error={state.error && !Object.keys(fe).length ? state.error : null} />
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn primary" disabled={state.pending}>
          {state.pending && <span className="spinner" />} Create login
        </button>
      </div>
    </form>
  );
}

function LinkTechnician({ org, onDone }) {
  const pros = useApi('/admin/professionals');
  const [id, setId] = useState('');
  const [error, setError] = useState(null);
  const techs = (pros.data?.professionals ?? []).filter((p) => p.kind === 'lab_tech');
  const submit = async (e) => {
    e.preventDefault();
    try {
      await api(`/admin/partners/${org.id}/professionals`, { method: 'POST', body: { professionalId: id } });
      onDone();
    } catch (err) {
      setError(err);
    }
  };
  return (
    <form className="stack" onSubmit={submit}>
      <p className="muted small">Visits done by a linked technician are attributed to {org.name}, which then uploads the reports and is charged commission on them.</p>
      <Field label="Lab technician">
        {(p) => (
          <select {...p} className="select" value={id} onChange={(e) => setId(e.target.value)}>
            <option value="">Choose a technician</option>
            {techs.map((t) => (
              <option key={t.user_id} value={t.user_id}>
                {t.name} · {t.city}
                {t.org_id === org.id ? ' (already linked)' : ''}
              </option>
            ))}
          </select>
        )}
      </Field>
      <FormError error={error} />
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn primary" disabled={!id}>
          Link technician
        </button>
      </div>
    </form>
  );
}

export default function Partners() {
  useDocumentTitle('Partners');
  const toast = useToast();
  const orgs = useApi('/admin/partners');
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7));
  const comm = useApi(`/admin/partners/commissions?month=${month}`);
  const [dialog, setDialog] = useState(null);

  const toggle = async (o) => {
    await api(`/admin/partners/${o.id}`, { method: 'PATCH', body: { active: !o.active } });
    toast(o.active ? `${o.name} deactivated` : `${o.name} activated`);
    orgs.reload();
  };
  const close = () => setDialog(null);

  return (
    <div className="stack" style={{ '--gap': '24px' }}>
      <PageHead
        eyebrow="Revenue streams"
        title="Partners"
        lede="Diagnostic labs, pharmacies and equipment suppliers fulfil care and pay commission; corporates sponsor parents’ plans; insurers see their policyholders’ statements."
        actions={
          <button type="button" className="btn primary" onClick={() => setDialog({ type: 'org' })}>
            <Plus size={18} /> Add partner
          </button>
        }
      />

      <Async state={comm} rows={1}>
        {(c) => (
          <div className="grid cols-4" style={{ '--gap': '12px' }}>
            <Kpi label="Commission due" value={inr(c.totals.commission)} foot={`Labs, pharmacies and suppliers · ${c.month}`} />
            <Kpi label="Corporate billing" value={inr(c.totals.corporateBilling)} foot={`Sponsored plans · ${c.month}`} />
          </div>
        )}
      </Async>

      <Async state={orgs}>
        {({ organisations }) =>
          organisations.length ? (
            <div className="card flush">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Partner</th>
                      <th>Type</th>
                      <th>City</th>
                      <th className="right">Commission</th>
                      <th className="right">Logins</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {organisations.map((o) => (
                      <tr key={o.id}>
                        <td>
                          <div className="strong">{o.name}</div>
                          <div className="tiny muted">{o.contact_email}</div>
                        </td>
                        <td className="small">{KIND[o.kind]}</td>
                        <td className="small">{o.city ?? '—'}</td>
                        <td className="right num">{['lab', 'pharmacy', 'supplier'].includes(o.kind) ? `${Number(o.commission_pct)}%` : '—'}</td>
                        <td className="right num">
                          {o.users}
                          {o.kind === 'lab' && <div className="tiny muted">{o.professionals} technicians</div>}
                        </td>
                        <td>{o.active ? <Badge tone="ok">Active</Badge> : <Badge>Inactive</Badge>}</td>
                        <td className="right nowrap">
                          <button type="button" className="btn ghost sm" onClick={() => setDialog({ type: 'login', org: o })} title="Create portal login">
                            <KeyRound size={16} /> Login
                          </button>
                          {o.kind === 'lab' && (
                            <button type="button" className="btn ghost sm" onClick={() => setDialog({ type: 'tech', org: o })}>
                              <Link2 size={16} /> Technician
                            </button>
                          )}
                          <button type="button" className="btn ghost sm" onClick={() => toggle(o)}>
                            {o.active ? 'Deactivate' : 'Activate'}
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
              <Empty icon={Building2} title="No partners yet">
                Add a lab, pharmacy, supplier, corporate or insurer to start routing work to them.
              </Empty>
            </div>
          )
        }
      </Async>

      <section className="card flush">
        <div className="card-head" style={{ padding: '20px 24px 0' }}>
          <h2>Commissions & billing</h2>
          <input className="input" type="month" aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)} style={{ width: 'auto', minHeight: 40 }} />
        </div>
        <Async state={comm}>
          {(c) => (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Partner</th>
                    <th>Type</th>
                    <th className="right">Gross</th>
                    <th className="right">Rate</th>
                    <th className="right">Commission</th>
                    <th className="right">Billed</th>
                  </tr>
                </thead>
                <tbody>
                  {c.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="strong">{l.name}</td>
                      <td className="small">{KIND[l.kind]}</td>
                      <td className="right num">{inr(l.gross)}</td>
                      <td className="right num">{['lab', 'pharmacy', 'supplier'].includes(l.kind) ? `${l.commission_pct}%` : '—'}</td>
                      <td className="right num">{l.commission ? inr(l.commission) : '—'}</td>
                      <td className="right num">{l.billed ? inr(l.billed) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Async>
      </section>

      <Dialog open={dialog?.type === 'org'} onClose={close} title="Add a partner" wide>
        {dialog?.type === 'org' && (
          <OrgForm
            onDone={() => {
              close();
              toast('Partner added', { body: 'Create a portal login for them next.' });
              orgs.reload();
              comm.reload();
            }}
          />
        )}
      </Dialog>
      <Dialog open={dialog?.type === 'login'} onClose={close} title={dialog?.org ? `Login for ${dialog.org.name}` : ''} wide>
        {dialog?.type === 'login' && (
          <LoginForm
            org={dialog.org}
            onDone={(email) => {
              close();
              toast('Login created', { body: `${email} can now sign in to the partner portal.` });
              orgs.reload();
            }}
          />
        )}
      </Dialog>
      <Dialog open={dialog?.type === 'tech'} onClose={close} title={dialog?.org ? `Link a technician to ${dialog.org.name}` : ''}>
        {dialog?.type === 'tech' && (
          <LinkTechnician
            org={dialog.org}
            onDone={() => {
              close();
              toast('Technician linked');
              orgs.reload();
            }}
          />
        )}
      </Dialog>
    </div>
  );
}
