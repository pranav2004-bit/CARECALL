import { useEffect, useState } from 'react';
import { CreditCard } from 'lucide-react';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';

let configPromise = null;
/** Whether online payment is switched on for this deployment (asked once per page load). */
function paymentsEnabled() {
  configPromise ??= api('/payments/config').then((c) => c.enabled).catch(() => false);
  return configPromise;
}

let scriptPromise = null;
function loadCheckout() {
  scriptPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => resolve(window.Razorpay);
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error('Could not load the payment window. Check your connection and try again.'));
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

/**
 * "Pay online" for a visit, plan or store order through Razorpay Checkout (UPI, cards,
 * net banking). Renders nothing when online payment is not configured, so pages fall back to
 * their "pay by UPI or cash" wording.
 */
export default function PayButton({ kind, id, label = 'Pay online', onPaid, className = 'btn primary' }) {
  const toast = useToast();
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    paymentsEnabled().then((on) => alive && setEnabled(on));
    return () => {
      alive = false;
    };
  }, []);

  if (!enabled) return null;

  const pay = async () => {
    setBusy(true);
    try {
      const [Razorpay, checkout] = await Promise.all([loadCheckout(), api('/payments/checkout', { method: 'POST', body: { kind, id } })]);
      const rzp = new Razorpay({
        key: checkout.keyId,
        order_id: checkout.orderId,
        amount: checkout.amount,
        currency: checkout.currency,
        name: 'CareCall',
        description: checkout.description,
        prefill: checkout.prefill,
        theme: { color: '#1d4f45' },
        handler: async (resp) => {
          try {
            await api('/payments/verify', { method: 'POST', body: resp });
            toast('Payment received', { body: 'Thank you — a receipt has been sent to your notifications.' });
            onPaid?.();
          } catch (err) {
            toast('Payment not confirmed', { body: err.message, tone: 'danger' });
          }
        },
        modal: { ondismiss: () => setBusy(false) },
      });
      rzp.on('payment.failed', (r) => toast('Payment failed', { body: r?.error?.description ?? 'Please try another method.', tone: 'danger' }));
      rzp.open();
    } catch (err) {
      toast('Could not start payment', { body: err.message, tone: 'danger' });
      setBusy(false);
    }
  };

  return (
    <button type="button" className={className} onClick={pay} disabled={busy}>
      {busy ? <span className="spinner" /> : <CreditCard size={18} />} {label}
    </button>
  );
}
