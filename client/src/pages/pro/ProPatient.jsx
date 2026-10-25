import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, HeartPulse, NotebookPen, Phone } from 'lucide-react';
import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../lib/api.js';
import { fmtDateTime, timeAgo } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { ReadingForm } from '../care/Health.jsx';
import { Async, Badge, Dialog, Field, FormError } from '../../components/ui.jsx';

function NoteForm({ patientId, onSaved }) {
  const [note, setNote] = useState('');
  const [category, setCategory] = useState('general');
  const [mood, setMood] = useState('');
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    try {
      await api('/care-notes', { method: 'POST', body: { patientId, category, mood: mood || undefined, note } });
      onSaved();
    } catch (err) {
      setError(err);
    }
  };
  return (
    <form className="stack" onSubmit={submit}>
      <div className="grid cols-2">
        <Field label="About">
          {(p) => (
            <select {...p} className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
              {['general', 'meal', 'mobility', 'hygiene', 'medication', 'mood', 'sleep', 'incident'].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Mood" optional>
          {(p) => (
            <select {...p} className="select" value={mood} onChange={(e) => setMood(e.target.value)}>
              <option value="">Not noted</option>
              {['good', 'okay', 'low', 'anxious', 'withdrawn'].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <Field label="Note">{(p) => <textarea {...p} className="textarea" value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
      <FormError error={error} />
      <div>
        <button className="btn primary" disabled={note.trim().length < 3}>
          Save note
        </button>
      </div>
    </form>
  );
}

export default function ProPatient() {
  const { id } = useParams();
  const toast = useToast();
  const state = useApi(`/pro/patients/${id}`);
  const [panel, setPanel] = useState(null);
  useDocumentTitle(state.data?.patient.name ?? 'Patient');

  return (
    <Async state={state}>
      {({ patient: p, medications, vitals, notes, reports }) => (
        <div className="stack" style={{ '--gap': '20px' }}>
          <Link to="/pro/patients" className="btn ghost sm" style={{ alignSelf: 'flex-start', paddingLeft: 4 }}>
            <ArrowLeft size={18} /> My patients
          </Link>
          <div className="row wrap between top">
            <div>
              <h1>{p.name}</h1>
              <p className="muted">
                {p.age ? `${p.age} yrs` : ''} {p.gender ? `· ${p.gender}` : ''} {p.blood_group ? `· ${p.blood_group}` : ''} · {p.address}
              </p>
              <div className="row wrap" style={{ '--gap': '6px', marginTop: 8 }}>
                {(p.conditions ?? []).map((c) => (
                  <Badge key={c} tone="brand">
                    {c}
                  </Badge>
                ))}
                {p.allergies && <Badge tone="danger">Allergy: {p.allergies}</Badge>}
              </div>
            </div>
            <div className="row wrap" style={{ '--gap': '8px' }}>
              {p.phone && (
                <a href={`tel:${p.phone}`} className="btn">
                  <Phone size={18} /> Call
                </a>
              )}
              <button type="button" className="btn" onClick={() => setPanel('vitals')}>
                <HeartPulse size={18} /> Record vitals
              </button>
              <button type="button" className="btn primary" onClick={() => setPanel('note')}>
                <NotebookPen size={18} /> Care note
              </button>
            </div>
          </div>

          <div className="grid cols-2" style={{ alignItems: 'start' }}>
            <section className="card flush">
              <div className="card-head" style={{ padding: '20px 24px 0' }}>
                <h2>Recent vitals</h2>
              </div>
              {vitals.length ? (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>When</th>
                        <th>BP</th>
                        <th>HR</th>
                        <th>SpO₂</th>
                        <th>Sugar</th>
                      </tr>
                    </thead>
                    <tbody>
                      {vitals.map((v, i) => (
                        <tr key={i}>
                          <td className="small nowrap">{timeAgo(v.recorded_at)}</td>
                          <td className="num">{v.systolic ? `${v.systolic}/${v.diastolic}` : '—'}</td>
                          <td className="num">{v.heart_rate ?? '—'}</td>
                          <td className="num">{v.spo2 ?? '—'}</td>
                          <td className="num">{v.glucose ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="muted" style={{ padding: 24 }}>
                  No readings yet.
                </p>
              )}
            </section>
            <div className="stack">
              <section className="card">
                <div className="card-head">
                  <h2>Medicines</h2>
                </div>
                {medications.length ? (
                  <ul className="list small">
                    {medications.map((m) => (
                      <li key={m.id}>
                        <strong>{m.name}</strong> {m.dosage} · {m.times.join(', ')}
                        {m.instructions ? ` · ${m.instructions}` : ''}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted small">None recorded.</p>
                )}
              </section>
              <section className="card">
                <div className="card-head">
                  <h2>Visit history</h2>
                </div>
                {reports.length ? (
                  <ul className="list small">
                    {reports.map((r, i) => (
                      <li key={i}>
                        <div className="row between">
                          <strong>{r.professional_name}</strong>
                          <span className="tiny muted">{fmtDateTime(r.created_at)}</span>
                        </div>
                        {r.diagnosis}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted small">No visit reports yet.</p>
                )}
              </section>
            </div>
          </div>

          <section className="card">
            <div className="card-head">
              <h2>Care notes</h2>
            </div>
            {notes.length ? (
              <ul className="list">
                {notes.map((n) => (
                  <li key={n.id}>
                    <div className="row wrap" style={{ '--gap': '8px' }}>
                      <Badge>{n.category}</Badge>
                      {n.mood && <Badge tone={['low', 'withdrawn', 'anxious'].includes(n.mood) ? 'warn' : 'ok'}>Mood: {n.mood}</Badge>}
                      <span className="tiny muted">
                        {n.author_name} · {fmtDateTime(n.created_at)}
                      </span>
                    </div>
                    <p style={{ marginTop: 4 }}>{n.note}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">No notes yet.</p>
            )}
          </section>

          <Dialog open={panel === 'vitals'} onClose={() => setPanel(null)} title="Record vitals" wide>
            {panel === 'vitals' && (
              <ReadingForm
                patientId={p.id}
                onCancel={() => setPanel(null)}
                onSaved={() => {
                  setPanel(null);
                  state.reload();
                  toast('Vitals recorded');
                }}
              />
            )}
          </Dialog>
          <Dialog open={panel === 'note'} onClose={() => setPanel(null)} title="Care note">
            {panel === 'note' && (
              <NoteForm
                patientId={p.id}
                onSaved={() => {
                  setPanel(null);
                  state.reload();
                  toast('Note saved');
                }}
              />
            )}
          </Dialog>
        </div>
      )}
    </Async>
  );
}
