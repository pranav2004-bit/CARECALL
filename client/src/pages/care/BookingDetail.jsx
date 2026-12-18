import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarCheck, CheckCircle2, ClipboardList, MapPin, Navigation, Phone, Pill, Video, XCircle } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useSocket, useSocketEvent } from '../../context/SocketContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../lib/api.js';
import { fmtDateTime, fmtTime, inr, PRO_KIND, timeAgo } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import MapView, { PIN } from '../../components/MapView.jsx';
import PayButton from '../../components/PayButton.jsx';
import VisitFeedback from '../../components/VisitFeedback.jsx';
import { Async, Avatar, Badge, Dialog, Field, FormError, StatusBadge } from '../../components/ui.jsx';

const STEPS = [
  ['requested', 'Requested'],
  ['assigned', 'Confirmed'],
  ['en_route', 'On the way'],
  ['in_progress', 'In progress'],
  ['completed', 'Completed'],
];

function haversineKm(a, b) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function Tracker({ status, mode }) {
  const steps = mode === 'video' ? STEPS.filter(([k]) => k !== 'en_route') : STEPS;
  const idx = steps.findIndex(([k]) => k === status);
  return (
    <div className="tracker" style={{ '--steps': steps.length }} aria-label={`Status: ${status.replace('_', ' ')}`}>
      {steps.map(([k, label], i) => (
        <div key={k} className={`step ${i < idx || status === 'completed' ? 'done' : i === idx ? 'current' : ''}`}>
          {label}
        </div>
      ))}
    </div>
  );
}

function LiveMap({ booking }) {
  const { socket } = useSocket();
  const [pro, setPro] = useState(
    booking.professional_lat ? { lat: booking.professional_lat, lng: booking.professional_lng, at: booking.professional_location_at } : null,
  );
  useEffect(() => {
    if (!socket) return undefined;
    socket.emit('booking:join', booking.id);
    const onLoc = (p) => p.bookingId === booking.id && setPro(p);
    socket.on('location', onLoc);
    return () => {
      socket.off('location', onLoc);
      socket.emit('booking:leave', booking.id);
    };
  }, [socket, booking.id]);

  const home = booking.lat ? { lat: booking.lat, lng: booking.lng } : null;
  const distance = pro && home ? haversineKm(pro, home) : null;
  // City traffic: assume ~22 km/h door to door.
  const eta = distance !== null ? Math.max(2, Math.round((distance / 22) * 60)) : null;
  return (
    <div className="stack" style={{ '--gap': '10px' }}>
      <MapView
        ariaLabel="Live location of your professional"
        markers={[
          home && { id: 'home', ...home, icon: PIN.home(), popup: 'Visit address' },
          pro && { id: 'pro', lat: pro.lat, lng: pro.lng, icon: PIN.pro(), popup: booking.professional_name },
        ].filter(Boolean)}
      />
      {booking.status === 'en_route' && (
        <div className="row wrap between small">
          <span className="row" style={{ '--gap': '6px' }}>
            <Navigation size={16} color="var(--accent)" />
            {distance !== null ? (
              <span>
                <strong>{distance.toFixed(1)} km away</strong> · about {eta} min
              </span>
            ) : (
              'Waiting for their location…'
            )}
          </span>
          {pro?.at && <span className="muted">Updated {timeAgo(pro.at)}</span>}
        </div>
      )}
    </div>
  );
}

export default function BookingDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const location = useLocation();
  const toast = useToast();
  const state = useApi(`/bookings/${id}`);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [cancelState, setCancelState] = useState({ pending: false, error: null });
  useDocumentTitle(state.data ? state.data.booking.service_name : 'Visit');
  useSocketEvent('booking:update', (p) => p.id === id && state.reload());

  if (user.role === 'professional') return <Navigate to={`/pro/visits/${id}`} replace />;

  const cancel = async () => {
    setCancelState({ pending: true, error: null });
    try {
      const { booking } = await api(`/bookings/${id}/cancel`, { method: 'POST', body: { reason: reason || undefined } });
      state.setData({ booking });
      setCancelOpen(false);
      toast('Visit cancelled');
      setCancelState({ pending: false, error: null });
    } catch (error) {
      setCancelState({ pending: false, error });
    }
  };

  return (
    <Async state={state}>
      {({ booking: b }) => (
        <div className="stack" style={{ '--gap': '20px' }}>
          <Link to={user.role === 'admin' ? '/admin/bookings' : '/bookings'} className="btn ghost sm" style={{ alignSelf: 'flex-start', paddingLeft: 4 }}>
            <ArrowLeft size={18} /> All visits
          </Link>
          {location.state?.justBooked && (
            <div className="callout ok">
              <CheckCircle2 size={22} />
              <div>
                <strong>Booked.</strong> {b.professional_name ? `${b.professional_name} has been assigned and notified.` : 'We are finding the nearest available professional and will notify you.'}
              </div>
            </div>
          )}
          <div className="row wrap between top">
            <div>
              <div className="small muted strong">Ref {b.reference}</div>
              <h1>{b.service_name}</h1>
              <div className="row wrap" style={{ marginTop: 8, '--gap': '8px' }}>
                <StatusBadge kind="booking" value={b.status} />
                {b.mode === 'video' && (
                  <Badge tone="info">
                    <Video size={13} /> Video consultation
                  </Badge>
                )}
                {b.urgency !== 'routine' && <StatusBadge kind="urgency" value={b.urgency} />}
                {b.is_follow_up && <Badge>Follow-up</Badge>}
              </div>
            </div>
            <div className="row wrap">
              {b.mode === 'video' && ['assigned', 'in_progress'].includes(b.status) && (
                <Link to={`/visit/${b.id}/call`} className="btn primary lg">
                  <Video size={20} /> Join video call
                </Link>
              )}
              {b.status !== 'cancelled' && !b.covered_by_plan && b.price > 0 && b.payment_status !== 'paid' && user.role !== 'admin' && (
                <PayButton kind="booking" id={b.id} label={`Pay ${inr(b.price)} online`} onPaid={state.reload} />
              )}
              {['requested', 'assigned', 'en_route'].includes(b.status) && user.role !== 'admin' && (
                <button type="button" className="btn" onClick={() => setCancelOpen(true)}>
                  <XCircle size={18} /> Cancel
                </button>
              )}
            </div>
          </div>

          {b.status !== 'cancelled' ? (
            <div className="card">
              <Tracker status={b.status} mode={b.mode} />
            </div>
          ) : (
            <div className="callout">
              <XCircle size={20} />
              <div>This visit was cancelled{b.cancel_reason ? `: “${b.cancel_reason}”` : '.'}</div>
            </div>
          )}

          <div className="grid cols-2" style={{ alignItems: 'start' }}>
            <div className="stack">
              <section className="card">
                <div className="card-head">
                  <h2>Professional</h2>
                </div>
                {b.professional_id ? (
                  <div className="row top" style={{ '--gap': '14px' }}>
                    <Avatar name={b.professional_name} size="lg" />
                    <div className="grow">
                      <div className="strong">{b.professional_name}</div>
                      <div className="small muted">
                        {PRO_KIND[b.professional_kind_actual]}
                        {b.professional_specialization ? ` · ${b.professional_specialization}` : ''}
                      </div>
                      <div className="small muted">
                        {b.professional_qualification}
                        {b.professional_experience ? ` · ${b.professional_experience} yrs experience` : ''}
                      </div>
                    </div>
                    {b.professional_phone && ['assigned', 'en_route', 'in_progress'].includes(b.status) && (
                      <a className="btn icon" href={`tel:${b.professional_phone}`} aria-label={`Call ${b.professional_name}`}>
                        <Phone size={19} />
                      </a>
                    )}
                  </div>
                ) : (
                  <p className="muted">{b.status === 'cancelled' ? 'No professional assigned.' : 'Our team is assigning the right professional. You will be notified.'}</p>
                )}
              </section>

              <section className="card">
                <div className="card-head">
                  <h2>Details</h2>
                </div>
                <dl className="kv">
                  <dt>For</dt>
                  <dd>{b.patient_name}</dd>
                  <dt>When</dt>
                  <dd>{fmtDateTime(b.scheduled_at)}</dd>
                  {b.mode === 'home' && (
                    <>
                      <dt>Where</dt>
                      <dd>{b.address}</dd>
                    </>
                  )}
                  <dt>Price</dt>
                  <dd>
                    {b.covered_by_plan ? 'Included in care plan' : inr(b.price)}{' '}
                    {!b.covered_by_plan && <Badge tone={b.payment_status === 'paid' ? 'ok' : 'warn'}>{b.payment_status === 'paid' ? 'Paid' : 'Pay after visit'}</Badge>}
                  </dd>
                  {b.symptoms && (
                    <>
                      <dt>Notes</dt>
                      <dd style={{ fontWeight: 400 }}>{b.symptoms}</dd>
                    </>
                  )}
                  {b.attendance && (
                    <>
                      <dt>Checked in</dt>
                      <dd>
                        {fmtTime(b.attendance.check_in_at)}
                        {b.attendance.check_in_distance_m !== null && <span className="muted"> · {b.attendance.check_in_distance_m} m from address</span>}
                      </dd>
                    </>
                  )}
                </dl>
              </section>
            </div>

            <div className="stack">
              {b.mode === 'home' && ['assigned', 'en_route', 'in_progress'].includes(b.status) && b.professional_id && (
                <section className="card">
                  <div className="card-head">
                    <h2>
                      <MapPin size={18} style={{ verticalAlign: '-3px' }} /> Live tracking
                    </h2>
                    {b.status === 'en_route' && <span className="badge info dot">Travelling</span>}
                  </div>
                  <LiveMap booking={b} />
                </section>
              )}

              {b.report && (
                <section className="card">
                  <div className="card-head">
                    <h2>
                      <ClipboardList size={18} style={{ verticalAlign: '-3px' }} /> Visit report
                    </h2>
                    <span className="sub">{fmtDateTime(b.report.created_at)}</span>
                  </div>
                  <div className="stack" style={{ '--gap': '12px' }}>
                    <div>
                      <h4>Assessment</h4>
                      <p>{b.report.diagnosis}</p>
                    </div>
                    <div>
                      <h4>Treatment</h4>
                      <p>{b.report.treatment}</p>
                    </div>
                    {b.report.prescription?.length > 0 && (
                      <div>
                        <h4>Prescription</h4>
                        <ul className="list">
                          {b.report.prescription.map((p) => (
                            <li key={p.name} className="row" style={{ '--gap': '10px' }}>
                              <Pill size={17} color="var(--accent)" />
                              <div className="grow">
                                <strong>{p.name}</strong> {p.dosage}
                                <div className="small muted">
                                  {p.times.join(', ')}
                                  {p.durationDays ? ` · ${p.durationDays} days` : ''}
                                  {p.instructions ? ` · ${p.instructions}` : ''}
                                </div>
                              </div>
                            </li>
                          ))}
                        </ul>
                        <p className="tiny muted" style={{ marginTop: 6 }}>Added to the medicine schedule with reminders.</p>
                      </div>
                    )}
                    {b.report.advice && (
                      <div>
                        <h4>Advice</h4>
                        <p>{b.report.advice}</p>
                      </div>
                    )}
                  </div>
                </section>
              )}

              {b.status === 'completed' && <VisitFeedback booking={b} readOnly={user.role === 'admin'} onSaved={state.reload} />}

              {b.followUp && (
                <Link to={`/bookings/${b.followUp.id}`} className="callout brand" style={{ textDecoration: 'none', color: 'inherit' }}>
                  <CalendarCheck size={22} />
                  <div>
                    <strong>Follow-up booked</strong> for {fmtDateTime(b.followUp.scheduled_at)} with the same professional.
                  </div>
                </Link>
              )}

              {b.triage && (
                <section className="card sunk">
                  <div className="small strong muted">Booked from a health-assistant check</div>
                  <p className="small">{b.triage.result?.recommendedAction}</p>
                </section>
              )}
            </div>
          </div>

          <Dialog
            open={cancelOpen}
            onClose={() => setCancelOpen(false)}
            title="Cancel this visit?"
            footer={
              <>
                <button type="button" className="btn" onClick={() => setCancelOpen(false)}>
                  Keep visit
                </button>
                <button type="button" className="btn danger" onClick={cancel} disabled={cancelState.pending}>
                  {cancelState.pending && <span className="spinner" />} Cancel visit
                </button>
              </>
            }
          >
            <div className="stack">
              <p>{b.professional_name ? `${b.professional_name} will be told straight away.` : 'The request will be withdrawn.'}</p>
              <Field label="Reason" optional>
                {(p) => <input {...p} className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={240} placeholder="e.g. Feeling better" />}
              </Field>
              <FormError error={cancelState.error} />
            </div>
          </Dialog>
        </div>
      )}
    </Async>
  );
}
