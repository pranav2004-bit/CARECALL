import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Ambulance, ArrowLeft, CheckCircle2, Phone, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useSocketEvent } from '../../context/SocketContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../lib/api.js';
import { fmtDateTime, timeAgo } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import MapView, { PIN } from '../../components/MapView.jsx';
import { Async, Badge, Field, FormError, StatusBadge } from '../../components/ui.jsx';

export default function AlertDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const toast = useToast();
  const state = useApi(`/alerts/${id}`);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  useDocumentTitle(state.data?.alert.title ?? 'Alert');
  useSocketEvent('alert', (a) => a.id === id && state.reload());

  const act = async (path, body, message) => {
    setBusy(path);
    setError(null);
    try {
      await api(`/alerts/${id}/${path}`, { method: 'POST', body });
      toast(message);
      state.reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(null);
    }
  };

  const back = { admin: '/admin/alerts', professional: '/pro/alerts', family: '/family', patient: '/home' }[user.role];

  return (
    <Async state={state}>
      {({ alert: a, ambulances, planIncludesAmbulance }) => (
        <div className="stack" style={{ '--gap': '20px' }}>
          <Link to={back} className="btn ghost sm" style={{ alignSelf: 'flex-start', paddingLeft: 4 }}>
            <ArrowLeft size={18} /> Back
          </Link>
          <div className="row wrap between top">
            <div>
              <div className="row wrap" style={{ '--gap': '8px', marginBottom: 8 }}>
                <StatusBadge kind="severity" value={a.severity} />
                <StatusBadge kind="alert" value={a.status} />
              </div>
              <h1>{a.title}</h1>
              <p className="muted">
                {a.patient_name} · {fmtDateTime(a.created_at)} ({timeAgo(a.created_at)})
              </p>
            </div>
            {a.patient_phone && user.role !== 'patient' && (
              <a className="btn lg" href={`tel:${a.patient_phone}`}>
                <Phone size={19} /> Call {a.patient_name.split(' ')[0]}
              </a>
            )}
          </div>

          <div className={`callout ${a.severity === 'critical' ? 'danger' : 'warn'}`}>
            <ShieldAlert size={22} />
            <div>{a.message}</div>
          </div>

          <div className="grid cols-2" style={{ alignItems: 'start' }}>
            <div className="stack">
              <section className="card">
                <div className="card-head">
                  <h2>Response</h2>
                </div>
                <ol className="timeline">
                  <li>
                    <span className="marker">
                      <ShieldAlert size={14} />
                    </span>
                    <div className="strong">Alert raised</div>
                    <div className="small muted">{fmtDateTime(a.created_at)}</div>
                  </li>
                  {a.acknowledged_at && (
                    <li>
                      <span className="marker">
                        <CheckCircle2 size={14} />
                      </span>
                      <div className="strong">Acknowledged by {a.acknowledged_by_name}</div>
                      <div className="small muted">{fmtDateTime(a.acknowledged_at)}</div>
                    </li>
                  )}
                  {a.ambulance_id && (
                    <li>
                      <span className="marker">
                        <Ambulance size={14} />
                      </span>
                      <div className="strong">Ambulance dispatched — {a.ambulance_name}</div>
                      <div className="small muted">
                        {a.ambulance_vehicle} · {a.ambulance_phone && <a href={`tel:${a.ambulance_phone}`}>{a.ambulance_phone}</a>}
                      </div>
                    </li>
                  )}
                  {a.resolved_at && (
                    <li>
                      <span className="marker">
                        <CheckCircle2 size={14} />
                      </span>
                      <div className="strong">Resolved by {a.resolved_by_name}</div>
                      <div className="small muted">{fmtDateTime(a.resolved_at)}</div>
                      {a.resolution_note && <p className="small">“{a.resolution_note}”</p>}
                    </li>
                  )}
                </ol>
              </section>

              {a.status !== 'resolved' && (
                <section className="card stack">
                  <h2 style={{ fontFamily: 'var(--font-body)', fontSize: '1.05rem' }}>Actions</h2>
                  {a.status === 'open' && user.role !== 'patient' && (
                    <button type="button" className="btn primary" disabled={Boolean(busy)} onClick={() => act('acknowledge', {}, 'Marked as responding')}>
                      {busy === 'acknowledge' && <span className="spinner" />} I’m responding
                    </button>
                  )}
                  <Field label="Resolution note" optional>
                    {(p) => <input {...p} className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="What happened and what was done?" />}
                  </Field>
                  <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => act('resolve', { note: note || undefined }, 'Alert resolved')}>
                    {busy === 'resolve' && <span className="spinner" />} Mark resolved
                  </button>
                  <FormError error={error} />
                </section>
              )}
            </div>

            <div className="stack">
              {Number.isFinite(a.lat) && (
                <section className="card">
                  <div className="card-head">
                    <h2>Location</h2>
                    <span className="sub">{a.patient_address}</span>
                  </div>
                  <MapView
                    ariaLabel="Alert location and nearby ambulances"
                    markers={[
                      { id: 'p', lat: a.lat, lng: a.lng, icon: PIN.alert(), popup: a.patient_name },
                      ...ambulances.slice(0, 3).map((x) => ({ id: x.id, lat: x.lat, lng: x.lng, icon: PIN.pro('+'), popup: x.name })),
                    ]}
                  />
                </section>
              )}

              {user.role === 'admin' && a.status !== 'resolved' && (
                <section className="card">
                  <div className="card-head">
                    <h2>
                      <Ambulance size={18} style={{ verticalAlign: '-3px' }} /> Dispatch ambulance
                    </h2>
                    {planIncludesAmbulance && <Badge tone="ok">Included in plan</Badge>}
                  </div>
                  {ambulances.length ? (
                    <ul className="list">
                      {ambulances.map((x) => (
                        <li key={x.id} className="row" style={{ '--gap': '10px' }}>
                          <div className="grow">
                            <div className="strong">{x.name}</div>
                            <div className="small muted">
                              {x.vehicle_number} · {x.distanceKm !== null ? `${x.distanceKm} km away` : 'location unknown'}
                              {!x.available && ' · marked unavailable'}
                            </div>
                          </div>
                          <button
                            type="button"
                            className={`btn sm ${a.ambulance_id === x.id ? '' : 'danger'}`}
                            disabled={Boolean(busy) || a.ambulance_id === x.id}
                            onClick={() => act('dispatch', { ambulanceId: x.id }, `${x.name} dispatched`)}
                          >
                            {a.ambulance_id === x.id ? 'Dispatched' : 'Dispatch'}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="muted">No verified ambulance providers registered.</p>
                  )}
                </section>
              )}
            </div>
          </div>
        </div>
      )}
    </Async>
  );
}
