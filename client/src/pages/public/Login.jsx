import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { homeFor, useAuth } from '../../context/AuthContext.jsx';
import { useDocumentTitle } from '../../lib/hooks.js';
import { Field, FormError, Logo } from '../../components/ui.jsx';

// Demo accounts exist only when the server loaded its demo dataset (see server/src/db/seed.js).
const SHOW_DEMO = import.meta.env.DEV || import.meta.env.VITE_SHOW_DEMO === 'true';
const DEMO = [
  { email: 'kamala@carecall.demo', who: 'Kamala Iyer', role: 'Patient, 75' },
  { email: 'arjun@carecall.demo', who: 'Arjun Iyer', role: 'Son, in Dubai' },
  { email: 'suresh@carecall.demo', who: 'Dr. Suresh Kumar', role: 'Geriatric doctor' },
  { email: 'deepa@carecall.demo', who: 'Deepa Srinivas', role: 'Nurse · care manager' },
  { email: 'swift@carecall.demo', who: 'Swift Ambulance', role: 'Ambulance provider' },
  { email: 'admin@carecall.demo', who: 'Operations Desk', role: 'Admin' },
  { email: 'lab@carecall.demo', who: 'Greenleaf Diagnostics', role: 'Partner lab' },
  { email: 'pharmacy@carecall.demo', who: 'Tulsi Pharmacy', role: 'Partner pharmacy' },
  { email: 'corporate@carecall.demo', who: 'Northstar Technologies', role: 'Corporate wellness' },
  { email: 'insurer@carecall.demo', who: 'Banyan Health Insurance', role: 'Insurer' },
];
const DEMO_PASSWORD = 'CareCall@2026';

export function AuthLayout({ children, quote }) {
  return (
    <div className="auth">
      <div className="auth-panel">
        <Logo to="/" />
        <div className="auth-form">{children}</div>
      </div>
      <aside className="auth-aside" aria-hidden="true">
        <blockquote>{quote}</blockquote>
        <p style={{ color: '#c9d8d3', maxWidth: '40ch' }}>Doctors, nurses, physiotherapy, diagnostics and caregivers at home — with family kept in the loop.</p>
      </aside>
    </div>
  );
}

export default function Login() {
  useDocumentTitle('Sign in');
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [state, setState] = useState({ pending: false, error: null });

  const submit = async (e, creds) => {
    e?.preventDefault();
    setState({ pending: true, error: null });
    try {
      const user = await login(creds?.email ?? email, creds?.password ?? password);
      navigate(location.state?.from && location.state.from !== '/login' ? location.state.from : homeFor(user), { replace: true });
    } catch (error) {
      setState({ pending: false, error });
    }
  };

  const fieldErrors = state.error?.fieldErrors ?? {};

  return (
    <AuthLayout quote="“The doctor came home, and I could see the notes from Dubai before she had even left.”">
      <div className="stack" style={{ '--gap': '24px' }}>
        <div>
          <h1>Welcome back</h1>
          <p className="muted" style={{ marginTop: 6 }}>
            New to CareCall? <Link to="/register">Create an account</Link>
          </p>
        </div>
        <form className="stack" onSubmit={submit} noValidate>
          <Field label="Email" error={fieldErrors.email}>
            {(p) => <input {...p} className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />}
          </Field>
          <Field label="Password" error={fieldErrors.password}>
            {(p) => (
              <div style={{ position: 'relative' }}>
                <input {...p} className="input" type={show ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} style={{ paddingRight: 52 }} required />
                <button type="button" className="btn ghost icon sm" style={{ position: 'absolute', right: 5, top: 5 }} onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>
                  {show ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            )}
          </Field>
          <FormError error={state.error && !Object.keys(fieldErrors).length ? state.error : null} />
          <button className="btn primary lg block" disabled={state.pending}>
            {state.pending && <span className="spinner" />} Sign in
          </button>
        </form>

        {SHOW_DEMO && (
          <div className="stack" style={{ '--gap': '10px' }}>
            <div className="row between">
              <strong className="small">Demo accounts</strong>
              <span className="tiny muted">Password: {DEMO_PASSWORD}</span>
            </div>
            <div className="demo-accounts">
              {DEMO.map((d) => (
                <button key={d.email} type="button" onClick={() => submit(null, { email: d.email, password: DEMO_PASSWORD })} disabled={state.pending}>
                  <strong>{d.who}</strong>
                  <span>{d.role}</span>
                </button>
              ))}
            </div>
            <p className="tiny muted">These accounts and their history come from the demo seed data, not real people.</p>
          </div>
        )}
      </div>
    </AuthLayout>
  );
}
