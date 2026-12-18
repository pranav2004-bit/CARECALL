import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Camera, Copy, Cpu, Plus, Trash2, TrendingDown, TrendingUp, Watch } from 'lucide-react';
import { usePatient } from '../../context/PatientContext.jsx';
import { useSocketEvent } from '../../context/SocketContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../lib/api.js';
import { fmtDateTime, timeAgo } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { LineChart } from '../../components/charts.jsx';
import { RISK_DISCLAIMER, RiskCards } from '../../components/care.jsx';
import { Async, Badge, Dialog, Empty, Field, FormError, LoadingBlock, PageHead } from '../../components/ui.jsx';
import { IcuBanner } from '../../components/icu.jsx';
import VoiceCheckin from '../../components/VoiceCheckin.jsx';

const STATUS = {
  stable: { label: 'Stable', tone: 'ok' },
  unusual_for_patient: { label: 'Unusual for them', tone: 'warn' },
  out_of_range: { label: 'Outside healthy range', tone: 'danger' },
  no_data: { label: 'No data', tone: '' },
};

export function ReadingForm({ onSaved, onCancel, patientId }) {
  const { body } = usePatient();
  const [v, setV] = useState({ systolic: '', diastolic: '', heartRate: '', spo2: '', glucose: '', temperature: '', sleepHours: '' });
  const [state, setState] = useState({ pending: false, error: null });
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }));
  const fe = state.error?.fieldErrors ?? {};

  const submit = async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== '').map(([k, x]) => [k, k === 'temperature' || k === 'sleepHours' ? Number(x) : Math.round(Number(x))]));
    setState({ pending: true, error: null });
    try {
      const res = await api('/vitals', { method: 'POST', body: patientId ? { ...payload, patientId } : body(payload) });
      onSaved(res);
    } catch (error) {
      setState({ pending: false, error });
    }
  };

  const num = (k, label, unit, attrs = {}) => (
    <Field label={label} error={fe[k]} optional>
      {(p) => (
        <div style={{ position: 'relative' }}>
          <input {...p} className="input" type="number" inputMode="decimal" value={v[k]} onChange={set(k)} style={{ paddingRight: 64 }} {...attrs} />
          <span className="small muted" style={{ position: 'absolute', right: 14, top: 13 }}>
            {unit}
          </span>
        </div>
      )}
    </Field>
  );

  return (
    <form className="stack" onSubmit={submit} noValidate>
      <div className="grid cols-2">
        {num('systolic', 'BP — upper (systolic)', 'mmHg', { min: 50, max: 260 })}
        {num('diastolic', 'BP — lower (diastolic)', 'mmHg', { min: 30, max: 160 })}
        {num('heartRate', 'Heart rate', 'bpm', { min: 20, max: 250 })}
        {num('spo2', 'Oxygen (SpO₂)', '%', { min: 50, max: 100 })}
        {num('glucose', 'Blood sugar', 'mg/dL', { min: 20, max: 700 })}
        {num('temperature', 'Temperature', '°C', { min: 30, max: 45, step: 0.1 })}
        {num('sleepHours', 'Sleep last night', 'hrs', { min: 0, max: 24, step: 0.5 })}
      </div>
      <FormError error={state.error && !Object.keys(fe).length ? state.error : state.error ? { message: state.error.details?.[0]?.message ?? state.error.message } : null} />
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn primary" disabled={state.pending}>
          {state.pending && <span className="spinner" />} Save reading
        </button>
      </div>
    </form>
  );
}

function TwinPanel({ metric }) {
  if (!metric.baseline) {
    return <p className="muted">Not enough readings yet to model a personal baseline.</p>;
  }
  const trendUp = metric.projection?.slopePerDay > 0;
  return (
    <dl className="kv">
      <dt>Latest</dt>
      <dd>
        {metric.latest.value} {metric.unit} <span className="muted" style={{ fontWeight: 400 }}>· {timeAgo(metric.latest.at)}</span>
      </dd>
      <dt>Their usual</dt>
      <dd>
        {metric.baseline.median} {metric.unit} <span className="muted" style={{ fontWeight: 400 }}>(typically {metric.baseline.low}–{metric.baseline.high})</span>
      </dd>
      <dt>Healthy range</dt>
      <dd>
        {metric.normalRange[0]}–{metric.normalRange[1]} {metric.unit}
      </dd>
      <dt>Status</dt>
      <dd>
        <Badge tone={STATUS[metric.status].tone} dot>
          {STATUS[metric.status].label}
        </Badge>
      </dd>
      {metric.projection && (
        <>
          <dt>30-day outlook</dt>
          <dd>
            <span className="row" style={{ '--gap': '6px' }}>
              {trendUp ? <TrendingUp size={17} color="var(--accent)" /> : <TrendingDown size={17} color="var(--info)" />}
              ~{metric.projection.projected30d} {metric.unit} if the trend continues ({metric.projection.slopePerDay > 0 ? '+' : ''}
              {metric.projection.slopePerDay}/day)
            </span>
            {metric.projection.crossesNormalRange && <div className="small" style={{ color: 'var(--danger)' }}>Projected to leave the healthy range — worth discussing with the doctor.</div>}
          </dd>
        </>
      )}
    </dl>
  );
}

function Devices() {
  const { q, body } = usePatient();
  const toast = useToast();
  const list = useApi(q('/devices'));
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState('wearable');
  const [created, setCreated] = useState(null);
  const [error, setError] = useState(null);

  const add = async (e) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await api('/devices', { method: 'POST', body: body({ name, kind }) });
      setCreated(res);
      setName('');
      list.reload();
    } catch (err) {
      setError(err);
    }
  };
  const revoke = async (d) => {
    if (!window.confirm(`Disconnect ${d.name}? It will stop sending readings.`)) return;
    await api(`/devices/${d.id}`, { method: 'DELETE' });
    list.reload();
    toast(`${d.name} disconnected`);
  };
  const endpoint = `${window.location.origin}/api/ingest/vitals`;

  return (
    <section className="card">
      <div className="card-head">
        <h2>
          <Watch size={18} style={{ verticalAlign: '-3px' }} /> Connected devices
        </h2>
        <button type="button" className="btn sm" onClick={() => setAdding(true)}>
          <Plus size={16} /> Connect device
        </button>
      </div>
      <Async state={list} rows={1}>
        {({ devices }) =>
          devices.length ? (
            <ul className="list">
              {devices.map((d) => (
                <li key={d.id} className="row" style={{ '--gap': '12px' }}>
                  <div className="icon-tile info">
                    <Cpu size={20} />
                  </div>
                  <div className="grow">
                    <div className="strong">{d.name}</div>
                    <div className="small muted">
                      Key {d.key_prefix}… · {d.last_seen_at ? `last reading ${timeAgo(d.last_seen_at)}` : 'no readings yet'}
                    </div>
                  </div>
                  <button type="button" className="btn ghost icon sm" onClick={() => revoke(d)} aria-label={`Disconnect ${d.name}`}>
                    <Trash2 size={17} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No wearables connected. Readings can also be added by hand or by a visiting caregiver.</p>
          )
        }
      </Async>

      <Dialog
        open={adding}
        onClose={() => {
          setAdding(false);
          setCreated(null);
        }}
        title={created ? 'Device connected' : 'Connect a device'}
        wide
      >
        {!created ? (
          <form className="stack" onSubmit={add}>
            <p className="muted">Wearables, BP monitors and fall sensors send readings to CareCall using a private device key.</p>
            <div className="grid cols-2">
              <Field label="Device name">{(p) => <input {...p} className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Wristband" required minLength={2} />}</Field>
              <Field label="Type">
                {(p) => (
                  <select {...p} className="select" value={kind} onChange={(e) => setKind(e.target.value)}>
                    <option value="wearable">Wearable (heart rate, SpO₂, sleep)</option>
                    <option value="bp_monitor">BP monitor</option>
                    <option value="glucometer">Glucometer</option>
                    <option value="pulse_oximeter">Pulse oximeter</option>
                    <option value="fall_sensor">Fall sensor</option>
                    <option value="camera">Room camera (fall detection)</option>
                  </select>
                )}
              </Field>
            </div>
            <FormError error={error} />
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button className="btn primary" disabled={name.trim().length < 2}>
                Create device key
              </button>
            </div>
          </form>
        ) : (
          <div className="stack">
            <div className="callout warn small">Copy this key now — for security it is shown only once.</div>
            <div className="field">
              <span className="field-label">Device key</span>
              <div className="row" style={{ '--gap': '8px' }}>
                <code className="input grow" style={{ overflowWrap: 'anywhere', minHeight: 'auto' }}>
                  {created.apiKey}
                </code>
                <button
                  type="button"
                  className="btn icon"
                  aria-label="Copy key"
                  onClick={() => navigator.clipboard?.writeText(created.apiKey).then(() => toast('Key copied'))}
                >
                  <Copy size={18} />
                </button>
              </div>
            </div>
            <div className="field">
              <span className="field-label">The device (or an IoT bridge) sends readings like this</span>
              <pre className="code-block">{`POST ${endpoint}
X-Device-Key: ${created.apiKey.slice(0, 12)}…
Content-Type: application/json

{ "heartRate": 78, "spo2": 97, "systolic": 128, "diastolic": 82, "fallDetected": false }`}</pre>
              <span className="hint">Developers can test with: npm run simulate:device -- --key &lt;device key&gt; (see README).</span>
            </div>
          </div>
        )}
      </Dialog>
    </section>
  );
}

export default function Health() {
  useDocumentTitle('Health monitor');
  const { q, isSelf, patient } = usePatient();
  const toast = useToast();
  const twin = useApi(q('/twin'));
  const vitals = useApi(q('/vitals', { days: 30 }));
  const [metricKey, setMetricKey] = useState('systolic');
  const [adding, setAdding] = useState(false);
  useSocketEvent('vitals', () => {
    twin.reload();
    vitals.reload();
  });

  const t = twin.data;
  const metric = t?.metrics.find((m) => m.key === metricKey);
  const series =
    metricKey === 'systolic' && t
      ? [
          { label: 'Systolic', points: t.metrics.find((m) => m.key === 'systolic').series },
          { label: 'Diastolic', points: t.metrics.find((m) => m.key === 'diastolic').series, color: 'var(--chart-4)' },
        ]
      : metric
        ? [{ label: metric.label, points: metric.series }]
        : [];

  return (
    <div className="stack" style={{ '--gap': '24px' }}>
      <PageHead
        eyebrow="Health monitor"
        title={isSelf ? 'Your health, day by day' : `${patient?.name?.split(' ')[0]}’s health`}
        lede="Readings from wearables, visits and home checks, compared with a healthy range and with their own usual pattern."
        actions={
          <button type="button" className="btn primary" onClick={() => setAdding(true)}>
            <Plus size={18} /> Add reading
          </button>
        }
      />

      <IcuBanner path={q('/icu')} />

      {!t ? (
        <LoadingBlock />
      ) : (
        <>
          <div className="tabs" role="tablist" aria-label="Vital sign" style={{ width: 'fit-content', maxWidth: '100%' }}>
            {t.metrics
              .filter((m) => m.key !== 'diastolic')
              .map((m) => (
                <button key={m.key} type="button" role="tab" className="tab" aria-selected={metricKey === m.key} onClick={() => setMetricKey(m.key)}>
                  {m.key === 'systolic' ? 'Blood pressure' : m.label}
                  {m.status === 'out_of_range' && <span className="badge danger" style={{ padding: '0 6px' }}>!</span>}
                </button>
              ))}
          </div>
          <div className="health-grid">
            <section className="card">
              <div className="card-head">
                <h2>{metricKey === 'systolic' ? 'Blood pressure' : metric.label} · 30 days</h2>
                <span className="sub">{metric.readings} readings</span>
              </div>
              <LineChart ariaLabel={`${metric.label} over the last 30 days`} series={series} band={metric.normalRange} unit={metric.unit} height={240} />
            </section>
            <section className="card">
              <div className="card-head">
                <h2>Digital health twin</h2>
              </div>
              <TwinPanel metric={metric} />
              <p className="tiny muted" style={{ marginTop: 14 }}>
                The twin learns {isSelf ? 'your' : 'their'} personal baseline from the last 30 days, so a reading can be flagged as unusual even inside the general healthy range.
              </p>
            </section>
          </div>

          <section>
            <div className="row between wrap" style={{ marginBottom: 12 }}>
              <h2>Predictive risk indicators</h2>
              {t.adherenceRate !== null && <Badge tone="brand">Medicine adherence {t.adherenceRate}% (14 days)</Badge>}
            </div>
            <RiskCards risks={t.risks} />
            <p className="tiny muted" style={{ marginTop: 10 }}>
              {RISK_DISCLAIMER}
            </p>
          </section>
        </>
      )}

      <section className="card row wrap between" style={{ '--gap': '14px' }}>
        <div className="row top" style={{ '--gap': '12px' }}>
          <div className="icon-tile accent">
            <Camera size={22} />
          </div>
          <div>
            <div className="strong">Camera fall detection</div>
            <div className="small muted">Turn a spare phone, tablet or laptop into a room monitor. Video stays on that device.</div>
          </div>
        </div>
        <Link to="/monitor" className="btn">
          Open room monitor
        </Link>
      </section>

      <VoiceCheckin />

      <div className="grid cols-2" style={{ alignItems: 'start' }}>
        <Devices />
        <section className="card flush">
          <div className="card-head" style={{ padding: '20px 24px 0' }}>
            <h2>Recent readings</h2>
          </div>
          <Async state={vitals} rows={3}>
            {({ vitals: rows }) =>
              rows.length ? (
                <div className="table-wrap" style={{ maxHeight: 420, overflowY: 'auto' }}>
                  <table className="table">
                    <thead>
                      <tr>
                        <th>When</th>
                        <th>BP</th>
                        <th>HR</th>
                        <th>SpO₂</th>
                        <th>Sugar</th>
                        <th>Source</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.slice(0, 40).map((r) => (
                        <tr key={r.id}>
                          <td className="nowrap small">{fmtDateTime(r.recorded_at)}</td>
                          <td className="num">{r.systolic ? `${r.systolic}/${r.diastolic}` : '—'}</td>
                          <td className="num">{r.heart_rate ?? '—'}</td>
                          <td className="num">{r.spo2 ?? '—'}</td>
                          <td className="num">{r.glucose ?? '—'}</td>
                          <td className="small muted">
                            {r.fall_detected ? <Badge tone="danger">Fall</Badge> : r.device_name ?? r.recorded_by_name ?? r.source}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <Empty title="No readings yet">Add a reading or connect a device.</Empty>
              )
            }
          </Async>
        </section>
      </div>

      <Dialog open={adding} onClose={() => setAdding(false)} title="Add a reading" wide>
        {adding && (
          <ReadingForm
            onCancel={() => setAdding(false)}
            onSaved={(res) => {
              setAdding(false);
              twin.reload();
              vitals.reload();
              if (res.alerts.length) toast(`${res.alerts[0].title}`, { body: 'Family and care team have been alerted.', tone: 'danger' });
              else toast('Reading saved');
            }}
          />
        )}
      </Dialog>
    </div>
  );
}
