import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Activity, BedDouble, FlaskConical, HandHeart, HeartHandshake, Home, MapPin, Search, Stethoscope, Video, Zap } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { usePatient } from '../../context/PatientContext.jsx';
import { api } from '../../lib/api.js';
import { CATEGORY, fmtDateTime, inr, priceRange, toLocalInput } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import AddressPicker from '../../components/AddressPicker.jsx';
import { Field, FormError, LoadingBlock, PageHead } from '../../components/ui.jsx';

const ICON = { doctor: Stethoscope, nursing: HandHeart, diagnostics: FlaskConical, physio: Activity, senior_living: HeartHandshake, icu: BedDouble };
const SPECIALTIES = ['Cardiology', 'Neurology', 'Orthopaedics', 'Pulmonology', 'Endocrinology', 'Nephrology', 'Dermatology', 'Psychiatry'];

function nextSlot(hoursAhead) {
  const d = new Date(Date.now() + hoursAhead * 3600_000);
  d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
  return d;
}

const LOCAL_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
/** Families abroad pick times in their own zone; show what that means at the patient's home. */
const istHint = (value) => (value && !['Asia/Kolkata', 'Asia/Calcutta'].includes(LOCAL_TZ) ? `That is ${fmtDateTime(new Date(value))} in India (IST)` : undefined);

export default function Book() {
  useDocumentTitle('Book a visit');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { body, q, patient, isSelf } = usePatient();
  const catalog = useApi('/catalog/services');
  const subscription = useApi(q('/subscriptions'));

  const [code, setCode] = useState(params.get('service') ?? '');
  const [filter, setFilter] = useState('');
  // Arriving from the health assistant with a recommendation: show just that service.
  const [browsing, setBrowsing] = useState(!params.get('service'));
  const [mode, setMode] = useState(params.get('mode') === 'video' ? 'video' : 'home');
  const [priority, setPriority] = useState(params.get('urgency') === 'urgent');
  const [when, setWhen] = useState(() => toLocalInput(nextSlot(params.get('urgency') === 'urgent' ? 1 : 3)));
  const [symptoms, setSymptoms] = useState('');
  const [specialization, setSpecialization] = useState('');
  const [otherAddress, setOtherAddress] = useState(false);
  const [place, setPlace] = useState({ address: '', lat: null, lng: null, city: '' });
  const [state, setState] = useState({ pending: false, error: null });

  const services = catalog.data?.services ?? [];
  const service = services.find((s) => s.code === code);
  const homeAddress = isSelf ? user.address : patient?.address;

  useEffect(() => {
    if (service && !service.video_available && mode === 'video') setMode('home');
  }, [service, mode]);
  useEffect(() => {
    if (priority) setWhen(toLocalInput(nextSlot(1)));
  }, [priority]);

  const grouped = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const list = services.filter((s) => !f || `${s.name} ${s.description}`.toLowerCase().includes(f));
    return Object.keys(CATEGORY)
      .map((c) => [c, list.filter((s) => s.category === c)])
      .filter(([, l]) => l.length);
  }, [services, filter]);

  const current = subscription.data?.current;
  const allowance = service && current?.allowances?.[service.category];
  const used = service ? subscription.data?.usage?.[service.category] ?? 0 : 0;
  const covered = Boolean(allowance && used < allowance);
  const listPrice = service ? (mode === 'home' && priority && service.price_max ? service.price_max : service.price_min) : null;

  const submit = async (e) => {
    e.preventDefault();
    if (!service) return;
    setState({ pending: true, error: null });
    try {
      const payload = body({
        serviceCode: service.code,
        mode,
        scheduledAt: new Date(when).toISOString(),
        symptoms: symptoms.trim() || undefined,
        urgency: priority ? 'urgent' : params.get('urgency') === 'soon' ? 'soon' : 'routine',
        triageId: params.get('triage') || undefined,
        specialization: service.code === 'doc-specialist' && specialization ? specialization : undefined,
        ...(otherAddress && mode === 'home' ? { address: place.address, lat: place.lat ?? undefined, lng: place.lng ?? undefined } : {}),
      });
      const { booking } = await api('/bookings', { method: 'POST', body: payload });
      navigate(`/bookings/${booking.id}`, { replace: true, state: { justBooked: true } });
    } catch (error) {
      setState({ pending: false, error });
    }
  };

  if (!catalog.data) return <LoadingBlock />;

  return (
    <form onSubmit={submit} noValidate>
      <PageHead eyebrow="Book a visit" title={isSelf ? 'What do you need?' : `Care for ${patient?.name?.split(' ')[0]}`} lede="Choose a service. We send the nearest verified professional who is free at that time." />
      <div className="book-layout">
        <div className="stack" style={{ '--gap': '24px' }}>
          {!browsing && service ? (
            <section className="card row wrap between" style={{ '--gap': '12px' }}>
              <div>
                <div className="small muted strong">1. Service{params.get('triage') ? ' · recommended by the health assistant' : ''}</div>
                <div className="strong" style={{ fontSize: '1.1rem' }}>{service.name}</div>
                <div className="small muted">{service.description}</div>
              </div>
              <button type="button" className="btn sm" onClick={() => setBrowsing(true)}>
                Change service
              </button>
            </section>
          ) : (
          <section className="card">
            <div className="card-head">
              <h2>1. Service</h2>
              <div style={{ position: 'relative', width: 'min(260px, 100%)' }}>
                <Search size={17} style={{ position: 'absolute', left: 12, top: 15, color: 'var(--ink-3)' }} />
                <input className="input" style={{ paddingLeft: 38, minHeight: 46 }} placeholder="Search services" aria-label="Search services" value={filter} onChange={(e) => setFilter(e.target.value)} />
              </div>
            </div>
            <div className="stack" style={{ '--gap': '20px' }}>
              {grouped.map(([cat, list]) => {
                const Icon = ICON[cat];
                return (
                  <fieldset key={cat} style={{ border: 0, padding: 0, margin: 0 }}>
                    <legend className="strong small muted row" style={{ '--gap': '6px', marginBottom: 10 }}>
                      <Icon size={16} /> {CATEGORY[cat]}
                    </legend>
                    <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', '--gap': '10px' }}>
                      {list.map((s) => (
                        <label key={s.code} className="option-card">
                          <input type="radio" name="service" value={s.code} checked={code === s.code} onChange={() => setCode(s.code)} />
                          <div className="body">
                            <div className="strong">{s.name}</div>
                            <div className="small muted" style={{ margin: '2px 0 6px' }}>
                              {s.description}
                            </div>
                            <div className="small strong">{priceRange(s)}</div>
                          </div>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                );
              })}
            </div>
          </section>
          )}

          {service && (
            <section className="card stack" style={{ '--gap': '20px' }}>
              <h2 style={{ fontFamily: 'var(--font-body)', fontSize: '1.05rem' }}>2. Visit details</h2>
              {service.video_available && (
                <div className="field">
                  <span className="field-label">How?</span>
                  <div className="choices" role="radiogroup" aria-label="Visit type">
                    <label className="choice">
                      <input type="radio" name="mode" checked={mode === 'home'} onChange={() => setMode('home')} />
                      <span>
                        <Home size={17} /> Home visit
                      </span>
                    </label>
                    <label className="choice">
                      <input type="radio" name="mode" checked={mode === 'video'} onChange={() => setMode('video')} />
                      <span>
                        <Video size={17} /> Video consultation
                      </span>
                    </label>
                  </div>
                </div>
              )}

              {mode === 'home' && service.price_max && (
                <div className="grid cols-2" style={{ '--gap': '10px' }}>
                  <label className="option-card">
                    <input type="radio" name="priority" checked={!priority} onChange={() => setPriority(false)} />
                    <div className="body">
                      <div className="strong">Standard slot</div>
                      <div className="small muted">Pick a convenient time</div>
                      <div className="small strong" style={{ marginTop: 6 }}>{inr(service.price_min)}</div>
                    </div>
                  </label>
                  <label className="option-card">
                    <input type="radio" name="priority" checked={priority} onChange={() => setPriority(true)} />
                    <div className="body">
                      <div className="strong row" style={{ '--gap': '6px' }}>
                        <Zap size={16} color="var(--accent)" /> Priority
                      </div>
                      <div className="small muted">Within about 3 hours</div>
                      <div className="small strong" style={{ marginTop: 6 }}>{inr(service.price_max)}</div>
                    </div>
                  </label>
                </div>
              )}

              <div className="grid cols-2">
                <Field label="Date & time" hint={istHint(when)}>
                  {(p) => <input {...p} className="input" type="datetime-local" value={when} min={toLocalInput(new Date())} onChange={(e) => setWhen(e.target.value)} required />}
                </Field>
                {service.code === 'doc-specialist' && (
                  <Field label="Specialist needed" optional>
                    {(p) => (
                      <select {...p} className="select" value={specialization} onChange={(e) => setSpecialization(e.target.value)}>
                        <option value="">Let CareCall decide</option>
                        {SPECIALTIES.map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    )}
                  </Field>
                )}
              </div>

              <Field label="Symptoms or notes for the professional" optional>
                {(p) => <textarea {...p} className="textarea" value={symptoms} onChange={(e) => setSymptoms(e.target.value)} maxLength={1000} placeholder="What should they know before arriving? Gate code, floor, symptoms…" />}
              </Field>

              {mode === 'home' && (
                <div className="stack" style={{ '--gap': '10px' }}>
                  <span className="field-label">Where?</span>
                  {!otherAddress ? (
                    <div className="card sunk row top" style={{ '--gap': '10px' }}>
                      <MapPin size={20} color="var(--brand)" style={{ flex: 'none', marginTop: 2 }} />
                      <div className="grow">
                        <div className="strong">{isSelf ? 'Your home' : `${patient?.name?.split(' ')[0]}’s home`}</div>
                        <div className="small muted">{homeAddress || 'No address on file yet'}</div>
                      </div>
                      <button type="button" className="btn sm" onClick={() => setOtherAddress(true)}>
                        Change
                      </button>
                    </div>
                  ) : (
                    <>
                      <AddressPicker label="Visit address" value={place} onChange={setPlace} id="visit-address" />
                      <button type="button" className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={() => setOtherAddress(false)}>
                        Use home address instead
                      </button>
                    </>
                  )}
                </div>
              )}
            </section>
          )}
        </div>

        <aside className="book-summary">
          <div className="card stack" style={{ '--gap': '14px' }}>
            <h2 style={{ fontFamily: 'var(--font-body)', fontSize: '1.05rem' }}>Summary</h2>
            {!service ? (
              <p className="muted">Choose a service to see the price.</p>
            ) : (
              <>
                <dl className="kv">
                  <dt>Service</dt>
                  <dd>{service.name}</dd>
                  <dt>Type</dt>
                  <dd>{mode === 'video' ? 'Video consultation' : priority ? 'Priority home visit' : 'Home visit'}</dd>
                  <dt>When</dt>
                  <dd>{when ? fmtDateTime(new Date(when)) : '—'}</dd>
                  <dt>For</dt>
                  <dd>{isSelf ? 'You' : patient?.name}</dd>
                </dl>
                <hr className="divider" style={{ margin: 0 }} />
                <div className="row between">
                  <span className="strong">To pay</span>
                  <span className="display" style={{ fontSize: '1.6rem' }}>
                    {covered ? inr(0) : inr(listPrice)}
                  </span>
                </div>
                {covered && (
                  <div className="callout ok small">
                    Included in {current.name} — {allowance - used} of {allowance} {CATEGORY[service.category].toLowerCase()} left this month.
                  </div>
                )}
                {!covered && <p className="tiny muted">Pay online from the visit page, or by UPI or cash after the visit. Prices marked “per day” or with a + are confirmed after assessment.</p>}
              </>
            )}
            <FormError error={state.error} />
            <button className="btn primary lg block" disabled={!service || state.pending}>
              {state.pending && <span className="spinner" />} Confirm booking
            </button>
          </div>
        </aside>
      </div>
    </form>
  );
}
