import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, MapPin, Phone, Siren } from 'lucide-react';
import { usePatient } from '../context/PatientContext.jsx';
import { api } from '../lib/api.js';
import { getPosition } from '../lib/hooks.js';
import { Dialog, FormError } from './ui.jsx';
import { useT } from '../lib/i18n.js';

/**
 * Panic button. Sends an SOS to family, care manager and the operations desk, with the
 * device location when the browser allows it. Always offers a direct call to 112.
 */
export default function SosDialog({ open, onClose }) {
  const { body, patient, isSelf } = usePatient();
  const t = useT();
  const [stage, setStage] = useState('confirm');
  const [error, setError] = useState(null);
  const [alert, setAlert] = useState(null);
  const [note, setNote] = useState('');

  const close = () => {
    onClose();
    setTimeout(() => {
      setStage('confirm');
      setError(null);
      setAlert(null);
      setNote('');
    }, 200);
  };

  const send = async () => {
    setStage('sending');
    setError(null);
    let coords = {};
    if (isSelf) {
      try {
        const p = await getPosition({ timeout: 6000 });
        coords = { lat: p.lat, lng: p.lng };
      } catch {
        /* home address on file is used instead */
      }
    }
    try {
      const res = await api('/alerts/sos', { method: 'POST', body: body({ ...coords, note: note || undefined }) });
      setAlert(res.alert);
      setStage('sent');
    } catch (err) {
      setError(err);
      setStage('confirm');
    }
  };

  return (
    <Dialog open={open} onClose={close} title={stage === 'sent' ? t('Help is on the way') : t('Send an SOS?')}>
      {stage !== 'sent' ? (
        <div className="stack">
          <p>
            {isSelf
              ? t('Your family, care manager and the CareCall emergency desk will be alerted immediately by app, SMS, WhatsApp and phone call.')
              : `${patient?.name ?? 'Your family member'}’s family, care manager and the CareCall emergency desk will be alerted immediately by app, SMS, WhatsApp and phone call.`}
          </p>
          <div className="field">
            <label htmlFor="sos-note">{t('What’s happening? (optional)')}</label>
            <input id="sos-note" className="input" value={note} maxLength={240} onChange={(e) => setNote(e.target.value)} placeholder={t('e.g. Fell in the bathroom, chest pain')} />
          </div>
          <FormError error={error} />
          <button type="button" className="btn danger lg block" onClick={send} disabled={stage === 'sending'}>
            {stage === 'sending' ? <span className="spinner" /> : <Siren size={22} />}
            {stage === 'sending' ? t('Sending SOS…') : t('Send SOS now')}
          </button>
          <a className="btn lg block" href="tel:112">
            <Phone size={20} /> {t('Call 112 directly')}
          </a>
          <p className="small muted row" style={{ '--gap': '6px' }}>
            <MapPin size={15} /> {isSelf ? t('Your current location is shared if your browser allows it.') : 'Their home address on file is shared with responders.'}
          </p>
        </div>
      ) : (
        <div className="stack">
          <div className="callout ok">
            <CheckCircle2 size={22} />
            <div>
              <strong>{t('SOS sent.')}</strong>{' '}
              {alert?.status === 'dispatched'
                ? t('The nearest ambulance has been alerted, and your family and the emergency desk are following up.')
                : t('Your family and the emergency desk have been alerted and will arrange an ambulance if needed.')}{' '}
              {t('Stay where you are if it is safe.')}
            </div>
          </div>
          <a className="btn danger lg block" href="tel:108">
            <Phone size={20} /> {t('Call ambulance (108)')}
          </a>
          {alert && (
            <Link className="btn block" to={`/alerts/${alert.id}`} onClick={close}>
              {t('Track this alert')}
            </Link>
          )}
        </div>
      )}
    </Dialog>
  );
}
