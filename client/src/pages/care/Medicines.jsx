import { useState } from 'react';
import { BellRing, MessageCircle, MessageSquareText, PhoneCall, Pencil, Pill, Plus, Smartphone, Trash2, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { usePatient } from '../../context/PatientContext.jsx';
import { useSocketEvent } from '../../context/SocketContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../lib/api.js';
import { fmtDate } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { BarChart } from '../../components/charts.jsx';
import { DoseList } from '../../components/care.jsx';
import { Async, Dialog, Empty, Field, FormError, PageHead } from '../../components/ui.jsx';
import { useT } from '../../lib/i18n.js';

const CHANNELS = [
  ['app', 'App notification', Smartphone],
  ['sms', 'SMS', MessageSquareText],
  ['whatsapp', 'WhatsApp', MessageCircle],
  ['voice', 'Voice call', PhoneCall],
];

function MedicationForm({ initial, onSaved, onCancel }) {
  const { body } = usePatient();
  const [form, setForm] = useState({
    name: initial?.name ?? '',
    dosage: initial?.dosage ?? '',
    instructions: initial?.instructions ?? '',
    times: initial?.times ?? ['08:00'],
    endDate: initial?.end_date ?? '',
  });
  const [state, setState] = useState({ pending: false, error: null });
  const fe = state.error?.fieldErrors ?? {};
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setState({ pending: true, error: null });
    const payload = {
      name: form.name,
      dosage: form.dosage,
      instructions: form.instructions || undefined,
      times: form.times.filter(Boolean),
      endDate: form.endDate || null,
    };
    try {
      if (initial) await api(`/medications/${initial.id}`, { method: 'PATCH', body: payload });
      else await api('/medications', { method: 'POST', body: body(payload) });
      onSaved();
    } catch (error) {
      setState({ pending: false, error });
    }
  };

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <div className="grid cols-2">
        <Field label="Medicine" error={fe.name}>
          {(p) => <input {...p} className="input" value={form.name} onChange={set('name')} placeholder="e.g. Metformin" autoFocus />}
        </Field>
        <Field label="Dose" error={fe.dosage}>
          {(p) => <input {...p} className="input" value={form.dosage} onChange={set('dosage')} placeholder="e.g. 500 mg · 1 tablet" />}
        </Field>
      </div>
      <div className="field">
        <span className="field-label">Times each day</span>
        <div className="row wrap" style={{ '--gap': '8px' }}>
          {form.times.map((t, i) => (
            <div key={i} className="row" style={{ '--gap': '4px' }}>
              <input
                type="time"
                className="input"
                style={{ width: 140 }}
                value={t}
                aria-label={`Time ${i + 1}`}
                onChange={(e) => setForm((f) => ({ ...f, times: f.times.map((x, j) => (j === i ? e.target.value : x)) }))}
              />
              {form.times.length > 1 && (
                <button type="button" className="btn ghost icon sm" aria-label={`Remove time ${i + 1}`} onClick={() => setForm((f) => ({ ...f, times: f.times.filter((_, j) => j !== i) }))}>
                  <X size={16} />
                </button>
              )}
            </div>
          ))}
          {form.times.length < 6 && (
            <button type="button" className="btn sm" onClick={() => setForm((f) => ({ ...f, times: [...f.times, '20:00'] }))}>
              <Plus size={16} /> Add time
            </button>
          )}
        </div>
        {fe.times && <div className="error">{fe.times}</div>}
      </div>
      <div className="grid cols-2">
        <Field label="Instructions" optional>
          {(p) => <input {...p} className="input" value={form.instructions} onChange={set('instructions')} placeholder="e.g. After food" />}
        </Field>
        <Field label="Stop after" optional hint="Leave empty for ongoing medicines">
          {(p) => <input {...p} className="input" type="date" value={form.endDate ?? ''} onChange={set('endDate')} />}
        </Field>
      </div>
      <FormError error={state.error && !Object.keys(fe).length ? state.error : null} />
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn primary" disabled={state.pending}>
          {state.pending && <span className="spinner" />} {initial ? 'Save changes' : 'Add medicine'}
        </button>
      </div>
    </form>
  );
}

function ReminderChannels() {
  const { user, setUser } = useAuth();
  const toast = useToast();
  const [channels, setChannels] = useState(user.profile?.reminder_channels ?? ['app']);
  const [saving, setSaving] = useState(false);
  const toggle = async (c) => {
    const next = channels.includes(c) ? channels.filter((x) => x !== c) : [...channels, c];
    if (!next.length) return;
    setChannels(next);
    setSaving(true);
    try {
      const { user: updated } = await api('/auth/me', { method: 'PATCH', body: { reminderChannels: next } });
      setUser(updated);
      toast('Reminder preferences saved');
    } catch (err) {
      setChannels(channels);
      toast('Could not save', { body: err.message, tone: 'danger' });
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="card">
      <div className="card-head">
        <h2>
          <BellRing size={18} style={{ verticalAlign: '-3px' }} /> How should we remind you?
        </h2>
        {saving && <span className="spinner" />}
      </div>
      <div className="choices">
        {CHANNELS.map(([k, label, Icon]) => (
          <label key={k} className="choice">
            <input type="checkbox" checked={channels.includes(k)} onChange={() => toggle(k)} />
            <span>
              <Icon size={17} /> {label}
            </span>
          </label>
        ))}
      </div>
      <p className="small muted" style={{ marginTop: 12 }}>
        Your family is told if a dose is still not marked as taken an hour after it was due.
      </p>
    </section>
  );
}

export default function Medicines() {
  useDocumentTitle('Medicines');
  const t = useT();
  const { q, isSelf, patient } = usePatient();
  const toast = useToast();
  const meds = useApi(q('/medications'));
  const adherence = useApi(q('/adherence', { days: 30 }));
  const [editing, setEditing] = useState(null);
  useSocketEvent('dose', () => {
    meds.reload();
    adherence.reload();
  });

  const remove = async (m) => {
    if (!window.confirm(`Stop ${m.name}? Reminders for it will end.`)) return;
    try {
      await api(`/medications/${m.id}`, { method: 'DELETE' });
      toast(`${m.name} removed`);
      meds.reload();
    } catch (err) {
      toast('Could not remove', { body: err.message, tone: 'danger' });
    }
  };

  return (
    <div className="stack" style={{ '--gap': '24px' }}>
      <PageHead
        eyebrow="Medicines"
        title={isSelf ? t('Your medicines') : `${patient?.name?.split(' ')[0]}’s medicines`}
        actions={
          <button type="button" className="btn primary" onClick={() => setEditing('new')}>
            <Plus size={18} /> {t('Add medicine')}
          </button>
        }
      />

      <div className="grid cols-2" style={{ alignItems: 'start' }}>
        <section className="card">
          <div className="card-head">
            <h2>{t('Today')}</h2>
          </div>
          <Async state={meds} rows={2}>
            {({ today }) => (
              <DoseList
                doses={today}
                readOnly={false}
                onChange={(u) => {
                  meds.setData((d) => ({ ...d, today: d.today.map((x) => (x.id === u.id ? { ...x, ...u } : x)) }));
                  adherence.reload();
                }}
              />
            )}
          </Async>
        </section>

        <section className="card">
          <div className="card-head">
            <h2>{t('Last 30 days')}</h2>
            {adherence.data?.rate !== null && adherence.data && <span className="badge brand">{adherence.data.rate}% taken</span>}
          </div>
          {adherence.data?.days.length ? (
            <BarChart
              ariaLabel="Doses taken and missed per day"
              data={adherence.data.days.map((d) => ({ label: fmtDate(d.day).replace(' ', ' '), values: { taken: d.taken, missed: d.due - d.taken } }))}
              keys={[
                { key: 'taken', label: 'Taken', color: 'var(--ok)' },
                { key: 'missed', label: 'Missed / skipped', color: 'var(--danger)' },
              ]}
              height={200}
            />
          ) : (
            <p className="muted">Adherence appears here once doses start coming due.</p>
          )}
        </section>
      </div>

      <section className="card">
        <div className="card-head">
          <h2>{t('Schedule')}</h2>
        </div>
        <Async state={meds} rows={2}>
          {({ medications }) =>
            medications.length ? (
              <ul className="list">
                {medications.map((m) => (
                  <li key={m.id} className="row" style={{ '--gap': '14px' }}>
                    <div className="icon-tile accent">
                      <Pill size={20} />
                    </div>
                    <div className="grow">
                      <div className="strong">
                        {m.name} <span className="muted" style={{ fontWeight: 400 }}>· {m.dosage}</span>
                      </div>
                      <div className="small muted">
                        {m.times.join(' · ')}
                        {m.instructions ? ` · ${m.instructions}` : ''}
                        {m.end_date ? ` · until ${fmtDate(m.end_date)}` : ''}
                        {m.created_by_name ? ` · added by ${m.created_by_name}` : ''}
                      </div>
                    </div>
                    <button type="button" className="btn ghost icon sm" onClick={() => setEditing(m)} aria-label={`Edit ${m.name}`}>
                      <Pencil size={17} />
                    </button>
                    <button type="button" className="btn ghost icon sm" onClick={() => remove(m)} aria-label={`Remove ${m.name}`}>
                      <Trash2 size={17} />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty icon={Pill} title="No medicines yet">
                Add medicines and we will remind {isSelf ? 'you' : 'them'} at the right time.
              </Empty>
            )
          }
        </Async>
      </section>

      {isSelf && <ReminderChannels />}

      <Dialog open={Boolean(editing)} onClose={() => setEditing(null)} title={editing === 'new' ? 'Add medicine' : `Edit ${editing?.name ?? ''}`}>
        {editing && (
          <MedicationForm
            initial={editing === 'new' ? null : editing}
            onCancel={() => setEditing(null)}
            onSaved={() => {
              setEditing(null);
              meds.reload();
              toast('Medicine schedule saved');
            }}
          />
        )}
      </Dialog>
    </div>
  );
}
