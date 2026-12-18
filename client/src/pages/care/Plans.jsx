import { useState } from 'react';
import { Check, ShieldCheck } from 'lucide-react';
import { usePatient } from '../../context/PatientContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../lib/api.js';
import { CATEGORY, fmtDate, inr } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { Async, Badge, Dialog, FormError, Meter, PageHead } from '../../components/ui.jsx';
import PayButton from '../../components/PayButton.jsx';

export default function Plans() {
  useDocumentTitle('Care plans');
  const { q, body, isSelf, patient } = usePatient();
  const toast = useToast();
  const plans = useApi('/catalog/plans');
  const sub = useApi(q('/subscriptions'));
  const [choosing, setChoosing] = useState(null);
  const [state, setState] = useState({ pending: false, error: null });

  const current = sub.data?.current;

  const subscribe = async () => {
    setState({ pending: true, error: null });
    try {
      const res = await api('/subscriptions', { method: 'POST', body: body({ planCode: choosing.code }) });
      toast(`${res.plan.name} is active`, { body: res.careManager ? `Care manager: ${res.careManager.name}` : undefined });
      setChoosing(null);
      sub.reload();
      setState({ pending: false, error: null });
    } catch (error) {
      setState({ pending: false, error });
    }
  };

  const cancel = async () => {
    if (!window.confirm(`Cancel ${current.name}? Included visits stop at once.`)) return;
    await api(`/subscriptions/${current.subscription_id}/cancel`, { method: 'POST' });
    toast('Plan cancelled');
    sub.reload();
  };

  return (
    <div className="stack" style={{ '--gap': '24px' }}>
      <PageHead eyebrow="Elderly care packages" title="Care plans" lede={`Monthly plans that include visits and monitoring for ${isSelf ? 'you' : patient?.name}. Change or cancel any time.`} />

      <Async state={sub} rows={2}>
        {(d) =>
          d.current ? (
            <section className="card stack" style={{ '--gap': '16px' }}>
              <div className="row wrap between">
                <div className="row" style={{ '--gap': '12px' }}>
                  <div className="icon-tile">
                    <ShieldCheck size={22} />
                  </div>
                  <div>
                    <div className="small muted strong">Current plan</div>
                    <div className="strong" style={{ fontSize: '1.2rem' }}>
                      {d.current.name} · {inr(d.current.price_monthly)}/month
                    </div>
                  </div>
                </div>
                <div className="row wrap" style={{ '--gap': '8px' }}>
                  {d.current.sponsor_name ? (
                    <Badge tone="brand">Paid by {d.current.sponsor_name}</Badge>
                  ) : (
                    <Badge tone={d.current.payment_status === 'paid' ? 'ok' : 'warn'}>{d.current.payment_status === 'paid' ? 'Paid' : 'Payment due'}</Badge>
                  )}
                  <span className="small muted">Renews {fmtDate(d.current.renews_at, { year: 'numeric' })}</span>
                </div>
              </div>
              {Object.keys(d.current.allowances ?? {}).length > 0 && (
                <div className="grid cols-2">
                  {Object.entries(d.current.allowances).map(([cat, total]) => {
                    const used = d.usage[cat] ?? 0;
                    return (
                      <div key={cat}>
                        <div className="row between small" style={{ marginBottom: 6 }}>
                          <span className="strong">{CATEGORY[cat]} this month</span>
                          <span className="muted">
                            {used} of {total} used
                          </span>
                        </div>
                        <Meter value={used} max={total} tone={used >= total ? 'warn' : undefined} />
                      </div>
                    );
                  })}
                </div>
              )}
              {d.current.payment_status !== 'paid' && !d.current.sponsor_name && (
                <div className="row wrap" style={{ '--gap': '12px' }}>
                  <PayButton kind="subscription" id={d.current.subscription_id} label={`Pay ${inr(d.current.price_monthly)} online`} onPaid={sub.reload} />
                  <p className="small muted">You can also pay by UPI or cash to the care team before renewal.</p>
                </div>
              )}
              <button type="button" className="btn ghost sm" style={{ alignSelf: 'flex-start' }} onClick={cancel}>
                Cancel plan
              </button>
            </section>
          ) : (
            <div className="callout brand">
              <ShieldCheck size={20} />
              <div>No plan yet — {isSelf ? 'you pay' : 'they pay'} per visit. A plan includes regular visits and round-the-clock monitoring.</div>
            </div>
          )
        }
      </Async>

      <Async state={plans}>
        {({ plans: list }) => (
          <div className="grid cols-3">
            {list.map((p) => {
              const isCurrent = current?.code === p.code;
              return (
                <div key={p.code} className={`card plan ${isCurrent ? 'featured' : ''}`}>
                  <div className="row between">
                    <h3 style={{ fontSize: '1.2rem' }}>{p.name}</h3>
                    {isCurrent && <Badge tone="brand">Current</Badge>}
                  </div>
                  <p className="muted">{p.tagline}</p>
                  <div>
                    <span className="amount">{inr(p.price_monthly)}</span>
                    <span className="muted"> / month</span>
                  </div>
                  <ul>
                    {p.features.map((f) => (
                      <li key={f}>
                        <Check size={18} /> {f}
                      </li>
                    ))}
                  </ul>
                  <button type="button" className={`btn block ${isCurrent ? '' : 'primary'}`} style={{ marginTop: 'auto' }} disabled={isCurrent} onClick={() => setChoosing(p)}>
                    {isCurrent ? 'Your plan' : current ? `Switch to ${p.name}` : `Choose ${p.name}`}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </Async>

      {sub.data?.history?.length > 1 && (
        <section className="card">
          <div className="card-head">
            <h2>Plan history</h2>
          </div>
          <ul className="list small">
            {sub.data.history.map((h) => (
              <li key={h.id} className="row between">
                <span>
                  <strong>{h.name}</strong> · from {fmtDate(h.started_at, { year: 'numeric' })}
                  {h.cancelled_at ? ` to ${fmtDate(h.cancelled_at, { year: 'numeric' })}` : ''}
                </span>
                <Badge tone={h.status === 'active' ? 'ok' : ''}>{h.status}</Badge>
              </li>
            ))}
          </ul>
        </section>
      )}

      <Dialog
        open={Boolean(choosing)}
        onClose={() => setChoosing(null)}
        title={choosing ? `Start ${choosing.name}?` : ''}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setChoosing(null)}>
              Not now
            </button>
            <button type="button" className="btn primary" onClick={subscribe} disabled={state.pending}>
              {state.pending && <span className="spinner" />} Activate plan
            </button>
          </>
        }
      >
        {choosing && (
          <div className="stack">
            <p>
              {inr(choosing.price_monthly)} per month, starting today{current ? `. ${current.name} ends now` : ''}. Pay online, or by UPI or cash before the first renewal.
            </p>
            {choosing.includes_care_manager && <p className="small muted">A nurse from your area will be assigned as the dedicated care manager.</p>}
            <FormError error={state.error} />
          </div>
        )}
      </Dialog>
    </div>
  );
}
