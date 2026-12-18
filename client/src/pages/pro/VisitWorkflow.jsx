import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CarFront, CheckCircle2, ClipboardList, HeartPulse, LocateFixed, MapPin, NotebookPen, Phone, Plus, Radio, Trash2, UserX, Video } from 'lucide-react';
import { useSocket, useSocketEvent } from '../../context/SocketContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../lib/api.js';
import { fmtDateTime, fmtTime, inr, timeAgo } from '../../lib/format.js';
import { getPosition, useApi, useDocumentTitle } from '../../lib/hooks.js';
import { Tracker } from '../care/BookingDetail.jsx';
import { ReadingForm } from '../care/Health.jsx';
import MapView, { PIN } from '../../components/MapView.jsx';
import { Async, Badge, Dialog, Field, FormError, StatusBadge } from '../../components/ui.jsx';
import { PAY_METHODS } from '../../components/MarkPaid.jsx';

/** Streams the professional's GPS position to the booking room while travelling/visiting. */
function useLocationSharing(active, bookingId) {
  const { socket } = useSocket();
  const [last, setLast] = useState(null);
  const [error, setError] = useState(null);
  const lastSent = useRef(0);
  useEffect(() => {
    if (!active || !socket || !navigator.geolocation) return undefined;
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const now = Date.now();
        if (now - lastSent.current < 8000) return;
        lastSent.current = now;
        const loc = { lat: p.coords.latitude, lng: p.coords.longitude };
        socket.emit('location:update', { ...loc, bookingId });
        setLast({ ...loc, at: new Date().toISOString() });
        setError(null);
      },
      (err) => setError(err.code === 1 ? 'Location permission denied — the family cannot see you approaching.' : 'Waiting for GPS signal…'),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [active, socket, bookingId]);
  return { last, error };
}

const EMPTY_RX = { name: '', dosage: '', times: '08:00', durationDays: '', instructions: '' };

function CompleteForm({ booking, onDone }) {
  const [form, setForm] = useState({ diagnosis: '', treatment: '', advice: '', followUpInDays: '', paymentCollected: false, paymentMethod: 'cash', addToMedications: true });
  const [rx, setRx] = useState([]);
  const [state, setState] = useState({ pending: false, error: null });
  const fe = state.error?.fieldErrors ?? {};
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const due = !booking.covered_by_plan && booking.price > 0 && booking.payment_status !== 'paid';

  const submit = async (e) => {
    e.preventDefault();
    setState({ pending: true, error: null });
    try {
      const prescription = rx
        .filter((r) => r.name.trim())
        .map((r) => ({
          name: r.name.trim(),
          dosage: r.dosage.trim() || 'As directed',
          times: r.times.split(',').map((t) => t.trim()).filter(Boolean),
          durationDays: r.durationDays ? Number(r.durationDays) : undefined,
          instructions: r.instructions.trim() || undefined,
        }));
      const res = await api(`/bookings/${booking.id}/complete`, {
        method: 'POST',
        body: {
          diagnosis: form.diagnosis,
          treatment: form.treatment,
          advice: form.advice || undefined,
          prescription,
          addToMedications: form.addToMedications,
          followUpInDays: form.followUpInDays ? Number(form.followUpInDays) : undefined,
          paymentCollected: form.paymentCollected,
          paymentMethod: form.paymentMethod,
        },
      });
      onDone(res);
    } catch (error) {
      setState({ pending: false, error });
    }
  };

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <Field label="Assessment / diagnosis" error={fe.diagnosis}>
        {(p) => <textarea {...p} className="textarea" style={{ minHeight: 80 }} value={form.diagnosis} onChange={set('diagnosis')} />}
      </Field>
      <Field label="Treatment given" error={fe.treatment}>
        {(p) => <textarea {...p} className="textarea" style={{ minHeight: 80 }} value={form.treatment} onChange={set('treatment')} />}
      </Field>
      <div className="field">
        <span className="field-label">Prescription</span>
        {rx.map((r, i) => (
          <div key={i} className="rx-row">
            <input className="input" aria-label="Medicine" placeholder="Medicine" value={r.name} onChange={(e) => setRx((l) => l.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
            <input className="input" aria-label="Dose" placeholder="Dose" value={r.dosage} onChange={(e) => setRx((l) => l.map((x, j) => (j === i ? { ...x, dosage: e.target.value } : x)))} />
            <input className="input" aria-label="Times (HH:MM, comma separated)" placeholder="08:00, 20:00" value={r.times} onChange={(e) => setRx((l) => l.map((x, j) => (j === i ? { ...x, times: e.target.value } : x)))} />
            <input className="input" aria-label="Days" placeholder="Days" type="number" min="1" value={r.durationDays} onChange={(e) => setRx((l) => l.map((x, j) => (j === i ? { ...x, durationDays: e.target.value } : x)))} />
            <button type="button" className="btn ghost icon" aria-label="Remove medicine" onClick={() => setRx((l) => l.filter((_, j) => j !== i))}>
              <Trash2 size={17} />
            </button>
          </div>
        ))}
        <button type="button" className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setRx((l) => [...l, { ...EMPTY_RX }])}>
          <Plus size={16} /> Add medicine
        </button>
        {fe['prescription.0.times.0'] && <div className="error">Use 24-hour times like 08:00, 20:30</div>}
        {rx.length > 0 && (
          <label className="check small">
            <input type="checkbox" checked={form.addToMedications} onChange={(e) => setForm((f) => ({ ...f, addToMedications: e.target.checked }))} />
            <span>Add to the patient’s medicine schedule with reminders</span>
          </label>
        )}
      </div>
      <Field label="Advice for patient & family" optional>
        {(p) => <textarea {...p} className="textarea" style={{ minHeight: 70 }} value={form.advice} onChange={set('advice')} />}
      </Field>
      <div className="grid cols-2">
        <Field label="Follow-up in" optional hint="We book it with you automatically">
          {(p) => (
            <select {...p} className="select" value={form.followUpInDays} onChange={set('followUpInDays')}>
              <option value="">No follow-up</option>
              {[3, 7, 14, 21, 30].map((d) => (
                <option key={d} value={d}>
                  {d} days
                </option>
              ))}
            </select>
          )}
        </Field>
        {due && (
          <label className="check" style={{ alignSelf: 'end', paddingBottom: 12 }}>
            <input type="checkbox" checked={form.paymentCollected} onChange={(e) => setForm((f) => ({ ...f, paymentCollected: e.target.checked }))} />
            <span>Payment of {inr(booking.price)} collected</span>
            {form.paymentCollected && (
              <select
                className="select"
                aria-label="How was it paid"
                value={form.paymentMethod}
                onChange={(e) => setForm((f) => ({ ...f, paymentMethod: e.target.value }))}
                style={{ width: 'auto', minHeight: 36, marginLeft: 8 }}
              >
                {PAY_METHODS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            )}
          </label>
        )}
      </div>
      <FormError error={state.error && !Object.keys(fe).length ? state.error : state.error ? { message: 'Please check the highlighted fields.' } : null} />
      <button className="btn primary lg" disabled={state.pending}>
        {state.pending && <span className="spinner" />} Complete visit & share report
      </button>
    </form>
  );
}

function CareNoteForm({ booking, onSaved }) {
  const [form, setForm] = useState({ category: 'general', mood: '', note: '' });
  const [state, setState] = useState({ pending: false, error: null });
  const submit = async (e) => {
    e.preventDefault();
    setState({ pending: true, error: null });
    try {
      await api('/care-notes', { method: 'POST', body: { patientId: booking.patient_id, bookingId: booking.id, category: form.category, mood: form.mood || undefined, note: form.note } });
      setForm({ category: 'general', mood: '', note: '' });
      setState({ pending: false, error: null });
      onSaved();
    } catch (error) {
      setState({ pending: false, error });
    }
  };
  return (
    <form className="stack" onSubmit={submit}>
      <div className="grid cols-2">
        <Field label="About">
          {(p) => (
            <select {...p} className="select" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}>
              {['general', 'meal', 'mobility', 'hygiene', 'medication', 'mood', 'sleep', 'incident'].map((c) => (
                <option key={c} value={c}>
                  {c[0].toUpperCase() + c.slice(1)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Mood" optional>
          {(p) => (
            <select {...p} className="select" value={form.mood} onChange={(e) => setForm((f) => ({ ...f, mood: e.target.value }))}>
              <option value="">Not noted</option>
              {['good', 'okay', 'low', 'anxious', 'withdrawn'].map((m) => (
                <option key={m} value={m}>
                  {m[0].toUpperCase() + m.slice(1)}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <Field label="Note">{(p) => <textarea {...p} className="textarea" style={{ minHeight: 80 }} value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} />}</Field>
      <FormError error={state.error} />
      <div>
        <button className="btn" disabled={state.pending || form.note.trim().length < 3}>
          Save note
        </button>
      </div>
    </form>
  );
}

export default function VisitWorkflow() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const state = useApi(`/bookings/${id}`);
  const b = state.data?.booking;
  const chart = useApi(b ? `/pro/patients/${b.patient_id}` : null);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [panel, setPanel] = useState(null);
  useDocumentTitle(b ? `${b.patient_name} · ${b.service_name}` : 'Visit');
  useSocketEvent('booking:update', (p) => p.id === id && state.reload());

  const sharing = useLocationSharing(Boolean(b && b.mode === 'home' && ['en_route', 'in_progress'].includes(b.status)), id);

  const run = async (key, fn) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      state.reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  };

  const startTravel = () => run('travel', async () => {
    await api(`/bookings/${id}/start-travel`, { method: 'POST' });
    toast('Travel started — the family can follow you on the map');
  });
  const checkIn = () =>
    run('checkin', async () => {
      if (b.mode === 'video') {
        await api(`/bookings/${id}/check-in`, { method: 'POST', body: {} });
        navigate(`/visit/${id}/call`);
        return;
      }
      const pos = await getPosition();
      const res = await api(`/bookings/${id}/check-in`, { method: 'POST', body: { lat: pos.lat, lng: pos.lng } });
      toast('Checked in', { body: res.distanceMetres !== null ? `${res.distanceMetres} m from the visit address` : undefined });
    });
  const decline = () => {
    if (!window.confirm('Hand this visit back? It will be offered to the next nearest professional.')) return;
    run('decline', async () => {
      await api(`/bookings/${id}/decline`, { method: 'POST' });
      toast('Visit handed back');
      navigate('/pro');
    });
  };

  return (
    <Async state={state}>
      {() => {
        const c = chart.data;
        const directions = b.lat ? `https://www.google.com/maps/dir/?api=1&destination=${b.lat},${b.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.address)}`;
        return (
          <div className="stack" style={{ '--gap': '20px' }}>
            <Link to="/pro" className="btn ghost sm" style={{ alignSelf: 'flex-start', paddingLeft: 4 }}>
              <ArrowLeft size={18} /> Today
            </Link>
            <div className="row wrap between top">
              <div>
                <div className="small muted strong">
                  {b.reference} · {fmtDateTime(b.scheduled_at)}
                </div>
                <h1>{b.patient_name}</h1>
                <div className="row wrap" style={{ '--gap': '8px', marginTop: 6 }}>
                  <span className="strong">{b.service_name}</span>
                  <StatusBadge kind="booking" value={b.status} />
                  {b.mode === 'video' && (
                    <Badge tone="info">
                      <Video size={13} /> Video
                    </Badge>
                  )}
                  {b.urgency !== 'routine' && <StatusBadge kind="urgency" value={b.urgency} />}
                  <Badge>{b.covered_by_plan ? 'Plan visit' : inr(b.price)}</Badge>
                </div>
              </div>
              {b.patient_phone && (
                <a className="btn" href={`tel:${b.patient_phone}`}>
                  <Phone size={18} /> Call patient
                </a>
              )}
            </div>

            {b.status !== 'cancelled' ? (
              <div className="card">
                <Tracker status={b.status} mode={b.mode} />
              </div>
            ) : (
              <div className="callout">This visit was cancelled{b.cancel_reason ? `: “${b.cancel_reason}”` : '.'}</div>
            )}

            {b.symptoms && (
              <div className="callout brand">
                <ClipboardList size={20} />
                <div>
                  <strong>Reason for visit:</strong> {b.symptoms}
                </div>
              </div>
            )}

            <div className="grid cols-2" style={{ alignItems: 'start' }}>
              <div className="stack">
                {b.status === 'assigned' && (
                  <section className="card stack">
                    <h2 style={{ fontFamily: 'var(--font-body)', fontSize: '1.05rem' }}>{b.mode === 'video' ? 'Start the consultation' : 'Next step'}</h2>
                    {b.mode === 'home' ? (
                      <div className="row wrap" style={{ '--gap': '8px' }}>
                        <button type="button" className="btn primary lg" onClick={startTravel} disabled={Boolean(busy)}>
                          {busy === 'travel' ? <span className="spinner" /> : <CarFront size={20} />} Start travel
                        </button>
                        <button type="button" className="btn lg" onClick={checkIn} disabled={Boolean(busy)}>
                          {busy === 'checkin' ? <span className="spinner" /> : <LocateFixed size={20} />} I’ve arrived
                        </button>
                      </div>
                    ) : (
                      <button type="button" className="btn primary lg" onClick={checkIn} disabled={Boolean(busy)}>
                        {busy === 'checkin' ? <span className="spinner" /> : <Video size={20} />} Start video consultation
                      </button>
                    )}
                    <button type="button" className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={decline} disabled={Boolean(busy)}>
                      <UserX size={16} /> I can’t take this visit
                    </button>
                  </section>
                )}

                {b.status === 'en_route' && (
                  <section className="card stack">
                    <div className="row" style={{ '--gap': '10px' }}>
                      <Radio size={20} color="var(--accent)" className="pulse" />
                      <div className="grow">
                        <div className="strong">Sharing your live location</div>
                        <div className="small muted">{sharing.error ?? (sharing.last ? `Last update ${timeAgo(sharing.last.at)}` : 'Getting GPS fix…')}</div>
                      </div>
                    </div>
                    <button type="button" className="btn primary lg" onClick={checkIn} disabled={Boolean(busy)}>
                      {busy === 'checkin' ? <span className="spinner" /> : <LocateFixed size={20} />} Check in — I’ve arrived
                    </button>
                  </section>
                )}

                {b.status === 'in_progress' && (
                  <section className="card stack">
                    <div className="row wrap between">
                      <h2 style={{ fontFamily: 'var(--font-body)', fontSize: '1.05rem' }}>During the visit</h2>
                      {b.attendance && <span className="small muted">Checked in {fmtTime(b.attendance.check_in_at)}</span>}
                    </div>
                    <div className="row wrap" style={{ '--gap': '8px' }}>
                      {b.mode === 'video' && (
                        <Link to={`/visit/${id}/call`} className="btn primary">
                          <Video size={18} /> Open video call
                        </Link>
                      )}
                      <button type="button" className="btn" onClick={() => setPanel('vitals')}>
                        <HeartPulse size={18} /> Record vitals
                      </button>
                      <button type="button" className="btn" onClick={() => setPanel('note')}>
                        <NotebookPen size={18} /> Add care note
                      </button>
                    </div>
                    <hr className="divider" style={{ margin: 0 }} />
                    <h3>Complete the visit</h3>
                    <CompleteForm
                      booking={b}
                      onDone={(res) => {
                        toast('Visit completed', { body: res.followUp ? 'Report shared and follow-up booked.' : 'Report shared with patient and family.' });
                        state.reload();
                        chart.reload();
                      }}
                    />
                  </section>
                )}

                {b.status === 'completed' && b.report && (
                  <section className="card stack" style={{ '--gap': '10px' }}>
                    <div className="row" style={{ '--gap': '8px' }}>
                      <CheckCircle2 size={20} color="var(--ok)" />
                      <h2 style={{ fontFamily: 'var(--font-body)', fontSize: '1.05rem' }}>Visit completed</h2>
                    </div>
                    <p>
                      <strong>Assessment:</strong> {b.report.diagnosis}
                    </p>
                    <p className="small muted">{b.report.treatment}</p>
                    {b.followUp && <p className="small">Follow-up booked for {fmtDateTime(b.followUp.scheduled_at)}.</p>}
                    {b.payment_status !== 'paid' && !b.covered_by_plan && (
                      <button type="button" className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => run('pay', () => api(`/bookings/${id}/payment`, { method: 'POST' }))}>
                        Mark {inr(b.price)} as collected
                      </button>
                    )}
                  </section>
                )}
                <FormError error={error} />

                {b.mode === 'home' && (
                  <section className="card">
                    <div className="card-head">
                      <h2>
                        <MapPin size={18} style={{ verticalAlign: '-3px' }} /> Address
                      </h2>
                      <a className="btn sm" href={directions} target="_blank" rel="noreferrer">
                        Directions
                      </a>
                    </div>
                    <p style={{ marginBottom: 12 }}>{b.address}</p>
                    <MapView
                      ariaLabel="Visit location"
                      markers={[
                        b.lat && { id: 'home', lat: b.lat, lng: b.lng, icon: PIN.home(), popup: b.patient_name },
                        sharing.last && { id: 'me', lat: sharing.last.lat, lng: sharing.last.lng, icon: PIN.pro('•'), popup: 'You' },
                      ].filter(Boolean)}
                    />
                  </section>
                )}
              </div>

              <div className="stack">
                <section className="card">
                  <div className="card-head">
                    <h2>Patient chart</h2>
                    <Link to={`/pro/patients/${b.patient_id}`} className="small strong">
                      Full chart
                    </Link>
                  </div>
                  {!c ? (
                    <p className="muted small">Loading…</p>
                  ) : (
                    <div className="stack" style={{ '--gap': '14px' }}>
                      <dl className="kv">
                        <dt>Age</dt>
                        <dd>{c.patient.age ?? '—'}</dd>
                        <dt>Conditions</dt>
                        <dd>{c.patient.conditions?.join(', ') || '—'}</dd>
                        <dt>Allergies</dt>
                        <dd style={{ color: c.patient.allergies ? 'var(--danger)' : undefined }}>{c.patient.allergies || 'None recorded'}</dd>
                        <dt>Mobility</dt>
                        <dd>{c.patient.mobility?.replace('_', ' ') ?? '—'}</dd>
                        <dt>Emergency</dt>
                        <dd>{c.patient.emergency_contact ?? '—'}</dd>
                      </dl>
                      <div>
                        <h4 style={{ marginBottom: 6 }}>Current medicines</h4>
                        {c.medications.length ? (
                          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                            {c.medications.map((m) => (
                              <li key={m.id}>
                                {m.name} {m.dosage} · {m.times.join(', ')}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="small muted">None recorded.</p>
                        )}
                      </div>
                      <div>
                        <h4 style={{ marginBottom: 6 }}>Latest vitals</h4>
                        {c.vitals[0] ? (
                          <p className="small">
                            {c.vitals[0].systolic ? `BP ${c.vitals[0].systolic}/${c.vitals[0].diastolic} · ` : ''}
                            {c.vitals[0].heart_rate ? `HR ${c.vitals[0].heart_rate} · ` : ''}
                            {c.vitals[0].spo2 ? `SpO₂ ${c.vitals[0].spo2}% · ` : ''}
                            {c.vitals[0].glucose ? `Sugar ${c.vitals[0].glucose} · ` : ''}
                            <span className="muted">{timeAgo(c.vitals[0].recorded_at)}</span>
                          </p>
                        ) : (
                          <p className="small muted">No readings.</p>
                        )}
                      </div>
                      {c.reports[0] && (
                        <div>
                          <h4 style={{ marginBottom: 6 }}>Last visit</h4>
                          <p className="small">
                            {c.reports[0].diagnosis} <span className="muted">— {c.reports[0].professional_name}</span>
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </section>
                {c?.notes.length > 0 && (
                  <section className="card">
                    <div className="card-head">
                      <h2>Care notes</h2>
                    </div>
                    <ul className="list small">
                      {c.notes.slice(0, 5).map((n) => (
                        <li key={n.id}>
                          <div className="row between">
                            <strong>{n.category}</strong>
                            <span className="tiny muted">{timeAgo(n.created_at)}</span>
                          </div>
                          {n.note} <span className="muted">— {n.author_name}</span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>
            </div>

            <Dialog open={panel === 'vitals'} onClose={() => setPanel(null)} title="Record vitals" wide>
              {panel === 'vitals' && (
                <ReadingForm
                  patientId={b.patient_id}
                  onCancel={() => setPanel(null)}
                  onSaved={(res) => {
                    setPanel(null);
                    chart.reload();
                    toast(res.alerts.length ? res.alerts[0].title : 'Vitals recorded', { tone: res.alerts.length ? 'danger' : 'default', body: res.alerts.length ? 'Family and care team alerted.' : undefined });
                  }}
                />
              )}
            </Dialog>
            <Dialog open={panel === 'note'} onClose={() => setPanel(null)} title="Care note">
              {panel === 'note' && (
                <CareNoteForm
                  booking={b}
                  onSaved={() => {
                    setPanel(null);
                    chart.reload();
                    toast('Care note saved');
                  }}
                />
              )}
            </Dialog>
          </div>
        );
      }}
    </Async>
  );
}
