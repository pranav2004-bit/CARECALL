import { useRef, useState } from 'react';
import { FileUp, Trash2 } from 'lucide-react';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import { fmtDate } from '../lib/format.js';
import { useApi } from '../lib/hooks.js';
import { Badge, Field, FormError } from './ui.jsx';

const KINDS = [
  ['registration', 'Registration certificate (medical / nursing council)'],
  ['id_proof', 'Government ID (Aadhaar, PAN, driving licence)'],
  ['qualification', 'Degree or qualification certificate'],
  ['other', 'Other'],
];
const LABEL = Object.fromEntries(KINDS);
const TONE = { pending: 'warn', approved: 'ok', rejected: 'danger' };
const STATUS = { pending: 'Being checked', approved: 'Approved', rejected: 'Needs a new copy' };

/** Professionals upload the documents the desk checks before verifying them. */
export default function ProDocuments() {
  const toast = useToast();
  const state = useApi('/pro/documents');
  const fileRef = useRef(null);
  const [form, setForm] = useState({ kind: 'registration', number: '' });
  const [up, setUp] = useState({ pending: false, error: null });

  const upload = async (e) => {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) return setUp({ pending: false, error: new Error('Choose a file to upload') });
    setUp({ pending: true, error: null });
    const fd = new FormData();
    fd.append('kind', form.kind);
    if (form.number) fd.append('number', form.number);
    fd.append('file', file);
    try {
      await api('/pro/documents', { method: 'POST', form: fd });
      toast('Uploaded. The CareCall team will check it.');
      fileRef.current.value = '';
      setForm((f) => ({ ...f, number: '' }));
      setUp({ pending: false, error: null });
      state.reload();
    } catch (err) {
      setUp({ pending: false, error: err });
    }
  };

  const remove = async (d) => {
    await api(`/pro/documents/${d.id}`, { method: 'DELETE' });
    state.reload();
  };

  const docs = state.data?.documents ?? [];
  return (
    <section className="card stack">
      <h2 style={{ fontFamily: 'var(--font-body)', fontSize: '1.05rem' }}>Verification documents</h2>
      <p className="small muted">Upload your registration certificate and a government ID. The team checks them before you receive visit requests. Files are only seen by the CareCall desk.</p>
      {docs.length > 0 && (
        <ul className="list">
          {docs.map((d) => (
            <li key={d.id} className="row wrap between" style={{ '--gap': '8px' }}>
              <div>
                <div className="strong small">{LABEL[d.kind]}</div>
                <div className="tiny muted">
                  {d.file_name} · {fmtDate(d.created_at)}
                  {d.number && ` · ${d.number}`}
                </div>
                {d.review_note && d.status === 'rejected' && <div className="tiny">{d.review_note}</div>}
              </div>
              <div className="row" style={{ '--gap': '6px' }}>
                <Badge tone={TONE[d.status]}>{STATUS[d.status]}</Badge>
                <a className="btn sm ghost" href={`/api/pro/documents/${d.id}/file`} target="_blank" rel="noreferrer">
                  View
                </a>
                {d.status !== 'approved' && (
                  <button type="button" className="btn sm ghost" aria-label={`Remove ${LABEL[d.kind]}`} onClick={() => remove(d)}>
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <form className="grid cols-2" onSubmit={upload} noValidate style={{ '--gap': '12px', alignItems: 'end' }}>
        <Field label="Document">
          {(p) => (
            <select {...p} className="select" value={form.kind} onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value }))}>
              {KINDS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Registration / ID number" optional>
          {(p) => <input {...p} className="input" value={form.number} maxLength={60} onChange={(e) => setForm((f) => ({ ...f, number: e.target.value }))} />}
        </Field>
        <Field label="File (PDF or photo, up to 10 MB)">{(p) => <input {...p} ref={fileRef} className="input" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" />}</Field>
        <div>
          <button className="btn primary" disabled={up.pending}>
            {up.pending ? <span className="spinner" /> : <FileUp size={18} />} Upload
          </button>
        </div>
      </form>
      <FormError error={up.error} />
    </section>
  );
}
