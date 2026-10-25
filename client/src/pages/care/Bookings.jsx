import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarPlus, CalendarX2 } from 'lucide-react';
import { usePatient } from '../../context/PatientContext.jsx';
import { useSocketEvent } from '../../context/SocketContext.jsx';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { BookingRow } from '../../components/care.jsx';
import { Async, Empty, PageHead } from '../../components/ui.jsx';

export default function Bookings() {
  useDocumentTitle('Visits');
  const { q, isSelf, patient } = usePatient();
  const [tab, setTab] = useState('active');
  const list = useApi(q('/bookings', { status: tab, limit: 60 }));
  useSocketEvent('booking:update', () => list.reload());

  return (
    <div>
      <PageHead
        eyebrow="Visits"
        title={isSelf ? 'Your visits' : `${patient?.name?.split(' ')[0]}’s visits`}
        actions={
          <Link to="/book" className="btn primary">
            <CalendarPlus size={18} /> Book a visit
          </Link>
        }
      />
      <div className="tabs" role="tablist" style={{ marginBottom: 20, width: 'fit-content', maxWidth: '100%' }}>
        {[
          ['active', 'Upcoming'],
          ['past', 'Past'],
        ].map(([k, l]) => (
          <button key={k} type="button" role="tab" className="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>
      <Async state={list}>
        {({ bookings }) =>
          bookings.length ? (
            <div className="stack" style={{ '--gap': '10px' }}>
              {bookings.map((b) => (
                <BookingRow key={b.id} b={b} />
              ))}
            </div>
          ) : (
            <div className="card">
              <Empty icon={CalendarX2} title={tab === 'active' ? 'No upcoming visits' : 'No past visits yet'} action={tab === 'active' && <Link to="/book" className="btn primary">Book a visit</Link>}>
                {tab === 'active' ? 'When you book, the assigned professional and live tracking appear here.' : 'Completed visits and their reports will appear here.'}
              </Empty>
            </div>
          )
        }
      </Async>
    </div>
  );
}
