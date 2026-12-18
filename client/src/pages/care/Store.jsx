import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileCheck2, Minus, Package, Plus, ShoppingCart, Trash2, Upload } from 'lucide-react';
import { usePatient } from '../../context/PatientContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../lib/api.js';
import { fmtDateTime, inr } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { Async, Badge, Dialog, Empty, FormError, PageHead, StatusBadge } from '../../components/ui.jsx';
import { UploadForm } from './Records.jsx';
import PayButton from '../../components/PayButton.jsx';

const FREE_DELIVERY_ABOVE = 499;
const DELIVERY_FEE = 40;

function Orders() {
  const { q } = usePatient();
  const toast = useToast();
  const orders = useApi(q('/orders'));
  const cancel = async (o) => {
    if (!window.confirm(`Cancel order ${o.reference}?`)) return;
    try {
      await api(`/orders/${o.id}/cancel`, { method: 'POST' });
      orders.reload();
      toast('Order cancelled');
    } catch (err) {
      toast('Could not cancel', { body: err.message, tone: 'danger' });
    }
  };
  return (
    <Async state={orders}>
      {({ orders: list }) =>
        list.length ? (
          <div className="stack" style={{ '--gap': '12px' }}>
            {list.map((o) => (
              <div key={o.id} className="card tight">
                <div className="row wrap between">
                  <div>
                    <div className="strong">Order {o.reference}</div>
                    <div className="small muted">
                      {fmtDateTime(o.created_at)}
                      {o.partner_name ? ` · fulfilled by ${o.partner_name}` : ''}
                    </div>
                  </div>
                  <div className="row" style={{ '--gap': '10px' }}>
                    <StatusBadge kind="order" value={o.status} />
                    {o.payment_status === 'paid' && <Badge tone="ok">Paid</Badge>}
                    <span className="strong">{inr(o.total)}</span>
                  </div>
                </div>
                <ul className="small" style={{ margin: '10px 0 0', paddingLeft: 18 }}>
                  {o.items.map((i) => (
                    <li key={i.productId}>
                      {i.quantity} × {i.name} {i.rental ? '(rental, per month)' : ''} — {inr(i.lineTotal)}
                    </li>
                  ))}
                </ul>
                <div className="row wrap" style={{ '--gap': '8px', marginTop: 8 }}>
                  {o.status !== 'cancelled' && o.payment_status !== 'paid' && <PayButton kind="order" id={o.id} className="btn sm primary" label={`Pay ${inr(o.total)} online`} onPaid={orders.reload} />}
                  {o.status === 'placed' && (
                    <button type="button" className="btn ghost sm" onClick={() => cancel(o)}>
                      Cancel order
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="card">
            <Empty icon={Package} title="No orders yet">
              Medicines and equipment you order appear here with live status.
            </Empty>
          </div>
        )
      }
    </Async>
  );
}

export default function Store() {
  useDocumentTitle('Pharmacy & equipment');
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'medicine';
  const { q, body, isSelf } = usePatient();
  const toast = useToast();
  const catalog = useApi('/catalog/products');
  const records = useApi(q('/records'));
  const [cart, setCart] = useState({});
  const [rxId, setRxId] = useState('');
  const [uploading, setUploading] = useState(false);
  const [state, setState] = useState({ pending: false, error: null });

  const products = catalog.data?.products ?? [];
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const lines = Object.entries(cart)
    .filter(([, n]) => n > 0)
    .map(([id, n]) => ({ product: byId.get(id), quantity: n }))
    .filter((l) => l.product);
  const subtotal = lines.reduce((s, l) => s + l.product.price * l.quantity, 0);
  const delivery = subtotal === 0 || subtotal >= FREE_DELIVERY_ABOVE ? 0 : DELIVERY_FEE;
  const needsRx = lines.some((l) => l.product.rx_required);
  const prescriptions = (records.data?.documents ?? []).filter((d) => d.kind === 'prescription');

  const setQty = (id, n) => setCart((c) => ({ ...c, [id]: Math.max(0, Math.min(20, n)) }));

  const place = async () => {
    setState({ pending: true, error: null });
    try {
      const placed = await api('/orders', {
        method: 'POST',
        body: body({ items: lines.map((l) => ({ productId: l.product.id, quantity: l.quantity })), prescriptionDocumentId: rxId || undefined }),
      });
      const { order } = placed;
      setCart({});
      setRxId('');
      catalog.reload();
      toast(placed.orders.length > 1 ? `${placed.orders.length} orders placed` : `Order ${order.reference} placed`, {
        body: placed.orders.length > 1 ? 'Medicines and equipment come from different partners. Track both under My orders.' : `${inr(order.total)} · pay online or on delivery`,
      });
      setParams({ tab: 'orders' });
      setState({ pending: false, error: null });
    } catch (error) {
      setState({ pending: false, error });
    }
  };

  return (
    <div className="stack" style={{ '--gap': '20px' }}>
      <PageHead eyebrow="Medicine delivery" title="Pharmacy & equipment" lede={`Delivered to ${isSelf ? 'your' : 'their'} door. Free delivery above ${inr(FREE_DELIVERY_ABOVE)}. Prescription medicines need a valid prescription.`} />
      <div className="tabs" role="tablist" style={{ width: 'fit-content', maxWidth: '100%' }}>
        {[
          ['medicine', 'Medicines'],
          ['equipment', 'Equipment & rentals'],
          ['orders', 'My orders'],
        ].map(([k, l]) => (
          <button key={k} type="button" role="tab" className="tab" aria-selected={tab === k} onClick={() => setParams({ tab: k })}>
            {l}
          </button>
        ))}
      </div>

      {tab === 'orders' ? (
        <Orders />
      ) : (
        <div className="book-layout">
          <Async state={catalog}>
            {() => (
              <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', '--gap': '12px', alignContent: 'start' }}>
                {products
                  .filter((p) => p.category === tab)
                  .map((p) => {
                    const qty = cart[p.id] ?? 0;
                    return (
                      <div key={p.id} className="card tight stack" style={{ '--gap': '8px' }}>
                        <div className="row wrap" style={{ '--gap': '6px' }}>
                          {p.rx_required && <Badge tone="accent">Rx required</Badge>}
                          {p.rental && <Badge tone="info">Rental</Badge>}
                          {p.stock <= 0 && <Badge tone="danger">Out of stock</Badge>}
                        </div>
                        <div className="strong">{p.name}</div>
                        <div className="small muted grow">{p.description}</div>
                        <div className="row between">
                          <span className="strong">
                            {inr(p.price)}
                            <span className="small muted" style={{ fontWeight: 400 }}> / {p.unit}</span>
                          </span>
                          {qty === 0 ? (
                            <button type="button" className="btn sm" disabled={p.stock <= 0} onClick={() => setQty(p.id, 1)}>
                              <Plus size={16} /> Add
                            </button>
                          ) : (
                            <div className="row" style={{ '--gap': '4px' }}>
                              <button type="button" className="btn icon sm" onClick={() => setQty(p.id, qty - 1)} aria-label={`One less ${p.name}`}>
                                <Minus size={16} />
                              </button>
                              <span className="strong num" style={{ minWidth: 22, textAlign: 'center' }} aria-live="polite">
                                {qty}
                              </span>
                              <button type="button" className="btn icon sm" disabled={qty >= p.stock} onClick={() => setQty(p.id, qty + 1)} aria-label={`One more ${p.name}`}>
                                <Plus size={16} />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </Async>

          <aside className="book-summary">
            <div className="card stack" style={{ '--gap': '14px' }}>
              <h2 className="row" style={{ fontFamily: 'var(--font-body)', fontSize: '1.05rem', '--gap': '8px' }}>
                <ShoppingCart size={18} /> Cart
              </h2>
              {lines.length === 0 ? (
                <p className="muted small">Your cart is empty.</p>
              ) : (
                <ul className="list">
                  {lines.map((l) => (
                    <li key={l.product.id} className="row" style={{ '--gap': '8px' }}>
                      <div className="grow small">
                        <div className="strong">{l.product.name}</div>
                        <div className="muted">
                          {l.quantity} × {inr(l.product.price)}
                        </div>
                      </div>
                      <span className="small strong">{inr(l.product.price * l.quantity)}</span>
                      <button type="button" className="btn ghost icon sm" onClick={() => setQty(l.product.id, 0)} aria-label={`Remove ${l.product.name}`}>
                        <Trash2 size={15} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {needsRx && (
                <div className="field">
                  <label htmlFor="rx">Prescription</label>
                  {prescriptions.length ? (
                    <select id="rx" className="select" value={rxId} onChange={(e) => setRxId(e.target.value)}>
                      <option value="">Choose an uploaded prescription</option>
                      {prescriptions.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.title}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="small muted">No prescriptions uploaded yet.</p>
                  )}
                  <button type="button" className="btn sm" style={{ alignSelf: 'flex-start' }} onClick={() => setUploading(true)}>
                    <Upload size={15} /> Upload prescription
                  </button>
                </div>
              )}
              <hr className="divider" style={{ margin: 0 }} />
              <dl className="kv small">
                <dt>Subtotal</dt>
                <dd>{inr(subtotal)}</dd>
                <dt>Delivery</dt>
                <dd>{delivery ? inr(delivery) : 'Free'}</dd>
              </dl>
              <div className="row between">
                <span className="strong">Total</span>
                <span className="display" style={{ fontSize: '1.5rem' }}>
                  {inr(subtotal + delivery)}
                </span>
              </div>
              <FormError error={state.error} />
              <button type="button" className="btn primary lg block" disabled={!lines.length || state.pending || (needsRx && !rxId)} onClick={place}>
                {state.pending ? <span className="spinner" /> : <FileCheck2 size={18} />} Place order
              </button>
              <p className="tiny muted">Pay online after placing the order, or by UPI or cash on delivery.</p>
            </div>
          </aside>
        </div>
      )}

      <Dialog open={uploading} onClose={() => setUploading(false)} title="Upload prescription">
        {uploading && (
          <UploadForm
            defaultKind="prescription"
            onCancel={() => setUploading(false)}
            onDone={(doc) => {
              setUploading(false);
              records.reload();
              setRxId(doc.id);
              toast('Prescription uploaded');
            }}
          />
        )}
      </Dialog>
    </div>
  );
}
