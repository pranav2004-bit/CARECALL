import { useState } from 'react';
import { BedDouble, Plus } from 'lucide-react';
import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../lib/api.js';
import { fmtDateTime, timeAgo } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { Async, Badge, Dialog, Empty, Field, FormError, PageHead } from '../../components/ui.jsx';
import { CARE_LEVEL, EQUIPMENT, EpisodeActions, ICU_STATUS, vitalsOverdue } from '../../components/icu.jsx';

function EpisodeForm({ onDone }) {
  const patients = useApi('/admin/patients');
  const pros = useApi('/admin/professionals');
  const [f, setF] = useState({ patientId: '', careLevel: 'oxygen', equipment: ['oxygen_concentrator', 'multipara_monitor'], doctorId: '', nurseId: '', vitalsEveryMinutes: '60', notes: '' });
  const [state, setState] = useState({ pending: false, error: null });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const verified = (kind) => (pros.data?.professionals ?? []).filter((p) => p.kind === kind && p.verified);
  const submit = async (e) => {
    e.preventDefault();
    setState({ pending: true, error: null });
    try {
      await api('/icu', {
        method: 'POST',
        body: {
          patientId: f.patientId,
          careLevel: f.careLevel,
          equipment: f.equipment,
          doctorId: f.doctorId || undefined,
          nurseId: f.nurseId || undefined,
          vitalsEveryMinutes: Number(f.vitalsEveryMinutes),
          notes: f.notes || undefined,
        },
      });
      onDone();
    } catch (error) {
      setState({ pending: false, error });
    }
  };
  return (
    <form className="stack" onSubmit={submit}>
      <div className="grid cols-2">
        <Field label="Patient">
          {(p) => (
            <select {...p} className="select" value={f.patientId} onChange={set('patientId')} required>
              <option value="">Choose a patient</option>
              {(patients.data?.patients ?? []).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} · {x.city}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Level of care">
          {(p) => (
            <select {...p} className="select" value={f.careLevel} onChange={set('careLevel')}>
              {Object.entries(CARE_LEVEL).map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Critical-care doctor" optional>
          {(p) => (
            <select {...p} className="select" value={f.doctorId} onChange={set('doctorId')}>
              <option value="">Assign later</option>
              {verified('doctor').map((x) => (
                <option key={x.user_id} value={x.user_id}>
                  {x.name} · {x.specialization ?? 'Doctor'}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="ICU nurse" optional>
          {(p) => (
            <select {...p} className="select" value={f.nurseId} onChange={set('nurseId')}>
              <option value="">Assign later</option>
              {verified('nurse').map((x) => (
                <option key={x.user_id} value={x.user_id}>
                  {x.name} · {x.city}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Record vitals every" hint="An alert is raised when a reading is overdue">
          {(p) => (
            <select {...p} className="select" value={f.vitalsEveryMinutes} onChange={set('vitalsEveryMinutes')}>
              {[30, 60, 120, 240, 360].map((m) => (
                <option key={m} value={m}>
                  {m < 60 ? `${m} minutes` : `${m / 60} hour${m > 60 ? 's' : ''}`}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="field-label" style={{ marginBottom: 8 }}>
          Equipment at home
        </legend>
        <div className="choices">
          {Object.entries(EQUIPMENT).map(([k, l]) => (
            <label key={k} className="choice">
              <input
                type="checkbox"
                checked={f.equipment.includes(k)}
                onChange={(e) => setF((x) => ({ ...x, equipment: e.target.checked ? [...x.equipment, k] : x.equipment.filter((y) => y !== k) }))}
              />
              <span>{l}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Clinical notes" optional>
        {(p) => <textarea {...p} className="textarea" value={f.notes} onChange={set('notes')} placeholder="Targets, oxygen flow, fluid restriction, escalation plan" />}
      </Field>
      <FormError error={state.error} />
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button className="btn primary" disabled={state.pending || !f.patientId}>
          {state.pending && <span className="spinner" />} Start assessment
        </button>
      </div>
    </form>
  );
}

export default function HomeIcu() {
  useDocumentTitle('Home ICU');
  const toast = useToast();
  const state = useApi('/icu');
  const [adding, setAdding] = useState(false);
  return (
    <div className="stack" style={{ '--gap': '20px' }}>
      <PageHead
        eyebrow="Specialised division"
        title="CareCall Home ICU"
        lede="Oxygen support, ventilator assistance and critical-care monitoring at home. Active episodes use ICU vital-sign limits and flag overdue readings."
        actions={
          <button type="button" className="btn primary" onClick={() => setAdding(true)}>
            <Plus size={18} /> New episode
          </button>
        }
      />
      <Async state={state}>
        {({ episodes }) =>
          episodes.length ? (
            <div className="card flush">
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Patient</th>
                      <th>Care</th>
                      <th>Team</th>
                      <th>Last reading</th>
                      <th>Status</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {episodes.map((e) => (
                      <tr key={e.id}>
                        <td>
                          <div className="strong">{e.patient_name}</div>
                          <div className="tiny muted">{e.patient_city}</div>
                        </td>
                        <td className="small">
                          {CARE_LEVEL[e.care_level]}
                          <div className="tiny muted">{e.equipment.map((x) => EQUIPMENT[x]).join(', ') || 'No equipment listed'}</div>
                        </td>
                        <td className="small">
                          {e.doctor_name ?? 'Doctor to assign'}
                          <div className="tiny muted">{e.nurse_name ?? 'Nurse to assign'}</div>
                        </td>
                        <td className="small">
                          {e.last_vitals_at ? timeAgo(e.last_vitals_at) : '—'}
                          <div className="tiny muted">every {e.vitals_every_minutes} min</div>
                          {vitalsOverdue(e) && <Badge tone="danger">Overdue</Badge>}
                        </td>
                        <td>
                          <Badge tone={ICU_STATUS[e.status].tone} dot>
                            {ICU_STATUS[e.status].label}
                          </Badge>
                          <div className="tiny muted">{fmtDateTime(e.activated_at ?? e.created_at)}</div>
                        </td>
                        <td>
                          <EpisodeActions episode={e} onChange={state.reload} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="card">
              <Empty icon={BedDouble} title="No Home ICU episodes">
                Start one after a Home ICU assessment request comes in through Partner enquiries or a doctor’s referral.
              </Empty>
            </div>
          )
        }
      </Async>
      <Dialog open={adding} onClose={() => setAdding(false)} title="New Home ICU episode" wide>
        {adding && (
          <EpisodeForm
            onDone={() => {
              setAdding(false);
              toast('Assessment started', { body: 'Activate the episode once equipment and the team are in place.' });
              state.reload();
            }}
          />
        )}
      </Dialog>
    </div>
  );
}
