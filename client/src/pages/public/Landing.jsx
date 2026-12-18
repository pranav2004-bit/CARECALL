import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  BedDouble,
  BellRing,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  FlaskConical,
  HandHeart,
  HeartHandshake,
  HeartPulse,
  Pill,
  ShieldCheck,
  Siren,
  Sparkles,
  Stethoscope,
  TrendingUp,
  Video,
} from 'lucide-react';
import { useAuth, homeFor } from '../../context/AuthContext.jsx';
import { api } from '../../lib/api.js';
import { CATEGORY, inr, priceRange } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { Field, FormError, Logo, Skeleton } from '../../components/ui.jsx';

const CATEGORY_ICON = { doctor: Stethoscope, nursing: HandHeart, diagnostics: FlaskConical, physio: Activity, senior_living: HeartHandshake, icu: BedDouble };

const WORKFLOW = [
  ['You request care', 'Describe the problem or pick a service — by app, web or a family member from anywhere.'],
  ['AI reviews symptoms', 'Urgency is assessed in seconds and red-flag symptoms escalate straight to emergency.'],
  ['Nearest professional assigned', 'The closest verified, available doctor, nurse or therapist is matched automatically.'],
  ['They visit your home', 'Track them live on the map; they check in by GPS when they arrive.'],
  ['Diagnosis & treatment', 'Care is given at home, with vitals recorded and prescriptions issued on the spot.'],
  ['Records updated', 'Visit notes, prescriptions and reports land in one digital health record.'],
  ['Family notified', 'Children near or abroad get an update the moment the visit ends.'],
  ['Health monitored', 'Wearables and daily readings feed alerts for falls, heart rate, BP and oxygen.'],
  ['Follow-up scheduled', 'Follow-ups are booked with the same professional so care stays continuous.'],
];

const AI = [
  { icon: Sparkles, title: 'Health assistant', text: '“My father has dizziness and high blood pressure.” It weighs the symptoms with his age, conditions and latest readings, tells you how urgent it is, and books the right doctor if needed.' },
  { icon: HeartPulse, title: 'Elder monitoring', text: 'Heart rate, blood pressure, oxygen, sleep and fall detection from connected wearables, with instant alerts to family.' },
  { icon: TrendingUp, title: 'Predictive health', text: 'Stroke, cardiac, diabetes-complication and missed-medicine risk indicators — each one explained factor by factor.' },
  { icon: Pill, title: 'Medicine reminders', text: 'Reminders by app, SMS, WhatsApp or a voice call. Missed doses are flagged to family after an hour.' },
  { icon: Siren, title: 'Emergency alerts', text: 'A panic button, abnormal vitals or a fall alert family, the care manager and the ambulance desk at once.' },
  { icon: Video, title: 'Video consultations', text: 'See a doctor from the sofa — private, peer-to-peer video calls right in the browser.' },
];

const PARTNERS = [
  { kind: 'corporate', icon: Building2, title: 'Corporate wellness', text: 'Care for your employees’ parents — a benefit that travels with them wherever their parents live.' },
  { kind: 'insurance', icon: ShieldCheck, title: 'Insurance collaborations', text: 'Senior health packages that pair cover with prevention and home monitoring.' },
  { kind: 'lab_partner', icon: FlaskConical, title: 'Diagnostic partners', text: 'Labs that process home-collected samples and share reports digitally.' },
  { kind: 'pharmacy_partner', icon: Pill, title: 'Pharmacy partners', text: 'Fulfil medicine orders placed by patients and their families.' },
];

function HeroVisual() {
  return (
    <div className="hero-visual" aria-hidden="true">
      <div className="backdrop" />
      <div className="float" style={{ top: 0, left: 0, width: 270 }}>
        <div className="row" style={{ '--gap': '10px' }}>
          <div className="icon-tile">
            <Stethoscope size={20} />
          </div>
          <div>
            <div className="tiny muted">Geriatric doctor visit</div>
            <div className="strong">Arriving in 12 min</div>
          </div>
        </div>
        <div className="meter" style={{ marginTop: 14 }}>
          <span style={{ width: '72%' }} />
        </div>
      </div>
      <div className="float" style={{ top: 132, right: 0, width: 250 }}>
        <div className="tiny muted">Blood pressure · this week</div>
        <div className="row between" style={{ marginTop: 4 }}>
          <span className="display" style={{ fontSize: '1.9rem' }}>
            128<span className="muted" style={{ fontSize: '1.1rem' }}>/82</span>
          </span>
          <span className="badge ok dot">Healthy</span>
        </div>
        <svg viewBox="0 0 220 44" width="100%" height="44" style={{ marginTop: 6 }}>
          <path d="M2 30 L30 26 L58 32 L86 22 L114 24 L142 18 L170 21 L198 16 L218 18" fill="none" stroke="var(--brand)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
      <div className="float" style={{ top: 268, left: 18, width: 280 }}>
        <div className="row" style={{ '--gap': '10px' }}>
          <div className="icon-tile accent">
            <Pill size={20} />
          </div>
          <div className="grow">
            <div className="strong">Metformin 500 mg</div>
            <div className="tiny muted">Reminder sent by WhatsApp · 8:30 AM</div>
          </div>
          <CheckCircle2 size={24} color="var(--ok)" />
        </div>
      </div>
      <div className="float" style={{ bottom: 6, right: 26, width: 240 }}>
        <div className="row" style={{ '--gap': '10px' }}>
          <div className="icon-tile info">
            <BellRing size={20} />
          </div>
          <div>
            <div className="strong small">Update sent to family</div>
            <div className="tiny muted">Visit completed · notes shared</div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Services() {
  const { data } = useApi('/catalog/services');
  const [cat, setCat] = useState('doctor');
  const services = data?.services ?? [];
  const cats = Object.keys(CATEGORY);
  const Icon = CATEGORY_ICON[cat];
  return (
    <section id="services" className="section">
      <div className="wrap">
        <div className="section-head">
          <div className="eyebrow">Services at home</div>
          <h2 style={{ fontSize: 'clamp(1.8rem, 1.3rem + 2vw, 2.6rem)' }}>Everything a hospital visit would give you — without the hospital.</h2>
          <p>Transparent prices. Lower end for a standard slot, upper end for a priority visit within about three hours.</p>
        </div>
        <div className="tabs" role="tablist" aria-label="Service categories" style={{ marginBottom: 24, maxWidth: '100%' }}>
          {cats.map((c) => (
            <button key={c} type="button" role="tab" className="tab" aria-selected={cat === c} onClick={() => setCat(c)}>
              {CATEGORY[c]}
            </button>
          ))}
        </div>
        <div className="card" style={{ padding: '8px 24px' }}>
          {!data &&
            Array.from({ length: 4 }, (_, i) => <Skeleton key={i} height={52} style={{ margin: '12px 0' }} />)}
          {services
            .filter((s) => s.category === cat)
            .map((s) => (
              <div className="service-row" key={s.code}>
                <div className="row top" style={{ '--gap': '14px' }}>
                  <div className="icon-tile" style={{ width: 40, height: 40 }}>
                    <Icon size={19} />
                  </div>
                  <div>
                    <div className="strong">
                      {s.name} {s.video_available && <span className="badge info" style={{ marginLeft: 6 }}>Video available</span>}
                    </div>
                    <div className="small muted">{s.description}</div>
                  </div>
                </div>
                <div className="price">{priceRange(s)}</div>
              </div>
            ))}
        </div>
        <div className="row wrap" style={{ marginTop: 24 }}>
          <Link to="/register" className="btn primary lg">
            Book a home visit <ArrowRight size={18} />
          </Link>
          <span className="muted small">Diagnostics include home sample collection. Home ICU is arranged after a clinical assessment.</span>
        </div>
      </div>
    </section>
  );
}

function Plans() {
  const { data } = useApi('/catalog/plans');
  return (
    <section id="plans" className="section band">
      <div className="wrap">
        <div className="section-head">
          <div className="eyebrow">Elderly care packages</div>
          <h2 style={{ fontSize: 'clamp(1.8rem, 1.3rem + 2vw, 2.6rem)' }}>A care plan that fits how much help they need.</h2>
          <p>Monthly plans. Change or cancel any time from the app.</p>
        </div>
        <div className="grid cols-3">
          {!data && [0, 1, 2].map((i) => <Skeleton key={i} height={380} />)}
          {data?.plans.map((p) => (
            <div key={p.code} className={`card plan ${p.code === 'gold' ? 'featured' : ''}`}>
              <div className="row between">
                <h3 style={{ fontSize: '1.25rem' }}>{p.name}</h3>
                {p.code === 'gold' && <span className="badge brand">Most chosen</span>}
              </div>
              <p className="muted">{p.tagline}</p>
              <div>
                <span className="amount">{inr(p.price_monthly)}</span>
                <span className="muted"> / month</span>
              </div>
              <ul>
                {p.features.map((f) => (
                  <li key={f}>
                    <Check size={18} />
                    {f}
                  </li>
                ))}
              </ul>
              <Link to="/register" className={`btn ${p.code === 'gold' ? 'primary' : ''} block`} style={{ marginTop: 'auto' }}>
                Choose {p.name}
              </Link>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function EnquiryForm({ initialKind = 'corporate', kinds }) {
  const [form, setForm] = useState({ kind: initialKind, organisation: '', name: '', email: '', phone: '', message: '' });
  const [state, setState] = useState({ pending: false, error: null, done: false });
  useEffect(() => setForm((f) => ({ ...f, kind: initialKind })), [initialKind]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const fieldErrors = state.error?.fieldErrors ?? {};

  const submit = async (e) => {
    e.preventDefault();
    setState({ pending: true, error: null, done: false });
    try {
      await api('/catalog/enquiries', { method: 'POST', body: { ...form, organisation: form.organisation || undefined, phone: form.phone || undefined } });
      setState({ pending: false, error: null, done: true });
    } catch (error) {
      setState({ pending: false, error, done: false });
    }
  };

  if (state.done) {
    return (
      <div className="callout ok" role="status">
        <CheckCircle2 size={22} />
        <div>
          <strong>Thank you — we have your enquiry.</strong> Our partnerships team will reply to {form.email} within two working days.
        </div>
      </div>
    );
  }
  return (
    <form className="stack" onSubmit={submit} noValidate>
      <Field label="I’m interested in">
        {({ id }) => (
          <select id={id} className="select" value={form.kind} onChange={set('kind')}>
            {kinds.map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        )}
      </Field>
      <div className="grid cols-2">
        <Field label="Your name" error={fieldErrors.name}>
          {(p) => <input {...p} className="input" value={form.name} onChange={set('name')} autoComplete="name" />}
        </Field>
        <Field label="Organisation" optional>
          {(p) => <input {...p} className="input" value={form.organisation} onChange={set('organisation')} autoComplete="organization" />}
        </Field>
        <Field label="Work email" error={fieldErrors.email}>
          {(p) => <input {...p} className="input" type="email" value={form.email} onChange={set('email')} autoComplete="email" />}
        </Field>
        <Field label="Phone" optional>
          {(p) => <input {...p} className="input" type="tel" value={form.phone} onChange={set('phone')} autoComplete="tel" />}
        </Field>
      </div>
      <Field label="How can we work together?" error={fieldErrors.message}>
        {(p) => <textarea {...p} className="textarea" value={form.message} onChange={set('message')} />}
      </Field>
      <FormError error={state.error && !Object.keys(fieldErrors).length ? state.error : null} />
      <div>
        <button className="btn primary lg" disabled={state.pending}>
          {state.pending ? <span className="spinner" /> : null} Send enquiry
        </button>
      </div>
    </form>
  );
}

export default function Landing() {
  useDocumentTitle(null);
  const { user } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  const [enquiryKind, setEnquiryKind] = useState('corporate');

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const askAbout = (kind) => {
    setEnquiryKind(kind);
    document.getElementById('partners-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <>
      <header className={`site-header ${scrolled ? 'scrolled' : ''}`}>
        <div className="inner">
          <Logo to="/" />
          <nav className="site-nav" aria-label="Sections">
            <a href="#services">Services</a>
            <a href="#how">How it works</a>
            <a href="#ai">Monitoring</a>
            <a href="#plans">Care plans</a>
            <a href="#partners">Partners</a>
          </nav>
          <div className="grow" />
          {user ? (
            <Link to={homeFor(user)} className="btn primary">
              Open dashboard
            </Link>
          ) : (
            <>
              <Link to="/login" className="btn ghost">
                Sign in
              </Link>
              <Link to="/register" className="btn primary">
                Get started
              </Link>
            </>
          )}
        </div>
      </header>

      <main id="main">
        <section className="hero">
          <div className="wrap hero-grid">
            <div>
              <div className="badge accent" style={{ marginBottom: 20 }}>
                Doorstep healthcare &amp; elderly care
              </div>
              <h1>
                Healthcare <em>comes home.</em>
              </h1>
              <p className="lede">
                Doctors, nurses, physiotherapists, diagnostics and caregivers at your parents’ door — with health monitoring that alerts the family the moment something
                changes, wherever you live.
              </p>
              <div className="actions">
                <Link to="/register" className="btn accent lg">
                  Book a home visit <ArrowRight size={18} />
                </Link>
                <Link to="/register?role=family" className="btn lg">
                  I’m caring for a parent
                </Link>
              </div>
              <div className="assurances">
                <span>
                  <ShieldCheck size={18} color="var(--brand)" /> Verified professionals
                </span>
                <span>
                  <CalendarClock size={18} color="var(--brand)" /> Priority visits in ~3 hours
                </span>
                <span>
                  <Siren size={18} color="var(--brand)" /> One-tap SOS
                </span>
              </div>
            </div>
            <HeroVisual />
          </div>
        </section>

        <Services />

        <section id="how" className="section ink">
          <div className="wrap">
            <div className="section-head">
              <div className="eyebrow">How it works</div>
              <h2 style={{ fontSize: 'clamp(1.8rem, 1.3rem + 2vw, 2.6rem)' }}>From “something’s not right” to follow-up care.</h2>
              <p>Every request runs through the same nine steps, so nothing falls between a visit and the next.</p>
            </div>
            <ol className="flow" style={{ padding: 0, margin: 0 }}>
              {WORKFLOW.map(([title, text]) => (
                <li key={title}>
                  <strong>{title}</strong>
                  <span>{text}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="ai" className="section">
          <div className="wrap">
            <div className="section-head">
              <div className="eyebrow">Monitoring that never sleeps</div>
              <h2 style={{ fontSize: 'clamp(1.8rem, 1.3rem + 2vw, 2.6rem)' }}>Notice the warning signs before they become emergencies.</h2>
              <p>Built around how older adults actually live — simple for them, reassuring for you.</p>
            </div>
            <div className="grid cols-3">
              {AI.map(({ icon: Icon, title, text }) => (
                <div key={title} className="card stack" style={{ '--gap': '12px' }}>
                  <div className="icon-tile">
                    <Icon size={22} />
                  </div>
                  <h3>{title}</h3>
                  <p className="muted">{text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="section band tight">
          <div className="wrap grid cols-2" style={{ alignItems: 'center', '--gap': '48px' }}>
            <div>
              <div className="section-head" style={{ marginBottom: 20 }}>
                <div className="eyebrow">For families far from home</div>
                <h2 style={{ fontSize: 'clamp(1.7rem, 1.3rem + 1.6vw, 2.3rem)' }}>See how Amma is doing — from Dubai, Pune or San Jose.</h2>
              </div>
              <div className="plan" style={{ gap: 12 }}>
                <ul>
                  {['Health status and live vitals', 'Doctor visits, notes and prescriptions', 'Medicine adherence, day by day', 'Caregiver attendance with GPS check-in', 'Emergency alerts on your phone', 'A monthly health report you can print or share'].map((t) => (
                    <li key={t}>
                      <Check size={18} /> {t}
                    </li>
                  ))}
                </ul>
              </div>
              <Link to="/register?role=family" className="btn primary lg" style={{ marginTop: 24 }}>
                Create a family account
              </Link>
            </div>
            <div className="card stack" style={{ '--gap': '14px' }}>
              <div className="row between">
                <strong>Today</strong>
                <span className="badge ok dot">Stable</span>
              </div>
              {[
                ['8:02 AM', 'Telmisartan taken', Pill],
                ['10:41 AM', 'Nurse checked in · 30 m from home', HandHeart],
                ['11:20 AM', 'BP 132/84 · within her usual range', HeartPulse],
                ['11:25 AM', 'Visit notes shared with you', BellRing],
              ].map(([time, text, Icon]) => (
                <div key={time} className="row" style={{ '--gap': '12px' }}>
                  <span className="tiny muted num" style={{ width: 62 }}>
                    {time}
                  </span>
                  <div className="icon-tile" style={{ width: 34, height: 34 }}>
                    <Icon size={17} />
                  </div>
                  <span className="small">{text}</span>
                </div>
              ))}
              <p className="tiny muted">Illustration of the family timeline.</p>
            </div>
          </div>
        </section>

        <Plans />

        <section id="divisions" className="section">
          <div className="wrap">
            <div className="section-head">
              <div className="eyebrow">Specialised divisions</div>
              <h2 style={{ fontSize: 'clamp(1.8rem, 1.3rem + 2vw, 2.6rem)' }}>When more than a visit is needed.</h2>
            </div>
            <div className="grid cols-3">
              <div className="card stack" style={{ '--gap': '12px' }}>
                <div className="icon-tile accent">
                  <HeartHandshake size={22} />
                </div>
                <h3>Senior Living Support</h3>
                <p className="muted">Daily check-in visits, companion services, meal monitoring and emotional-wellness sessions with trained caregivers.</p>
                <Link to="/register" className="btn soft" style={{ alignSelf: 'flex-start' }}>
                  Book a caregiver
                </Link>
              </div>
              <div className="card stack" style={{ '--gap': '12px' }}>
                <div className="icon-tile danger">
                  <BedDouble size={22} />
                </div>
                <h3>CareCall Home ICU</h3>
                <p className="muted">Oxygen support, ventilator assistance and critical-care monitoring at home — set up after an assessment by our critical-care team.</p>
                <button type="button" className="btn soft" style={{ alignSelf: 'flex-start' }} onClick={() => askAbout('home_icu')}>
                  Request an assessment
                </button>
              </div>
              <div className="card stack" style={{ '--gap': '12px' }}>
                <div className="icon-tile info">
                  <Activity size={22} />
                </div>
                <h3>Rehabilitation Center</h3>
                <p className="muted">Recovery programmes for stroke, orthopaedic surgery and elderly mobility, delivered by physiotherapists at home.</p>
                <Link to="/register" className="btn soft" style={{ alignSelf: 'flex-start' }}>
                  Start rehabilitation
                </Link>
              </div>
            </div>
          </div>
        </section>

        <section id="partners" className="section band">
          <div className="wrap grid cols-2" style={{ '--gap': '48px', alignItems: 'start' }}>
            <div>
              <div className="section-head" style={{ marginBottom: 24 }}>
                <div className="eyebrow">Partner with CareCall</div>
                <h2 style={{ fontSize: 'clamp(1.7rem, 1.3rem + 1.6vw, 2.3rem)' }}>Care for parents is a shared responsibility.</h2>
              </div>
              <div className="stack">
                {PARTNERS.map(({ kind, icon: Icon, title, text }) => (
                  <button key={kind} type="button" className="card tight row top" style={{ textAlign: 'left', cursor: 'pointer', '--gap': '14px' }} onClick={() => askAbout(kind)}>
                    <div className="icon-tile">
                      <Icon size={20} />
                    </div>
                    <div>
                      <div className="strong">{title}</div>
                      <div className="small muted">{text}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
            <div id="partners-form" className="card" style={{ scrollMarginTop: 96 }}>
              <h3 style={{ marginBottom: 16 }}>Tell us about your organisation</h3>
              <EnquiryForm
                initialKind={enquiryKind}
                kinds={[
                  ['corporate', 'Corporate wellness programme'],
                  ['insurance', 'Insurance collaboration'],
                  ['lab_partner', 'Diagnostic partnership'],
                  ['pharmacy_partner', 'Pharmacy partnership'],
                  ['home_icu', 'Home ICU assessment'],
                  ['general', 'Something else'],
                ]}
              />
            </div>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="wrap stack">
          <div className="row between wrap">
            <Logo />
            <div className="row wrap" style={{ '--gap': '20px' }}>
              <a href="#services">Services</a>
              <a href="#plans">Care plans</a>
              <a href="#partners">Partners</a>
              <Link to="/privacy">Privacy</Link>
              <Link to="/terms">Terms</Link>
              <Link to="/login">Sign in</Link>
            </div>
          </div>
          <p className="small">
            In a medical emergency call <a href="tel:112">112</a> or <a href="tel:108">108</a> for an ambulance. CareCall’s automated triage supports, and never replaces, a
            clinician’s judgement.
          </p>
          <p className="tiny muted">© {new Date().getFullYear()} CareCall. Pilot project.</p>
        </div>
      </footer>
    </>
  );
}
