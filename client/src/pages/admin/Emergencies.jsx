import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useSocketEvent } from '../../context/SocketContext.jsx';
import { timeAgo } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import MapView, { PIN } from '../../components/MapView.jsx';
import { Async, Empty, PageHead, StatusBadge } from '../../components/ui.jsx';

const TYPE_LABEL = {
  sos: 'SOS',
  fall: 'Fall',
  abnormal_heart_rate: 'Heart rate',
  low_oxygen: 'Oxygen',
  high_blood_pressure: 'Blood pressure',
  high_glucose: 'Blood sugar',
  missed_medication: 'Missed medicine',
  loneliness: 'Wellbeing',
};

export default function Emergencies() {
  useDocumentTitle('Emergency console');
  const [tab, setTab] = useState('active');
  const state = useApi(`/alerts?status=${tab}&limit=100&emergencyOnly=true`);
  useSocketEvent('alert', () => state.reload());

  return (
    <div className="stack" style={{ '--gap': '20px' }}>
      <PageHead eyebrow="Emergency console" title="Alerts & SOS" lede="Live alerts from panic buttons, wearables and medicine schedules. Critical alerts are pushed here the moment they happen." />
      <div className="tabs" role="tablist" style={{ width: 'fit-content', maxWidth: '100%' }}>
        {[
          ['active', 'Active'],
          ['resolved', 'Resolved'],
          ['all', 'All'],
        ].map(([k, l]) => (
          <button key={k} type="button" role="tab" className="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>
      <Async state={state}>
        {({ alerts }) =>
          alerts.length ? (
            <div className="grid cols-2" style={{ alignItems: 'start' }}>
              <div className="stack" style={{ '--gap': '10px' }}>
                {alerts.map((a) => (
                  <Link key={a.id} to={`/alerts/${a.id}`} className="card tight card-link" style={a.severity === 'critical' && a.status === 'open' ? { borderColor: 'var(--danger)', boxShadow: '0 0 0 1px var(--danger)' } : undefined}>
                    <div className="row top" style={{ '--gap': '12px' }}>
                      <div className="stack" style={{ '--gap': '6px' }}>
                        <StatusBadge kind="severity" value={a.severity} />
                        <span className="tiny muted strong">{TYPE_LABEL[a.type]}</span>
                      </div>
                      <div className="grow">
                        <div className="strong">{a.patient_name}</div>
                        <div className="small">{a.title}</div>
                        <div className="tiny muted">
                          {a.patient_city} · {timeAgo(a.created_at)}
                          {a.ambulance_name ? ` · ${a.ambulance_name}` : ''}
                        </div>
                      </div>
                      <StatusBadge kind="alert" value={a.status} />
                    </div>
                  </Link>
                ))}
              </div>
              <div className="card" style={{ position: 'sticky', top: 'calc(var(--topbar-h) + 16px)' }}>
                <MapView
                  tall
                  ariaLabel="Map of alerts"
                  markers={alerts.filter((a) => a.lat).map((a) => ({ id: a.id, lat: a.lat, lng: a.lng, icon: a.status === 'resolved' ? PIN.muted('✓') : PIN.alert(), popup: `${a.patient_name}: ${a.title}` }))}
                />
              </div>
            </div>
          ) : (
            <div className="card">
              <Empty icon={ShieldCheck} title={tab === 'active' ? 'All clear' : 'No alerts'}>
                {tab === 'active' ? 'There are no active alerts right now.' : 'Nothing to show for this filter.'}
              </Empty>
            </div>
          )
        }
      </Async>
    </div>
  );
}
