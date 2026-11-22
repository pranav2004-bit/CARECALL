import { useEffect, useState } from 'react';
import { BellRing, BellOff } from 'lucide-react';
import { useToast } from '../context/ToastContext.jsx';
import { currentSubscription, disablePush, enablePush, pushSupport, sendTestPush } from '../lib/push.js';
import { Badge, FormError } from './ui.jsx';

const SUPPORT_TEXT = {
  'ios-needs-install': 'On iPhone, first tap Share → “Add to Home Screen”, open CareCall from the home screen, then turn alerts on here.',
  unsupported: 'This browser cannot show alerts. Use Chrome, Edge, Firefox or Safari.',
  insecure: 'Alerts need a secure (https) connection.',
  denied: 'Notifications are blocked for CareCall. Allow them in your browser’s site settings, then come back here.',
};

/** Free emergency and care alerts on this phone or computer (browser push). */
export default function DeviceAlerts() {
  const toast = useToast();
  const support = pushSupport();
  const [on, setOn] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    currentSubscription()
      .then((s) => setOn(Boolean(s)))
      .catch(() => setOn(false));
  }, []);

  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      if (on) {
        await disablePush();
        setOn(false);
        toast('Alerts turned off on this device');
      } else {
        await enablePush();
        setOn(true);
        const { delivered } = await sendTestPush();
        toast(delivered ? 'Alerts are on. A test alert was sent.' : 'Alerts are on for this device.');
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card stack">
      <div className="row wrap between">
        <h2 className="row" style={{ fontFamily: 'var(--font-body)', fontSize: '1.05rem', '--gap': '8px' }}>
          <BellRing size={18} /> Alerts on this device
        </h2>
        {on !== null && support === 'ok' && <Badge tone={on ? 'ok' : ''}>{on ? 'On' : 'Off'}</Badge>}
      </div>
      <p className="small muted" style={{ maxWidth: '62ch' }}>
        Get SOS, fall, vital-sign and visit alerts as phone notifications, even when CareCall is closed. Free, and works alongside SMS and email. Turn it on on every phone
        that should be alerted.
      </p>
      {support === 'ok' ? (
        <div>
          <button type="button" className={`btn ${on ? '' : 'primary'}`} onClick={toggle} disabled={busy || on === null}>
            {busy ? <span className="spinner" /> : on ? <BellOff size={18} /> : <BellRing size={18} />} {on ? 'Turn off on this device' : 'Turn on alerts'}
          </button>
        </div>
      ) : (
        <div className="callout small">{SUPPORT_TEXT[support]}</div>
      )}
      <FormError error={error} />
    </section>
  );
}
