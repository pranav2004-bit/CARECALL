import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, ShieldCheck, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import { fmtDate } from '../lib/format.js';
import { useApi } from '../lib/hooks.js';
import { Badge, Dialog, Field, FormError } from './ui.jsx';

/** Consent status, "download my data" and "delete my account" (DPDP Act 2023 rights). */
export default function PrivacyCard() {
  const { user, logout } = useAuth();
  const toast = useToast();
  const consents = useApi('/account/consents');
  const [deleting, setDeleting] = useState(false);
  const [form, setForm] = useState({ password: '', confirm: '' });
  const [state, setState] = useState({ pending: false, error: null });
  const fe = state.error?.fieldErrors ?? {};
  const canDelete = ['patient', 'family', 'professional'].includes(user.role);

  const accept = async () => {
    await api('/account/consents', { method: 'POST' });
    toast('Thank you. Your consent is recorded.');
    consents.reload();
  };

  const remove = async (e) => {
    e.preventDefault();
    setState({ pending: true, error: null });
    try {
      const res = await api('/account/delete', { method: 'POST', body: form });
      toast(res.method === 'deleted' ? 'Your account and data were deleted' : 'Your account was deleted and your details removed');
      await logout().catch(() => {});
      window.location.assign('/');
    } catch (err) {
      setState({ pending: false, error: err });
    }
  };

  const latest = consents.data?.consents?.[0];
  return (
    <section className="card stack">
      <h2 className="row" style={{ fontFamily: 'var(--font-body)', fontSize: '1.05rem', '--gap': '8px' }}>
        <ShieldCheck size={18} /> Privacy and your data
      </h2>
      {consents.data && (
        <div className="row wrap between" style={{ '--gap': '10px' }}>
          <span className="small">
            {consents.data.upToDate ? (
              <>
                <Badge tone="ok">Agreed</Badge> You accepted the <Link to="/terms">terms</Link> and <Link to="/privacy">privacy notice</Link>
                {latest && ` on ${fmtDate(latest.accepted_at, { year: 'numeric' })}`}.
              </>
            ) : (
              <>
                <Badge tone="warn">Action needed</Badge> Please read the <Link to="/terms">terms</Link> and <Link to="/privacy">privacy notice</Link> and accept them.
              </>
            )}
          </span>
          {!consents.data.upToDate && (
            <button type="button" className="btn sm primary" onClick={accept}>
              I accept
            </button>
          )}
        </div>
      )}
      <div className="row wrap" style={{ '--gap': '8px' }}>
        <a className="btn" href="/api/account/export" download>
          <Download size={17} /> Download my data
        </a>
        {canDelete && (
          <button type="button" className="btn ghost" style={{ color: "var(--danger)" }} onClick={() => setDeleting(true)}>
            <Trash2 size={17} /> Delete my account
          </button>
        )}
      </div>
      <p className="tiny muted">The download is a file with everything CareCall holds about you. Uploaded reports can be downloaded one by one from Health records.</p>

      <Dialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title="Delete your account?"
        footer={
          <>
            <button type="button" className="btn ghost" onClick={() => setDeleting(false)}>
              Keep my account
            </button>
            <button type="submit" form="delete-account" className="btn danger" disabled={state.pending}>
              {state.pending && <span className="spinner" />} Delete permanently
            </button>
          </>
        }
      >
        <form id="delete-account" className="stack" onSubmit={remove} noValidate>
          <p className="small">
            {user.role === 'patient'
              ? 'Your health records, medicines, readings, visits and alerts will be deleted. Family members will lose access. This cannot be undone.'
              : 'Your login and personal details will be deleted. This cannot be undone.'}{' '}
            Download your data first if you want a copy.
          </p>
          <Field label="Your password" error={fe.password}>
            {(p) => <input {...p} className="input" type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} />}
          </Field>
          <Field label="Type DELETE to confirm" error={fe.confirm}>
            {(p) => <input {...p} className="input" value={form.confirm} onChange={(e) => setForm((f) => ({ ...f, confirm: e.target.value.toUpperCase() }))} autoComplete="off" />}
          </Field>
          <FormError error={state.error && !Object.keys(fe).length ? state.error : null} />
        </form>
      </Dialog>
    </section>
  );
}
