import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Wand2 } from 'lucide-react';
import { useSocketEvent } from '../../context/SocketContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../lib/api.js';
import { fmtDateTime, inr, PRO_KIND } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import MarkPaid from '../../components/MarkPaid.jsx';
import { Async, Badge, Dialog, Empty, FormError, PageHead, StatusBadge } from '../../components/ui.jsx';

const FILTERS = [
  ['active', 'Active'],
  ['requested', 'Unassigned'],
  ['completed', 'Completed'],
  ['cancelled', 'Cancelled'],
  ['all', 'All'],
];

function AssignDialog({ booking, onClose, onDone }) {
  const pros = useApi('/admin/professionals');
  const [state, setState] = useState({ pending: null, error: null });
  const candidates = (pros.data?.professionals ?? []).filter((p) => p.kind === booking.service_kind && p.verified);
  const assign = async (professionalId) => {
    setState({ pending: professionalId ?? 'auto', error: null });
    try {
      const res = await api(`/bookings/${booking.id}/reassign`, { method: 'POST', body: professionalId ? { professionalId } : {} });
      if (!res.assigned) throw new Error('No available professional was found nearby. Pick one manually.');
      onDone(res.booking);
    } catch (error) {
      setState({ pending: null, error });
    }
  };
  return (
    <Dialog open onClose={onClose} title={`Assign ${booking.reference}`} wide>
      <div className="stack">
        <p className="muted">
          {booking.service_name} for {booking.patient_name}, {fmtDateTime(booking.scheduled_at)}.
        </p>
        <button type="button" className="btn soft" style={{ alignSelf: 'flex-start' }} onClick={() => assign(null)} disabled={Boolean(state.pending)}>
          {state.pending === 'auto' ? <span className="spinner" /> : <Wand2 size={17} />} Auto-match nearest available
        </button>
        <FormError error={state.error} />
        <div className="small muted strong">Or choose a {PRO_KIND[booking.service_kind]?.toLowerCase()}</div>
        <ul className="list">
          {candidates.map((p) => (
            <li key={p.user_id} className="row" style={{ '--gap': '10px' }}>
              <div className="grow">
                <div className="strong">{p.name}</div>
                <div className="small muted">
                  {p.city} · {p.specialization ?? PRO_KIND[p.kind]} · {p.active_visits} active visit{p.active_visits === 1 ? '' : 's'}
                  {!p.available && ' · off duty'}
                </div>
              </div>
              <button type="button" className="btn sm" disabled={Boolean(state.pending) || booking.professional_id === p.user_id} onClick={() => assign(p.user_id)}>
                {state.pending === p.user_id && <span className="spinner" />} Assign
              </button>
            </li>
          ))}
          {pros.data && !candidates.length && <li className="muted">No verified professionals of this type.</li>}
        </ul>
      </div>
    </Dialog>
  );
}

export default function AdminBookings() {
  useDocumentTitle('Bookings');
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'active';
  const state = useApi(`/bookings?status=${status}&limit=200`);
  const [assigning, setAssigning] = useState(null);
  useSocketEvent('notification', (n) => n.kind === 'booking' && state.reload());

  const markPaid = async (b, method) => {
    try {
      await api(`/bookings/${b.id}/payment`, { method: 'POST', body: { method } });
      toast(`${b.reference} marked as paid`);
      state.reload();
    } catch (err) {
      toast('Could not record the payment', { body: err.message, tone: 'danger' });
    }
  };

  return (
    <div className="stack" style={{ '--gap': '20px' }}>
      <PageHead eyebrow="Operations" title="Bookings" />
      <div className="tabs" role="tablist" style={{ width: 'fit-content', maxWidth: '100%' }}>
        {FILTERS.map(([k, l]) => (
          <button key={k} type="button" role="tab" className="tab" aria-selected={status === k} onClick={() => setParams({ status: k })}>
            {l}
          </button>
        ))}
      </div>
      <Async state={state}>
        {({ bookings }) =>
          bookings.length ? (
            <div className="card flush">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>Patient</th>
                      <th>Service</th>
                      <th>Professional</th>
                      <th>Status</th>
                      <th className="right">Price</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {bookings.map((b) => (
                      <tr key={b.id}>
                        <td className="small nowrap">
                          {fmtDateTime(b.scheduled_at)}
                          <div className="tiny muted">{b.reference}</div>
                        </td>
                        <td>
                          {b.patient_name}
                          <div className="tiny muted">{b.patient_city}</div>
                        </td>
                        <td>
                          <Link to={`/bookings/${b.id}`}>{b.service_name}</Link>
                          <div className="row" style={{ '--gap': '4px' }}>
                            {b.mode === 'video' && <Badge tone="info">Video</Badge>}
                            {b.urgency !== 'routine' && <StatusBadge kind="urgency" value={b.urgency} />}
                          </div>
                        </td>
                        <td className="small">{b.professional_name ?? <span style={{ color: 'var(--danger)', fontWeight: 700 }}>Unassigned</span>}</td>
                        <td>
                          <StatusBadge kind="booking" value={b.status} />
                        </td>
                        <td className="right num small">
                          {b.covered_by_plan ? 'Plan' : inr(b.price)}
                          {!b.covered_by_plan && b.status === 'completed' && <div className="tiny muted">{b.payment_status}</div>}
                        </td>
                        <td className="right nowrap">
                          {['requested', 'assigned'].includes(b.status) && (
                            <button type="button" className={`btn sm ${b.status === 'requested' ? 'primary' : ''}`} onClick={() => setAssigning(b)}>
                              {b.status === 'requested' ? 'Assign' : 'Reassign'}
                            </button>
                          )}
                          {b.status === 'completed' && b.payment_status === 'due' && !b.covered_by_plan && (
                            <MarkPaid onPaid={(method) => markPaid(b, method)} />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="card">
              <Empty title="No bookings">Nothing matches this filter.</Empty>
            </div>
          )
        }
      </Async>
      {assigning && (
        <AssignDialog
          booking={assigning}
          onClose={() => setAssigning(null)}
          onDone={(b) => {
            setAssigning(null);
            toast(`Assigned to ${b.professional_name}`);
            state.reload();
          }}
        />
      )}
    </div>
  );
}
