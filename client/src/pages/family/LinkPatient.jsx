import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { HeartHandshake } from 'lucide-react';
import { usePatient } from '../../context/PatientContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../lib/api.js';
import { useDocumentTitle } from '../../lib/hooks.js';
import { Field, FormError } from '../../components/ui.jsx';

export default function LinkPatient() {
  useDocumentTitle('Link a family member');
  const { reloadLinked, choose, linked } = usePatient();
  const navigate = useNavigate();
  const toast = useToast();
  const [code, setCode] = useState('');
  const [relation, setRelation] = useState('');
  const [state, setState] = useState({ pending: false, error: null });
  const fe = state.error?.fieldErrors ?? {};

  const submit = async (e) => {
    e.preventDefault();
    setState({ pending: true, error: null });
    try {
      const { patient } = await api('/family/link', { method: 'POST', body: { code, relation } });
      await reloadLinked();
      choose(patient.id);
      toast(`You’re now connected to ${patient.name}`);
      navigate('/family');
    } catch (error) {
      setState({ pending: false, error });
    }
  };

  return (
    <div className="card stack" style={{ maxWidth: 560, margin: '0 auto', '--gap': '20px' }}>
      <div className="icon-tile accent" style={{ width: 56, height: 56 }}>
        <HeartHandshake size={28} />
      </div>
      <div>
        <h1>{linked.length ? 'Link another family member' : 'Connect to your family member'}</h1>
        <p className="muted" style={{ marginTop: 8 }}>
          Ask them to open <strong>Profile &amp; family</strong> in their CareCall app and share the 8-character family code. If they don’t have an account yet, create one for them first
          — then sign in as them once to read the code.
        </p>
      </div>
      <form className="stack" onSubmit={submit} noValidate>
        <Field label="Family code" error={fe.code}>
          {(p) => <input {...p} className="input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={8} style={{ letterSpacing: '0.2em', fontSize: '1.2rem', textTransform: 'uppercase' }} autoComplete="off" />}
        </Field>
        <Field label="They are my…" error={fe.relation}>
          {(p) => <input {...p} className="input" value={relation} onChange={(e) => setRelation(e.target.value)} placeholder="Mother, Father, Grandmother…" />}
        </Field>
        <FormError error={state.error && !Object.keys(fe).length ? state.error : null} />
        <button className="btn primary lg" disabled={state.pending}>
          {state.pending && <span className="spinner" />} Connect
        </button>
      </form>
    </div>
  );
}
