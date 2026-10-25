import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { useSocketEvent } from '../../context/SocketContext.jsx';
import { timeAgo } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { Async, Empty, PageHead, StatusBadge } from '../../components/ui.jsx';

export default function ProAlerts() {
  useDocumentTitle('Alerts');
  const state = useApi('/alerts?limit=60');
  useSocketEvent('alert', () => state.reload());
  return (
    <div>
      <PageHead eyebrow="Emergency alerts" title="Alerts" lede="Emergencies dispatched to you and alerts about patients in your care." />
      <Async state={state}>
        {({ alerts }) =>
          alerts.length ? (
            <div className="stack" style={{ '--gap': '10px' }}>
              {alerts.map((a) => (
                <Link key={a.id} to={`/alerts/${a.id}`} className="card tight card-link row" style={{ '--gap': '12px' }}>
                  <StatusBadge kind="severity" value={a.severity} />
                  <div className="grow">
                    <div className="strong">
                      {a.title} — {a.patient_name}
                    </div>
                    <div className="small muted">{a.message}</div>
                  </div>
                  <div className="stack" style={{ '--gap': '4px', alignItems: 'flex-end' }}>
                    <StatusBadge kind="alert" value={a.status} />
                    <span className="tiny muted">{timeAgo(a.created_at)}</span>
                  </div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="card">
              <Empty icon={ShieldCheck} title="No alerts">
                You will be notified here and by SMS if an emergency is assigned to you.
              </Empty>
            </div>
          )
        }
      </Async>
    </div>
  );
}
