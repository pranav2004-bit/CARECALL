import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, HeartHandshake, Stethoscope, UserRound } from 'lucide-react';
import { homeFor, useAuth } from '../../context/AuthContext.jsx';
import { useDocumentTitle } from '../../lib/hooks.js';
import AddressPicker from '../../components/AddressPicker.jsx';
import { Field, FormError } from '../../components/ui.jsx';
import { AuthLayout } from './Login.jsx';

const ROLES = [
  { id: 'patient', icon: UserRound, title: 'I need care', text: 'Book visits, track your health and get reminders.' },
  { id: 'family', icon: HeartHandshake, title: 'I’m caring for a parent', text: 'Monitor a family member, near or far.' },
  { id: 'professional', icon: Stethoscope, title: 'I’m a healthcare professional', text: 'Doctor, nurse, physio, caregiver, lab or ambulance.' },
];

const KINDS = [
  ['doctor', 'Doctor'],
  ['nurse', 'Nurse'],
  ['physio', 'Physiotherapist'],
  ['caregiver', 'Caregiver'],
  ['lab_tech', 'Lab technician'],
  ['ambulance', 'Ambulance provider'],
];

export default function Register() {
  useDocumentTitle('Create account');
  const [params] = useSearchParams();
  const initialRole = ROLES.some((r) => r.id === params.get('role')) ? params.get('role') : null;
  const [role, setRole] = useState(initialRole);
  const { register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    name: '',
    email: '',
    phone: '',
    password: '',
    city: '',
    dateOfBirth: '',
    gender: '',
    familyCode: '',
    relation: '',
    kind: 'doctor',
    specialization: '',
    qualification: '',
    experienceYears: '',
    acceptTerms: false,
  });
  const [place, setPlace] = useState({ address: '', lat: null, lng: null, city: '' });
  const [state, setState] = useState({ pending: false, error: null });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const fe = state.error?.fieldErrors ?? {};

  const submit = async (e) => {
    e.preventDefault();
    setState({ pending: true, error: null });
    const payload = {
      role,
      name: form.name,
      email: form.email,
      phone: form.phone,
      password: form.password,
      city: form.city || place.city,
      acceptTerms: form.acceptTerms,
    };
    if (role !== 'family') {
      Object.assign(payload, { address: place.address || undefined, lat: place.lat ?? undefined, lng: place.lng ?? undefined });
    }
    if (role === 'patient') {
      Object.assign(payload, { dateOfBirth: form.dateOfBirth || undefined, gender: form.gender || undefined });
    }
    if (role === 'family' && form.familyCode) Object.assign(payload, { familyCode: form.familyCode, relation: form.relation || 'Family' });
    if (role === 'professional') {
      Object.assign(payload, {
        kind: form.kind,
        specialization: form.specialization || undefined,
        qualification: form.qualification || undefined,
        experienceYears: form.experienceYears ? Number(form.experienceYears) : undefined,
      });
    }
    try {
      const user = await register(payload);
      navigate(user.role === 'family' && !form.familyCode ? '/family/link' : homeFor(user), { replace: true });
    } catch (error) {
      setState({ pending: false, error });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  if (!role) {
    return (
      <AuthLayout quote="“We needed a nurse that evening, not next week. Someone was at the door in twenty minutes.”">
        <div className="stack" style={{ '--gap': '24px' }}>
          <div>
            <h1>Create your account</h1>
            <p className="muted" style={{ marginTop: 6 }}>
              Already registered? <Link to="/login">Sign in</Link>
            </p>
          </div>
          <div className="stack" role="list">
            {ROLES.map((r) => (
              <button key={r.id} type="button" role="listitem" className="card tight row" style={{ textAlign: 'left', cursor: 'pointer', '--gap': '14px' }} onClick={() => setRole(r.id)}>
                <div className="icon-tile">
                  <r.icon size={22} />
                </div>
                <div>
                  <div className="strong">{r.title}</div>
                  <div className="small muted">{r.text}</div>
                </div>
              </button>
            ))}
          </div>
        </div>
      </AuthLayout>
    );
  }

  const current = ROLES.find((r) => r.id === role);
  return (
    <AuthLayout quote="“Medicine reminders come as a phone call now. Amma never misses her evening tablets.”">
      <form className="stack" onSubmit={submit} noValidate style={{ '--gap': '18px' }}>
        <button type="button" className="btn ghost sm" style={{ alignSelf: 'flex-start', paddingLeft: 4 }} onClick={() => setRole(null)}>
          <ArrowLeft size={18} /> Change account type
        </button>
        <div>
          <h1 style={{ fontSize: '1.9rem' }}>{current.title}</h1>
          <p className="muted" style={{ marginTop: 6 }}>{current.text}</p>
        </div>
        <FormError error={state.error && !Object.keys(fe).length ? state.error : state.error ? { message: 'Please fix the highlighted fields.' } : null} />

        <Field label="Full name" error={fe.name}>
          {(p) => <input {...p} className="input" value={form.name} onChange={set('name')} autoComplete="name" />}
        </Field>
        <div className="grid cols-2">
          <Field label="Email" error={fe.email}>
            {(p) => <input {...p} className="input" type="email" value={form.email} onChange={set('email')} autoComplete="email" />}
          </Field>
          <Field label="Mobile number" error={fe.phone} hint="For SMS, WhatsApp and call alerts">
            {(p) => <input {...p} className="input" type="tel" value={form.phone} onChange={set('phone')} autoComplete="tel" placeholder="98450 12345" />}
          </Field>
        </div>
        <Field label="Password" error={fe.password} hint="At least 8 characters, including a number">
          {(p) => <input {...p} className="input" type="password" value={form.password} onChange={set('password')} autoComplete="new-password" />}
        </Field>

        {role === 'patient' && (
          <div className="grid cols-2">
            <Field label="Date of birth" error={fe.dateOfBirth} optional>
              {(p) => <input {...p} className="input" type="date" value={form.dateOfBirth} onChange={set('dateOfBirth')} max={new Date().toISOString().slice(0, 10)} />}
            </Field>
            <Field label="Gender" optional>
              {(p) => (
                <select {...p} className="select" value={form.gender} onChange={set('gender')}>
                  <option value="">Prefer not to say</option>
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                  <option value="other">Other</option>
                </select>
              )}
            </Field>
          </div>
        )}

        {role === 'professional' && (
          <>
            <div className="grid cols-2">
              <Field label="Profession" error={fe.kind}>
                {(p) => (
                  <select {...p} className="select" value={form.kind} onChange={set('kind')}>
                    {KINDS.map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Years of experience" optional>
                {(p) => <input {...p} className="input" type="number" min="0" max="60" inputMode="numeric" value={form.experienceYears} onChange={set('experienceYears')} />}
              </Field>
            </div>
            <Field label="Specialisation" optional hint={form.kind === 'doctor' ? 'e.g. General Medicine, Geriatric Medicine, Pediatrics, Cardiology' : undefined}>
              {(p) => <input {...p} className="input" value={form.specialization} onChange={set('specialization')} />}
            </Field>
            <Field label="Qualification / registration" optional>
              {(p) => <input {...p} className="input" value={form.qualification} onChange={set('qualification')} placeholder="e.g. MBBS, MD · KMC Reg. 12345" />}
            </Field>
          </>
        )}

        <Field label="City" error={fe.city}>
          {(p) => <input {...p} className="input" value={form.city || place.city} onChange={set('city')} autoComplete="address-level2" />}
        </Field>

        {role !== 'family' && (
          <AddressPicker label={role === 'professional' ? 'Base location (where you start visits from)' : 'Home address'} value={place} onChange={setPlace} error={fe.address} />
        )}

        {role === 'family' && (
          <div className="card sunk stack" style={{ '--gap': '14px' }}>
            <div>
              <strong>Link your family member</strong>
              <p className="small muted">Ask them for the 8-character family code in their CareCall profile. You can also do this later.</p>
            </div>
            <div className="grid cols-2">
              <Field label="Family code" error={fe.familyCode} optional>
                {(p) => <input {...p} className="input" value={form.familyCode} onChange={set('familyCode')} style={{ textTransform: 'uppercase', letterSpacing: '0.12em' }} maxLength={8} />}
              </Field>
              <Field label="They are my…" optional>
                {(p) => <input {...p} className="input" value={form.relation} onChange={set('relation')} placeholder="Mother, Father…" list="relations" />}
              </Field>
              <datalist id="relations">
                {['Mother', 'Father', 'Grandmother', 'Grandfather', 'Spouse', 'Aunt', 'Uncle'].map((r) => (
                  <option key={r} value={r} />
                ))}
              </datalist>
            </div>
          </div>
        )}

        {role === 'professional' && <div className="callout brand small">Your profile is reviewed by the CareCall team before you start receiving visit requests.</div>}

        <div className="field">
          <label className="check" style={{ alignItems: 'flex-start' }}>
            <input
              type="checkbox"
              checked={form.acceptTerms}
              onChange={(e) => setForm((f) => ({ ...f, acceptTerms: e.target.checked }))}
              aria-invalid={fe.acceptTerms ? 'true' : undefined}
              aria-describedby={fe.acceptTerms ? 'accept-error' : undefined}
            />
            <span className="small">
              I have read the{' '}
              <Link to="/terms" target="_blank">
                terms of use
              </Link>{' '}
              and{' '}
              <Link to="/privacy" target="_blank">
                privacy notice
              </Link>
              , and I agree that CareCall may use my health information to arrange care and share it with the professionals and family members I choose.
            </span>
          </label>
          {fe.acceptTerms && (
            <div id="accept-error" className="error" role="alert">
              {fe.acceptTerms}
            </div>
          )}
        </div>

        <button className="btn primary lg block" disabled={state.pending}>
          {state.pending && <span className="spinner" />} Create account
        </button>
        <p className="tiny muted">CareCall is in a pilot. It is not an emergency service: in an emergency call 112 or 108.</p>
      </form>
    </AuthLayout>
  );
}
