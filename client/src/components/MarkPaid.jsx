import { useState } from 'react';

export const PAY_METHODS = [
  ['cash', 'Cash'],
  ['upi', 'UPI'],
  ['card', 'Card'],
  ['bank_transfer', 'Bank transfer'],
];

/**
 * Records money collected in person. Picking a method marks the item paid at once and
 * logs who recorded it and how, so the pilot can run without an online gateway.
 */
export default function MarkPaid({ onPaid, label = 'Mark paid…' }) {
  const [busy, setBusy] = useState(false);
  return (
    <select
      className="select"
      aria-label="Mark as paid by"
      value=""
      disabled={busy}
      style={{ minHeight: 36, width: 'auto', paddingTop: 4, paddingBottom: 4, fontSize: '0.9rem' }}
      onChange={async (e) => {
        const method = e.target.value;
        if (!method) return;
        setBusy(true);
        try {
          await onPaid(method);
        } finally {
          setBusy(false);
        }
      }}
    >
      <option value="">{busy ? 'Saving…' : label}</option>
      {PAY_METHODS.map(([v, l]) => (
        <option key={v} value={v}>
          Paid by {l}
        </option>
      ))}
    </select>
  );
}
