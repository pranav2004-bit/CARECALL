import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardList, Download, FileText, NotebookPen, Sparkles, Trash2, Upload } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { usePatient } from '../../context/PatientContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../lib/api.js';
import { fmtDate, fmtDateTime, URGENCY } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { Async, Badge, Dialog, Empty, Field, FormError, PageHead } from '../../components/ui.jsx';

const KINDS = [
  ['lab_report', 'Lab report'],
  ['prescription', 'Prescription'],
  ['scan', 'Scan / X-ray'],
  ['discharge_summary', 'Discharge summary'],
  ['insurance', 'Insurance'],
  ['other', 'Other'],
];
const KIND_LABEL = Object.fromEntries(KINDS);

export function UploadForm({ onDone, onCancel, defaultKind = 'lab_report' }) {
  const { patientId, isSelf } = usePatient();
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState(defaultKind);
  const [state, setState] = useState({ pending: false, error: null });
  const fileRef = useRef(null);

  const submit = async (e) => {
    e.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setState({ pending: false, error: new Error('Choose a file to upload') });
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setState({ pending: false, error: new Error('File is larger than 10 MB') });
      return;
    }
    const form = new FormData();
    form.append('title', title);
    form.append('kind', kind);
    if (!isSelf) form.append('patientId', patientId);
    form.append('file', file);
    setState({ pending: true, error: null });
    try {
      const { document } = await api('/documents', { method: 'POST', form });
      onDone(document);
    } catch (error) {
      setState({ pending: false, error });
    }
  };

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <div className="grid cols-2">
        <Field label="Title">{(p) => <input {...p} className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. HbA1c report, March" />}</Field>
        <Field label="Type">
          {(p) => (
            <select {...p} className="select" value={kind} onChange={(e) => setKind(e.target.value)}>
              {KINDS.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <Field label="File" hint="PDF, JPG, PNG or WEBP — up to 10 MB">
        {(p) => <input {...p} ref={fileRef} className="input" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" />}
      </Field>
      <FormError error={state.error} />
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn primary" disabled={state.pending}>
          {state.pending ? <span className="spinner" /> : <Upload size={18} />} Upload
        </button>
      </div>
    </form>
  );
}

export default function Records() {
  useDocumentTitle('Health records');
  const { user } = useAuth();
  const { q, isSelf, patient } = usePatient();
  const toast = useToast();
  const state = useApi(q('/records'));
  const [uploading, setUploading] = useState(false);
  const [filter, setFilter] = useState('all');

  const timeline = useMemo(() => {
    if (!state.data) return [];
    const { reports, documents, triage, notes } = state.data;
    return [
      ...reports.map((r) => ({ type: 'report', at: r.created_at, item: r })),
      ...documents.map((d) => ({ type: 'document', at: d.created_at, item: d })),
      ...triage.map((t) => ({ type: 'triage', at: t.created_at, item: t })),
      ...notes.map((n) => ({ type: 'note', at: n.created_at, item: n })),
    ]
      .filter((e) => filter === 'all' || e.type === filter)
      .sort((a, b) => new Date(b.at) - new Date(a.at));
  }, [state.data, filter]);

  const remove = async (d) => {
    if (!window.confirm(`Delete “${d.title}”? This cannot be undone.`)) return;
    try {
      await api(`/documents/${d.id}`, { method: 'DELETE' });
      toast('Document deleted');
      state.reload();
    } catch (err) {
      toast('Could not delete', { body: err.message, tone: 'danger' });
    }
  };

  return (
    <div className="stack" style={{ '--gap': '24px' }}>
      <PageHead
        eyebrow="Digital health records"
        title={isSelf ? 'Your health record' : `${patient?.name?.split(' ')[0]}’s health record`}
        lede="Every visit report, prescription, uploaded document and assistant check in one place."
        actions={
          <button type="button" className="btn primary" onClick={() => setUploading(true)}>
            <Upload size={18} /> Upload document
          </button>
        }
      />
      <Async state={state}>
        {({ profile }) => (
          <div className="records-layout">
            <aside className="card stack" style={{ '--gap': '14px', alignSelf: 'start' }}>
              <h2 style={{ fontFamily: 'var(--font-body)', fontSize: '1.05rem' }}>Medical summary</h2>
              <dl className="kv">
                <dt>Name</dt>
                <dd>{profile.name}</dd>
                <dt>Born</dt>
                <dd>{profile.date_of_birth ? fmtDate(profile.date_of_birth, { year: 'numeric' }) : '—'}</dd>
                <dt>Blood group</dt>
                <dd>{profile.blood_group ?? '—'}</dd>
                <dt>Allergies</dt>
                <dd>{profile.allergies || 'None recorded'}</dd>
                <dt>Mobility</dt>
                <dd>{profile.mobility?.replace('_', ' ') ?? '—'}</dd>
                <dt>Emergency</dt>
                <dd>{profile.emergency_contact ?? '—'}</dd>
              </dl>
              <div>
                <div className="small muted strong" style={{ marginBottom: 6 }}>
                  Conditions
                </div>
                <div className="row wrap" style={{ '--gap': '6px' }}>
                  {profile.conditions?.length ? profile.conditions.map((c) => <Badge key={c} tone="brand">{c}</Badge>) : <span className="muted small">None recorded</span>}
                </div>
              </div>
              {isSelf && (
                <Link to="/profile" className="btn sm" style={{ alignSelf: 'flex-start' }}>
                  Edit medical details
                </Link>
              )}
            </aside>

            <section className="card">
              <div className="tabs" role="tablist" style={{ marginBottom: 20 }}>
                {[
                  ['all', 'Everything'],
                  ['report', 'Visit reports'],
                  ['document', 'Documents'],
                  ['note', 'Care notes'],
                  ['triage', 'Assistant checks'],
                ].map(([k, l]) => (
                  <button key={k} type="button" role="tab" className="tab" aria-selected={filter === k} onClick={() => setFilter(k)}>
                    {l}
                  </button>
                ))}
              </div>
              {timeline.length === 0 ? (
                <Empty icon={FileText} title="Nothing here yet">
                  Visit reports appear automatically after each visit. Upload older reports to keep everything together.
                </Empty>
              ) : (
                <ol className="timeline">
                  {timeline.map(({ type, at, item }) => (
                    <li key={`${type}-${item.id}`}>
                      <span className="marker">
                        {type === 'report' && <ClipboardList size={14} />}
                        {type === 'document' && <FileText size={14} />}
                        {type === 'triage' && <Sparkles size={14} />}
                        {type === 'note' && <NotebookPen size={14} />}
                      </span>
                      <div className="tiny muted strong">{fmtDateTime(at)}</div>
                      {type === 'report' && (
                        <div>
                          <Link to={`/bookings/${item.booking_id}`} className="strong">
                            {item.service_name}
                          </Link>{' '}
                          <span className="small muted">· {item.professional_name}</span>
                          <p className="small" style={{ marginTop: 2 }}>
                            <strong>Assessment:</strong> {item.diagnosis}
                          </p>
                          <p className="small muted">{item.treatment}</p>
                        </div>
                      )}
                      {type === 'document' && (
                        <div className="row wrap" style={{ '--gap': '8px' }}>
                          <span className="strong">{item.title}</span>
                          <Badge>{KIND_LABEL[item.kind]}</Badge>
                          <span className="small muted">by {item.uploaded_by_name}</span>
                          <div className="row" style={{ '--gap': '4px', marginLeft: 'auto' }}>
                            <a className="btn ghost sm" href={`/api/documents/${item.id}/file`} target="_blank" rel="noreferrer">
                              View
                            </a>
                            <a className="btn ghost icon sm" href={`/api/documents/${item.id}/file?download=1`} aria-label={`Download ${item.title}`}>
                              <Download size={16} />
                            </a>
                            {(item.uploaded_by === user.id || isSelf) && (
                              <button type="button" className="btn ghost icon sm" onClick={() => remove(item)} aria-label={`Delete ${item.title}`}>
                                <Trash2 size={16} />
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                      {type === 'triage' && (
                        <div>
                          <span className="strong">Health assistant check</span> <Badge tone={URGENCY[item.urgency]?.tone}>{URGENCY[item.urgency]?.label}</Badge>
                          <p className="small muted">“{item.input}”</p>
                        </div>
                      )}
                      {type === 'note' && (
                        <div>
                          <span className="strong">Care note</span> <span className="small muted">· {item.author_name}</span>{' '}
                          {item.mood && <Badge tone={['low', 'withdrawn', 'anxious'].includes(item.mood) ? 'warn' : 'ok'}>Mood: {item.mood}</Badge>}
                          <p className="small">{item.note}</p>
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        )}
      </Async>

      <Dialog open={uploading} onClose={() => setUploading(false)} title="Upload a document">
        {uploading && (
          <UploadForm
            onCancel={() => setUploading(false)}
            onDone={() => {
              setUploading(false);
              toast('Document uploaded');
              state.reload();
            }}
          />
        )}
      </Dialog>
    </div>
  );
}
