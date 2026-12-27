import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff } from 'lucide-react';
import { homeFor, useAuth } from '../../context/AuthContext.jsx';
import { useDocumentTitle } from '../../lib/hooks.js';
import { Field, FormError, Logo } from '../../components/ui.jsx';

export function AuthLayout({ children, quote }) {
  return (
    <div className="auth">
      <div className="auth-panel">
        <div className="row between">
          <Logo to="/" />
          <Link to="/" className="btn ghost sm">
            <ArrowLeft size={18} /> Back to home
          </Link>
        </div>
        <div className="auth-form">{children}</div>
      </div>
      <aside className="auth-aside" aria-hidden="true">
        <div className="auth-aside-photo">
          <img src="/images/auth-home-visit.jpg" alt="" />
        </div>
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
    <AuthLayout quote="“The nurse messaged the moment she arrived, and again the moment she left. I always know what's happening.”">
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
      </div>
    </AuthLayout>
  );
}
