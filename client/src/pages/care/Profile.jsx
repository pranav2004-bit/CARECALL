import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, KeyRound, RefreshCw, UserMinus, UserPlus, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { usePatient } from '../../context/PatientContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../lib/api.js';
import { PRO_KIND } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import AddressPicker from '../../components/AddressPicker.jsx';
import DeviceAlerts from '../../components/DeviceAlerts.jsx';
import PrivacyCard from '../../components/PrivacyCard.jsx';
import ProDocuments from '../../components/ProDocuments.jsx';
import { Badge, Field, FormError, PageHead } from '../../components/ui.jsx';
import LanguagePicker from '../../components/LanguagePicker.jsx';

function ConditionsInput({ value, onChange }) {
  const [draft, setDraft] = useState('');
  const add = () => {
    const v = draft.trim();
    if (v && !value.includes(v)) onChange([...value, v]);
    setDraft('');
  };
  return (
    <div className="field">
      <label htmlFor="conditions">Health conditions</label>
      <div className="row wrap" style={{ '--gap': '6px' }}>
        {value.map((c) => (
          <span key={c} className="badge brand">
            {c}
            <button type="button" onClick={() => onChange(value.filter((x) => x !== c))} aria-label={`Remove ${c}`} style={{ border: 0, background: 'none', color: 'inherit', cursor: 'pointer', padding: 0, display: 'grid' }}>
              <X size={14} />
            </button>
          </span>
        ))}
      </div>
      <div className="row" style={{ '--gap': '8px' }}>
        <input
          id="conditions"
          className="input"
          value={draft}
          list="common-conditions"
          placeholder="e.g. Hypertension"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              add();
            }
          }}
        />
        <button type="button" className="btn" onClick={add}>
          Add
        </button>
      </div>
      <datalist id="common-conditions">
        {['Hypertension', 'Type 2 Diabetes', 'Heart failure', 'Atrial fibrillation', 'COPD', 'Asthma', 'Osteoarthritis', 'Previous stroke', "Parkinson's disease", 'Dementia', 'Chronic kidney disease', 'High cholesterol', 'Hypothyroidism'].map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>
      <span className="hint">These help the health assistant and risk indicators personalise their advice.</span>
    </div>
  );
}

function FamilyCircle() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const members = useApi('/family/members');
  const code = user.profile?.family_code;

  const regenerate = async () => {
    if (!window.confirm('Create a new code? The old one stops working (already-linked family stay linked).')) return;
    const res = await api('/family/code', { method: 'POST' });
    setUser({ ...user, profile: { ...user.profile, family_code: res.code } });
    toast('New family code created');
  };
  const remove = async (m) => {
    if (!window.confirm(`Remove ${m.name}? They will no longer see your health updates.`)) return;
    await api(`/family/link/${m.id}`, { method: 'DELETE' });
    members.reload();
    toast(`${m.name} removed`);
  };

  return (
    <section className="card stack">
      <h2 style={{ fontFamily: 'var(--font-body)', fontSize: '1.05rem' }}>Family circle</h2>
      <p className="small muted">Share this code with your children or relatives. Once linked, they can see your health updates, book visits for you and receive emergency alerts.</p>
      <div className="row wrap" style={{ '--gap': '10px' }}>
        <code className="family-code">{code}</code>
        <button type="button" className="btn icon" aria-label="Copy family code" onClick={() => navigator.clipboard?.writeText(code).then(() => toast('Code copied'))}>
          <Copy size={18} />
        </button>
        <button type="button" className="btn ghost sm" onClick={regenerate}>
          <RefreshCw size={16} /> New code
        </button>
      </div>
      {members.data?.members.length ? (
        <ul className="list">
          {members.data.members.map((m) => (
            <li key={m.id} className="row" style={{ '--gap': '10px' }}>
              <div className="grow">
                <div className="strong">{m.name}</div>
                <div className="small muted">
                  {m.relation} · {m.phone}
                </div>
              </div>
              <button type="button" className="btn ghost sm" onClick={() => remove(m)}>
                <UserMinus size={16} /> Remove
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="small muted">No family members linked yet.</p>
      )}
    </section>
  );
}

function LinkedPatients() {
  const { linked, reloadLinked } = usePatient();
  const toast = useToast();
  const unlink = async (p) => {
    if (!window.confirm(`Stop following ${p.name}?`)) return;
    await api(`/family/link/${p.id}`, { method: 'DELETE' });
    await reloadLinked();
    toast(`Unlinked from ${p.name}`);
  };
  return (
    <section className="card stack">
      <div className="row between">
        <h2 style={{ fontFamily: 'var(--font-body)', fontSize: '1.05rem' }}>People you care for</h2>
        <Link to="/family/link" className="btn sm">
          <UserPlus size={16} /> Link someone
        </Link>
      </div>
      <ul className="list">
        {linked.map((p) => (
          <li key={p.id} className="row" style={{ '--gap': '10px' }}>
            <div className="grow">
              <div className="strong">{p.name}</div>
              <div className="small muted">
                {p.relation} · {p.city}
              </div>
            </div>
            <button type="button" className="btn ghost sm" onClick={() => unlink(p)}>
              Unlink
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ChangePassword() {
  const toast = useToast();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '' });
  const [state, setState] = useState({ pending: false, error: null });
  const fe = state.error?.fieldErrors ?? {};
  const submit = async (e) => {
    e.preventDefault();
    setState({ pending: true, error: null });
    try {
      await api('/auth/change-password', { method: 'POST', body: form });
      setForm({ currentPassword: '', newPassword: '' });
      toast('Password changed');
      setState({ pending: false, error: null });
    } catch (error) {
      setState({ pending: false, error });
    }
  };
  return (
    <form className="card stack" onSubmit={submit} noValidate>
      <h2 className="row" style={{ fontFamily: 'var(--font-body)', fontSize: '1.05rem', '--gap': '8px' }}>
        <KeyRound size={18} /> Password
      </h2>
      <div className="grid cols-2">
        <Field label="Current password" error={fe.currentPassword}>
          {(p) => <input {...p} className="input" type="password" autoComplete="current-password" value={form.currentPassword} onChange={(e) => setForm((f) => ({ ...f, currentPassword: e.target.value }))} />}
        </Field>
        <Field label="New password" error={fe.newPassword} hint="8+ characters with a number">
          {(p) => <input {...p} className="input" type="password" autoComplete="new-password" value={form.newPassword} onChange={(e) => setForm((f) => ({ ...f, newPassword: e.target.value }))} />}
        </Field>
      </div>
      <FormError error={state.error && !Object.keys(fe).length ? state.error : null} />
      <div>
        <button className="btn" disabled={state.pending || !form.currentPassword || !form.newPassword}>
          Change password
        </button>
      </div>
    </form>
  );
}

export default function Profile() {
  useDocumentTitle('Profile');
  const { user, setUser } = useAuth();
  const toast = useToast();
  const p = user.profile ?? {};
  const [form, setForm] = useState({
    name: user.name,
    phone: user.phone ?? '',
    city: user.city ?? '',
    dateOfBirth: p.date_of_birth ?? '',
    gender: p.gender ?? '',
    bloodGroup: p.blood_group ?? '',
    conditions: p.conditions ?? [],
    allergies: p.allergies ?? '',
    emergencyContact: p.emergency_contact ?? '',
    mobility: p.mobility ?? '',
    insurerOrgId: p.insurer_org_id ?? '',
    policyNumber: p.policy_number ?? '',
    specialization: p.specialization ?? '',
    qualification: p.qualification ?? '',
    languages: p.languages ?? '',
    serviceRadiusKm: p.service_radius_km ?? 15,
    available: p.available ?? true,
  });
  const insurers = useApi(user.role === 'patient' ? '/catalog/insurers' : null);
  const [place, setPlace] = useState({ address: user.address ?? '', lat: user.lat, lng: user.lng, city: user.city ?? '' });
  const [state, setState] = useState({ pending: false, error: null });
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const fe = state.error?.fieldErrors ?? {};

  const save = async (e) => {
    e.preventDefault();
    setState({ pending: true, error: null });
    const payload = { name: form.name, phone: form.phone, city: form.city };
    if (!['family', 'partner'].includes(user.role)) Object.assign(payload, { address: place.address, lat: place.lat ?? null, lng: place.lng ?? null });
    if (user.role === 'patient') {
      Object.assign(payload, {
        dateOfBirth: form.dateOfBirth || null,
        gender: form.gender || null,
        bloodGroup: form.bloodGroup || null,
        conditions: form.conditions,
        allergies: form.allergies || null,
        emergencyContact: form.emergencyContact || null,
        insurerOrgId: form.insurerOrgId || null,
        policyNumber: form.policyNumber || null,
        mobility: form.mobility || null,
      });
    }
    if (user.role === 'professional') {
      Object.assign(payload, {
        specialization: form.specialization || null,
        qualification: form.qualification || null,
        languages: form.languages || null,
        serviceRadiusKm: Number(form.serviceRadiusKm),
        available: form.available,
      });
    }
    try {
      const { user: updated } = await api('/auth/me', { method: 'PATCH', body: payload });
      setUser(updated);
      toast('Profile saved');
      setState({ pending: false, error: null });
    } catch (error) {
      setState({ pending: false, error });
    }
  };

  return (
    <div className="stack" style={{ '--gap': '24px', maxWidth: 880 }}>
      <PageHead
        eyebrow="Account"
        title="Profile"
        actions={user.role === 'professional' && <Badge tone={p.verified ? 'ok' : 'warn'}>{p.verified ? `Verified ${PRO_KIND[p.kind]}` : 'Verification pending'}</Badge>}
      />
      {['patient', 'family'].includes(user.role) && (
        <section className="card">
          <LanguagePicker />
          <p className="tiny muted" style={{ marginTop: 8 }}>Home, SOS and medicine screens are available in Hindi and Kannada. The choice is saved on this device.</p>
        </section>
      )}
      <form className="card stack" onSubmit={save} noValidate style={{ '--gap': '18px' }}>
        <h2 style={{ fontFamily: 'var(--font-body)', fontSize: '1.05rem' }}>Personal details</h2>
        <div className="grid cols-2">
          <Field label="Full name" error={fe.name}>
            {(pp) => <input {...pp} className="input" value={form.name} onChange={set('name')} autoComplete="name" />}
          </Field>
          <Field label="Mobile number" error={fe.phone} hint="Used for SMS, WhatsApp and call alerts">
            {(pp) => <input {...pp} className="input" type="tel" value={form.phone} onChange={set('phone')} autoComplete="tel" />}
          </Field>
          <Field label="Email">{(pp) => <input {...pp} className="input" value={user.email} disabled />}</Field>
          <Field label="City" error={fe.city}>
            {(pp) => <input {...pp} className="input" value={form.city} onChange={set('city')} />}
          </Field>
        </div>
        {!['family', 'partner'].includes(user.role) && <AddressPicker label={user.role === 'professional' ? 'Base location' : 'Home address'} value={place} onChange={setPlace} error={fe.address} />}

        {user.role === 'patient' && (
          <>
            <hr className="divider" style={{ margin: 0 }} />
            <h2 style={{ fontFamily: 'var(--font-body)', fontSize: '1.05rem' }}>Medical details</h2>
            <div className="grid cols-2">
              <Field label="Date of birth">{(pp) => <input {...pp} className="input" type="date" value={form.dateOfBirth} onChange={set('dateOfBirth')} />}</Field>
              <Field label="Gender">
                {(pp) => (
                  <select {...pp} className="select" value={form.gender} onChange={set('gender')}>
                    <option value="">Prefer not to say</option>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="other">Other</option>
                  </select>
                )}
              </Field>
              <Field label="Blood group">
                {(pp) => (
                  <select {...pp} className="select" value={form.bloodGroup} onChange={set('bloodGroup')}>
                    <option value="">Not known</option>
                    {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((g) => (
                      <option key={g}>{g}</option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Mobility">
                {(pp) => (
                  <select {...pp} className="select" value={form.mobility} onChange={set('mobility')}>
                    <option value="">Not specified</option>
                    <option value="independent">Independent</option>
                    <option value="needs_support">Needs support</option>
                    <option value="wheelchair">Wheelchair user</option>
                    <option value="bedridden">Bedridden</option>
                  </select>
                )}
              </Field>
            </div>
            <ConditionsInput value={form.conditions} onChange={(conditions) => setForm((f) => ({ ...f, conditions }))} />
            <div className="grid cols-2">
              <Field label="Allergies" optional>
                {(pp) => <input {...pp} className="input" value={form.allergies} onChange={set('allergies')} placeholder="e.g. Penicillin" />}
              </Field>
              <Field label="Emergency contact" optional>
                {(pp) => <input {...pp} className="input" value={form.emergencyContact} onChange={set('emergencyContact')} placeholder="Name, relation, phone" />}
              </Field>
            </div>
            <div className="grid cols-2">
              <Field label="Health insurer" optional hint="Your insurer sees visit and order amounts, never clinical notes">
                {(pp) => (
                  <select {...pp} className="select" value={form.insurerOrgId} onChange={set('insurerOrgId')}>
                    <option value="">No insurer / not listed</option>
                    {(insurers.data?.insurers ?? []).map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Policy number" optional>
                {(pp) => <input {...pp} className="input" value={form.policyNumber} onChange={set('policyNumber')} disabled={!form.insurerOrgId} />}
              </Field>
            </div>
          </>
        )}

        {user.role === 'professional' && (
          <>
            <hr className="divider" style={{ margin: 0 }} />
            <h2 style={{ fontFamily: 'var(--font-body)', fontSize: '1.05rem' }}>Professional details</h2>
            <label className="check">
              <input type="checkbox" checked={form.available} onChange={(e) => setForm((f) => ({ ...f, available: e.target.checked }))} />
              <span>
                <strong>Available for new visits</strong>
                <br />
                <span className="small muted">Turn off when you are on leave — you will not be matched to new requests.</span>
              </span>
            </label>
            <div className="grid cols-2">
              <Field label="Specialisation">{(pp) => <input {...pp} className="input" value={form.specialization} onChange={set('specialization')} />}</Field>
              <Field label="Qualification / registration">{(pp) => <input {...pp} className="input" value={form.qualification} onChange={set('qualification')} />}</Field>
              <Field label="Languages">{(pp) => <input {...pp} className="input" value={form.languages} onChange={set('languages')} placeholder="Kannada, Hindi, English" />}</Field>
              <Field label="Service radius (km)" error={fe.serviceRadiusKm}>
                {(pp) => <input {...pp} className="input" type="number" min="1" max="60" value={form.serviceRadiusKm} onChange={set('serviceRadiusKm')} />}
              </Field>
            </div>
          </>
        )}

        <FormError error={state.error && !Object.keys(fe).length ? state.error : null} />
        <div>
          <button className="btn primary" disabled={state.pending}>
            {state.pending && <span className="spinner" />} Save profile
          </button>
        </div>
      </form>

      {user.role === 'professional' && <ProDocuments />}
      <DeviceAlerts />
      {user.role === 'patient' && <FamilyCircle />}
      {user.role === 'family' && <LinkedPatients />}
      <ChangePassword />
      <PrivacyCard />
    </div>
  );
}
