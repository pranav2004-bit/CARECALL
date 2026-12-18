import { useState } from 'react';
import { BedDouble } from 'lucide-react';
import { useToast } from '../context/ToastContext.jsx';
import { api } from '../lib/api.js';
import { timeAgo } from '../lib/format.js';
import { useApi } from '../lib/hooks.js';
import { Badge } from './ui.jsx';

export const CARE_LEVEL = { oxygen: 'Oxygen support', ventilator: 'Ventilator assistance', critical_monitoring: 'Critical-care monitoring' };
export const EQUIPMENT = {
  oxygen_concentrator: 'Oxygen concentrator',
  oxygen_cylinder: 'Oxygen cylinder',
  bipap_ventilator: 'BiPAP ventilator',
  multipara_monitor: 'Multipara monitor',
  hospital_bed: 'Hospital bed',
  suction_machine: 'Suction machine',
  infusion_pump: 'Infusion pump',
};
export const ICU_STATUS = { assessment: { label: 'Assessment', tone: 'warn' }, active: { label: 'Active', tone: 'danger' }, closed: { label: 'Closed', tone: '' } };

/** Whether the last reading is later than the episode's expected interval. */
export function vitalsOverdue(e) {
  if (e.status !== 'active') return false;
  const last = new Date(e.last_vitals_at ?? e.activated_at).getTime();
  return Date.now() - last > e.vitals_every_minutes * 60_000;
}

export function EpisodeActions({ episode, onChange }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const act = async (path, body, msg) => {
    setBusy(true);
    try {
      await api(`/icu/${episode.id}/${path}`, { method: 'POST', body });
      toast(msg);
      onChange();
    } catch (err) {
      toast('Could not update the episode', { body: err.message, tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };
  if (episode.status === 'closed') return null;
  return (
    <div className="row" style={{ '--gap': '6px', justifyContent: 'flex-end' }}>
      {episode.status === 'assessment' && (
        <button type="button" className="btn sm primary" disabled={busy} onClick={() => act('activate', {}, 'Home ICU monitoring is active')}>
          Activate
        </button>
      )}
      <button type="button" className="btn sm ghost" disabled={busy} onClick={() => act('close', { note: 'Stepped down to routine care' }, 'Episode closed')}>
        Close
      </button>
    </div>
  );
}

/** Home ICU status for a patient (patient, family and care-team views). Renders nothing without an open episode. */
export function IcuBanner({ path }) {
  const state = useApi(path);
  const e = state.data?.episodes?.find((x) => x.status !== 'closed');
  if (!e) return null;
  const overdue = vitalsOverdue(e);
  return (
    <section className={`callout ${e.status === 'active' ? (overdue ? 'danger' : 'brand') : 'warn'}`} aria-label="Home ICU">
      <BedDouble size={22} />
      <div className="grow stack" style={{ '--gap': '4px' }}>
        <div className="row wrap" style={{ '--gap': '8px' }}>
          <strong>CareCall Home ICU · {CARE_LEVEL[e.care_level]}</strong>
          <Badge tone={ICU_STATUS[e.status].tone} dot>
            {ICU_STATUS[e.status].label}
          </Badge>
          {overdue && <Badge tone="danger">Vitals overdue</Badge>}
        </div>
        <div className="small">
          {e.status === 'assessment'
            ? 'The critical-care team is preparing equipment and staff.'
            : `Vitals every ${e.vitals_every_minutes} minutes, checked against ICU limits. Last reading ${e.last_vitals_at ? timeAgo(e.last_vitals_at) : 'not yet recorded'}.`}
        </div>
        <div className="small muted">
          {[e.doctor_name && `Doctor: ${e.doctor_name}`, e.nurse_name && `ICU nurse: ${e.nurse_name}`, e.equipment.length && `Equipment: ${e.equipment.map((x) => EQUIPMENT[x]).join(', ')}`]
            .filter(Boolean)
            .join(' · ')}
        </div>
        {e.notes && <div className="small">{e.notes}</div>}
      </div>
    </section>
  );
}
