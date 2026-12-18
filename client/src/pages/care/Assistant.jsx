import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CalendarPlus, CheckCircle2, ListChecks, Mic, MicOff, Phone, SendHorizonal, ShieldAlert, Sparkles } from 'lucide-react';
import { usePatient } from '../../context/PatientContext.jsx';
import { api, withQuery } from '../../lib/api.js';
import { fmtDateTime, priceRange, URGENCY } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { Badge, FormError, PageHead } from '../../components/ui.jsx';

const EXAMPLES = [
  'My father has dizziness and high blood pressure.',
  'Knee pain and swelling after walking',
  'Fever since yesterday with body pain',
  'She seems more confused than usual today',
];

const URGENCY_STYLE = {
  emergency: { cls: 'danger', icon: ShieldAlert, title: 'This may be an emergency' },
  urgent: { cls: 'warn', icon: AlertTriangle, title: 'See a doctor within a few hours' },
  soon: { cls: 'brand', icon: CalendarPlus, title: 'Book a visit in the next day or two' },
  routine: { cls: 'ok', icon: CheckCircle2, title: 'Nothing urgent found' },
};

const SpeechRecognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

function Result({ data, booking, alert }) {
  const t = data;
  const style = URGENCY_STYLE[t.urgency];
  const bookHref = withQuery('/book', {
    service: t.service?.code,
    mode: t.recommendedMode,
    urgency: t.urgency === 'emergency' ? 'urgent' : t.urgency,
    triage: t.id,
  });
  return (
    <div className="stack" style={{ '--gap': '14px' }}>
      <div className={`callout ${style.cls}`}>
        <style.icon size={24} />
        <div>
          <div className="strong" style={{ fontSize: '1.1rem' }}>{style.title}</div>
          <div>{t.recommendedAction}</div>
        </div>
      </div>
      {t.summary && <p>{t.summary}</p>}

      {t.urgency === 'emergency' && !alert && (
        <div className="row wrap">
          <a href="tel:112" className="btn danger lg">
            <Phone size={20} /> Call 112
          </a>
          <a href="tel:108" className="btn lg">
            <Phone size={20} /> Ambulance 108
          </a>
        </div>
      )}
      {alert && (
        <Link to={`/alerts/${alert.id}`} className="callout danger" style={{ textDecoration: 'none', color: 'inherit' }}>
          <ShieldAlert size={22} />
          <div>
            <strong>SOS raised.</strong> Family, care manager and the emergency desk have been alerted. Tap to follow it.
          </div>
        </Link>
      )}
      {booking && (
        <Link to={`/bookings/${booking.id}`} className="callout ok" style={{ textDecoration: 'none', color: 'inherit' }}>
          <CheckCircle2 size={22} />
          <div>
            <strong>Visit booked ({booking.reference}).</strong> {booking.professionalName ? `${booking.professionalName} has been assigned.` : 'We are assigning the nearest professional.'} Tap to track.
          </div>
        </Link>
      )}

      {t.reasons?.length > 0 && (
        <div>
          <h4 style={{ marginBottom: 6 }}>Why</h4>
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {t.reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}
      {t.careSteps?.length > 0 && (
        <div>
          <h4 style={{ marginBottom: 6 }}>
            <ListChecks size={17} style={{ verticalAlign: '-3px' }} /> What you can do now
          </h4>
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {t.careSteps.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}

      {t.service && !booking && t.urgency !== 'emergency' && (
        <div className="card sunk row wrap between" style={{ '--gap': '12px' }}>
          <div>
            <div className="small muted strong">Recommended</div>
            <div className="strong">
              {t.service.name} {t.recommendedMode === 'video' ? '· video consultation' : '· home visit'}
            </div>
            <div className="small muted">{priceRange(t.service)}</div>
          </div>
          <Link to={bookHref} className="btn primary">
            <CalendarPlus size={18} /> Book this
          </Link>
        </div>
      )}
      <p className="tiny muted">
        {t.engine === 'azure-openai' ? 'Assessed by Azure OpenAI with CareCall safety rules.' : 'Assessed by CareCall’s clinical safety rules.'}
        {t.engineNote ? ` ${t.engineNote}.` : ''} {t.disclaimer}
      </p>
    </div>
  );
}

export default function Assistant() {
  useDocumentTitle('Health assistant');
  const { body, q, patient, isSelf } = usePatient();
  const history = useApi(q('/triage/history'));
  const [text, setText] = useState('');
  const [autoBook, setAutoBook] = useState(false);
  const [thread, setThread] = useState([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  const [listening, setListening] = useState(false);
  const recognition = useRef(null);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [thread.length]);
  useEffect(() => () => recognition.current?.abort(), []);

  const ask = async (e) => {
    e?.preventDefault();
    const message = text.trim();
    if (message.length < 8) {
      setError(new Error('Please describe the symptoms in a little more detail.'));
      return;
    }
    setPending(true);
    setError(null);
    setThread((t) => [...t, { role: 'user', text: message }]);
    setText('');
    try {
      const res = await api('/triage', { method: 'POST', body: body({ text: message, autoBook }) });
      setThread((t) => [...t, { role: 'assistant', ...res }]);
      history.reload();
    } catch (err) {
      setError(err);
      setThread((t) => t.slice(0, -1));
      setText(message);
    } finally {
      setPending(false);
    }
  };

  const toggleVoice = () => {
    if (listening) {
      recognition.current?.stop();
      return;
    }
    const r = new SpeechRecognition();
    r.lang = 'en-IN';
    r.interimResults = true;
    r.continuous = false;
    const base = text ? `${text} ` : '';
    r.onresult = (ev) => setText(base + Array.from(ev.results).map((x) => x[0].transcript).join(' '));
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    recognition.current = r;
    setListening(true);
    r.start();
  };

  return (
    <div className="stack" style={{ '--gap': '24px' }}>
      <PageHead
        eyebrow="AI health assistant"
        title={isSelf ? 'How are you feeling?' : `How is ${patient?.name?.split(' ')[0]} feeling?`}
        lede="Describe what’s happening in your own words. The assistant checks it against age, conditions and the latest readings, tells you how urgent it is and what to do next."
      />

      <div className="card stack" style={{ '--gap': '18px' }}>
        {thread.length === 0 && (
          <div className="row top" style={{ '--gap': '14px' }}>
            <div className="icon-tile accent">
              <Sparkles size={22} />
            </div>
            <div className="stack" style={{ '--gap': '10px' }}>
              <p>Try one of these, or write your own:</p>
              <div className="row wrap" style={{ '--gap': '8px' }}>
                {EXAMPLES.map((ex) => (
                  <button key={ex} type="button" className="btn sm" style={{ whiteSpace: 'normal', height: 'auto', padding: '8px 12px', textAlign: 'left' }} onClick={() => setText(ex)}>
                    {ex}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {thread.map((m, i) =>
          m.role === 'user' ? (
            <div key={i} className="assistant-msg user">
              {m.text}
            </div>
          ) : (
            <div key={i} className="assistant-msg bot">
              <Result data={m.triage} booking={m.booking} alert={m.alert} />
            </div>
          ),
        )}
        {pending && (
          <div className="assistant-msg bot row" style={{ '--gap': '10px' }}>
            <span className="spinner" /> Assessing…
          </div>
        )}
        <div ref={endRef} />

        <form onSubmit={ask} className="stack" style={{ '--gap': '10px' }}>
          <label htmlFor="symptoms" className="sr-only">
            Describe the symptoms
          </label>
          <div className="assistant-input">
            <textarea
              id="symptoms"
              className="textarea"
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) ask(e);
              }}
              placeholder={isSelf ? 'e.g. I feel dizzy when I stand up and my BP was 160/95' : `e.g. ${patient?.name?.split(' ')[0] ?? 'Amma'} has had a fever since last night`}
              maxLength={2000}
            />
            <div className="row" style={{ '--gap': '8px' }}>
              {SpeechRecognition && (
                <button type="button" className={`btn icon ${listening ? 'danger' : ''}`} onClick={toggleVoice} aria-label={listening ? 'Stop listening' : 'Speak instead of typing'} title="Speak instead of typing">
                  {listening ? <MicOff size={20} /> : <Mic size={20} />}
                </button>
              )}
              <button className="btn primary" disabled={pending || !text.trim()}>
                <SendHorizonal size={18} /> Check
              </button>
            </div>
          </div>
          <label className="check small">
            <input type="checkbox" checked={autoBook} onChange={(e) => setAutoBook(e.target.checked)} />
            <span>
              Act for me: book the recommended visit automatically if one is needed, or send an SOS if it looks like an emergency.
            </span>
          </label>
          <FormError error={error} />
        </form>
      </div>

      <section className="card">
        <div className="card-head">
          <h2>Previous checks</h2>
        </div>
        {history.data?.sessions.length ? (
          <ul className="list">
            {history.data.sessions.slice(0, 8).map((s) => (
              <li key={s.id} className="row top" style={{ '--gap': '12px' }}>
                <div className="grow">
                  <div>“{s.input}”</div>
                  <div className="tiny muted">
                    {fmtDateTime(s.created_at)} · asked by {s.asked_by_name}
                  </div>
                </div>
                <Badge tone={URGENCY[s.urgency]?.tone}>{URGENCY[s.urgency]?.label}</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">{history.loading ? 'Loading…' : 'No symptom checks yet.'}</p>
        )}
      </section>
    </div>
  );
}

