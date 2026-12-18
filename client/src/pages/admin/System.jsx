import { CheckCircle2, CircleDashed } from 'lucide-react';
import { fmtDateTime } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { Async, Badge, PageHead } from '../../components/ui.jsx';

const MSG_TONE = { sent: 'ok', failed: 'danger', not_configured: '' };

function Row({ ok, title, detail }) {
  return (
    <li className="row top" style={{ '--gap': '12px' }}>
      {ok ? <CheckCircle2 size={20} color="var(--ok)" /> : <CircleDashed size={20} color="var(--ink-3)" />}
      <div>
        <div className="strong">{title}</div>
        <div className="small muted">{detail}</div>
      </div>
    </li>
  );
}

export default function System() {
  useDocumentTitle('System');
  const integ = useApi('/admin/integrations');
  const messages = useApi('/admin/messages');
  return (
    <div className="stack" style={{ '--gap': '24px' }}>
      <PageHead eyebrow="Operations" title="System & integrations" lede="What is connected in this deployment, and every SMS, WhatsApp and voice message the platform attempted." />
      <Async state={integ} rows={2}>
        {(i) => (
          <section className="card">
            <ul className="list">
              <Row ok title={`Database: ${i.database === 'postgres' ? 'PostgreSQL server' : 'Embedded PostgreSQL (PGlite)'}`} detail={i.database === 'postgres' ? 'Connected through DATABASE_URL.' : 'Local file-based PostgreSQL. Set DATABASE_URL to use Azure Database for PostgreSQL.'} />
              <Row
                ok={i.azureOpenAI}
                title="Azure OpenAI (health assistant)"
                detail={i.azureOpenAI ? 'Model-assisted triage active, with safety rules as a floor.' : 'Not configured — triage runs on the built-in clinical safety rules. Set AZURE_OPENAI_* to enable.'}
              />
              <Row
                ok
                title="Phone alerts (browser push)"
                detail={`Free, no account needed. ${i.pushDevices} device${i.pushDevices === 1 ? '' : 's'} turned on. Each person turns alerts on under Profile → Alerts on this device.`}
              />
              <Row
                ok={i.email}
                title="Email alerts (SMTP)"
                detail={i.email ? 'Urgent alerts are also emailed to family and the care team.' : 'Not configured — set SMTP_HOST, SMTP_USER, SMTP_PASS and SMTP_FROM (a Gmail app password or a free Brevo account works).'}
              />
              <Row ok={i.twilioSms} title="SMS & voice calls (Twilio)" detail={i.twilioSms ? 'Reminders and alerts are sent by SMS / voice.' : 'Not configured — SMS and calls are logged below as “not configured”. Set TWILIO_* to enable.'} />
              <Row ok={i.twilioWhatsApp} title="WhatsApp (Twilio)" detail={i.twilioWhatsApp ? 'WhatsApp messages enabled.' : 'Not configured. Set TWILIO_WHATSAPP_FROM to enable.'} />
              <Row
                ok={i.razorpay}
                title="Online payments (Razorpay)"
                detail={
                  i.razorpay
                    ? i.razorpayWebhook
                      ? 'Patients can pay visits, plans and orders online; the webhook confirms payments even if the browser closes.'
                      : 'Checkout works. Set RAZORPAY_WEBHOOK_SECRET so payments are also confirmed by webhook.'
                    : 'Not configured — patients pay by UPI or cash and payments are marked by hand. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET to enable.'
                }
              />
              <Row
                ok
                title={`File storage: ${i.fileStorage === 'database' ? 'in the database' : 'on the server disk'}`}
                detail={i.fileStorage === 'database' ? 'Uploaded reports and prescriptions are kept in PostgreSQL, so they survive restarts on free hosting.' : 'Files are written to UPLOAD_DIR. Use a persistent disk, or set FILE_STORAGE=database.'}
              />
              <Row ok title="Wearable ingestion" detail="Devices post readings to /api/ingest/vitals with a per-device key (works with an Azure IoT Hub message route or any HTTP bridge). Room cameras that detect falls use the same endpoint." />
            </ul>
          </section>
        )}
      </Async>
      <section className="card flush">
        <div className="card-head" style={{ padding: '20px 24px 0' }}>
          <h2>Outbound messages</h2>
          <span className="sub">Latest 100</span>
        </div>
        <Async state={messages}>
          {({ messages: list }) =>
            list.length ? (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>When</th>
                      <th>To</th>
                      <th>Channel</th>
                      <th>Message</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.map((m) => (
                      <tr key={m.id}>
                        <td className="small nowrap">{fmtDateTime(m.created_at)}</td>
                        <td className="small">
                          {m.user_name}
                          <div className="tiny muted">{m.to_number}</div>
                        </td>
                        <td className="small">{m.channel}</td>
                        <td className="small" style={{ maxWidth: 380 }}>
                          {m.body}
                          {m.error && <div className="tiny" style={{ color: 'var(--danger)' }}>{m.error}</div>}
                        </td>
                        <td>
                          <Badge tone={MSG_TONE[m.status]}>{m.status.replace('_', ' ')}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted" style={{ padding: 24 }}>
                No messages attempted yet.
              </p>
            )
          }
        </Async>
      </section>
    </div>
  );
}
