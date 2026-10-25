import { Inbox } from 'lucide-react';
import { useToast } from '../../context/ToastContext.jsx';
import { api } from '../../lib/api.js';
import { fmtDateTime } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { Async, Badge, Empty, PageHead } from '../../components/ui.jsx';

const KIND = {
  corporate: 'Corporate wellness',
  insurance: 'Insurance',
  lab_partner: 'Diagnostic partner',
  pharmacy_partner: 'Pharmacy partner',
  home_icu: 'Home ICU',
  general: 'General',
};
const TONE = { new: 'danger', contacted: 'warn', closed: 'ok' };

export default function Enquiries() {
  useDocumentTitle('Partner enquiries');
  const toast = useToast();
  const state = useApi('/admin/enquiries');
  const setStatus = async (e, status) => {
    await api(`/admin/enquiries/${e.id}`, { method: 'PATCH', body: { status } });
    toast('Enquiry updated');
    state.reload();
  };
  return (
    <div className="stack" style={{ '--gap': '20px' }}>
      <PageHead eyebrow="Revenue streams" title="Partner enquiries" lede="Corporate wellness, insurance, lab and pharmacy partnerships, and Home ICU assessment requests from the website." />
      <Async state={state}>
        {({ enquiries }) =>
          enquiries.length ? (
            <div className="stack" style={{ '--gap': '10px' }}>
              {enquiries.map((e) => (
                <article key={e.id} className="card tight stack" style={{ '--gap': '8px' }}>
                  <div className="row wrap between">
                    <div className="row wrap" style={{ '--gap': '8px' }}>
                      <Badge tone="brand">{KIND[e.kind]}</Badge>
                      <strong>{e.name}</strong>
                      {e.organisation && <span className="muted">· {e.organisation}</span>}
                    </div>
                    <Badge tone={TONE[e.status]} dot>
                      {e.status}
                    </Badge>
                  </div>
                  <p>{e.message}</p>
                  <div className="row wrap between">
                    <span className="small muted">
                      <a href={`mailto:${e.email}`}>{e.email}</a>
                      {e.phone ? ` · ${e.phone}` : ''} · {fmtDateTime(e.created_at)}
                    </span>
                    <div className="row" style={{ '--gap': '6px' }}>
                      {e.status !== 'contacted' && (
                        <button type="button" className="btn sm" onClick={() => setStatus(e, 'contacted')}>
                          Mark contacted
                        </button>
                      )}
                      {e.status !== 'closed' && (
                        <button type="button" className="btn sm ghost" onClick={() => setStatus(e, 'closed')}>
                          Close
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="card">
              <Empty icon={Inbox} title="No enquiries yet">
                Enquiries submitted from the website’s partner form arrive here.
              </Empty>
            </div>
          )
        }
      </Async>
    </div>
  );
}
