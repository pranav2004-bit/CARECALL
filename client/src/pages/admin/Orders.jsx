import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../lib/api.js';
import { fmtDateTime, inr } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import MarkPaid from '../../components/MarkPaid.jsx';
import { Async, Badge, Empty, PageHead, StatusBadge } from '../../components/ui.jsx';

const NEXT = {
  placed: [['confirmed', 'Confirm'], ['cancelled', 'Cancel']],
  confirmed: [['out_for_delivery', 'Out for delivery'], ['cancelled', 'Cancel']],
  out_for_delivery: [['delivered', 'Mark delivered']],
};

export default function Orders() {
  useDocumentTitle('Orders');
  const toast = useToast();
  const state = useApi('/orders');
  const move = async (o, status) => {
    try {
      await api(`/orders/${o.id}/status`, { method: 'POST', body: { status } });
      toast(`Order ${o.reference} updated`);
      state.reload();
    } catch (err) {
      toast('Could not update', { body: err.message, tone: 'danger' });
    }
  };
  const markPaid = async (o, method) => {
    try {
      await api(`/orders/${o.id}/mark-paid`, { method: 'POST', body: { method } });
      toast(`Order ${o.reference} marked as paid`);
      state.reload();
    } catch (err) {
      toast('Could not record the payment', { body: err.message, tone: 'danger' });
    }
  };
  return (
    <div className="stack" style={{ '--gap': '20px' }}>
      <PageHead eyebrow="Medicine delivery" title="Orders" lede="Pharmacy and equipment orders from patients and families. The patient and family are notified at every step." />
      <Async state={state}>
        {({ orders }) =>
          orders.length ? (
            <div className="card flush">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th>Patient</th>
                      <th>Items</th>
                      <th className="right">Total</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map((o) => (
                      <tr key={o.id}>
                        <td className="nowrap">
                          <div className="strong">{o.reference}</div>
                          <div className="tiny muted">{fmtDateTime(o.created_at)}</div>
                        </td>
                        <td>
                          {o.patient_name}
                          <div className="tiny muted">{o.address}</div>
                        </td>
                        <td className="small">
                          {o.items.map((i) => (
                            <div key={i.productId}>
                              {i.quantity} × {i.name} {i.rxRequired && <Badge tone="accent">Rx</Badge>}
                            </div>
                          ))}
                          {o.prescription_document_id && (
                            <a href={`/api/documents/${o.prescription_document_id}/file`} target="_blank" rel="noreferrer" className="tiny">
                              View prescription
                            </a>
                          )}
                        </td>
                        <td className="right num">
                          {inr(o.total)}
                          <div className="tiny muted">{o.payment_status === 'paid' ? 'paid' : 'due'}</div>
                        </td>
                        <td>
                          <StatusBadge kind="order" value={o.status} />
                        </td>
                        <td className="right">
                          <div className="row" style={{ '--gap': '6px', justifyContent: 'flex-end' }}>
                            {(NEXT[o.status] ?? []).map(([s, label]) => (
                              <button key={s} type="button" className={`btn sm ${s === 'cancelled' ? 'ghost' : ''}`} onClick={() => move(o, s)}>
                                {label}
                              </button>
                            ))}
                            {o.payment_status !== 'paid' && o.status !== 'cancelled' && <MarkPaid onPaid={(method) => markPaid(o, method)} />}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="card">
              <Empty title="No orders yet" />
            </div>
          )
        }
      </Async>
    </div>
  );
}
