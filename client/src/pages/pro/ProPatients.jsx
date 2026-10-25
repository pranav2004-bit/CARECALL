import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Users } from 'lucide-react';
import { fmtDate } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { Async, Avatar, Badge, Empty, PageHead } from '../../components/ui.jsx';

export default function ProPatients() {
  useDocumentTitle('My patients');
  const state = useApi('/pro/patients');
  const [q, setQ] = useState('');
  return (
    <div>
      <PageHead
        eyebrow="Caregiver app"
        title="My patients"
        lede="Everyone you have visited or manage as care manager."
        actions={
          <div style={{ position: 'relative' }}>
            <Search size={17} style={{ position: 'absolute', left: 12, top: 15, color: 'var(--ink-3)' }} />
            <input className="input" style={{ paddingLeft: 38 }} placeholder="Search" aria-label="Search patients" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        }
      />
      <Async state={state}>
        {({ patients }) => {
          const list = patients.filter((p) => p.name.toLowerCase().includes(q.toLowerCase()));
          return list.length ? (
            <div className="grid auto" style={{ '--min': '280px' }}>
              {list.map((p) => (
                <Link key={p.id} to={`/pro/patients/${p.id}`} className="card tight card-link stack" style={{ '--gap': '10px' }}>
                  <div className="row" style={{ '--gap': '12px' }}>
                    <Avatar name={p.name} />
                    <div className="grow">
                      <div className="strong">{p.name}</div>
                      <div className="small muted">
                        {p.age ? `${p.age} yrs · ` : ''}
                        {p.city}
                      </div>
                    </div>
                    {p.is_care_manager && <Badge tone="brand">Care manager</Badge>}
                  </div>
                  <div className="row wrap" style={{ '--gap': '6px' }}>
                    {(p.conditions ?? []).slice(0, 3).map((c) => (
                      <Badge key={c}>{c}</Badge>
                    ))}
                  </div>
                  <div className="tiny muted">{p.visits ? `${p.visits} visit${p.visits > 1 ? 's' : ''} · last ${fmtDate(p.last_visit)}` : 'No visits yet'}</div>
                </Link>
              ))}
            </div>
          ) : (
            <div className="card">
              <Empty icon={Users} title={q ? 'No matches' : 'No patients yet'}>
                {q ? 'Try a different name.' : 'Patients appear here once you are assigned a visit.'}
              </Empty>
            </div>
          );
        }}
      </Async>
    </div>
  );
}
