import { Link } from 'react-router-dom';
import { CalendarPlus, ChevronRight, HeartPulse, Pill, ShieldAlert, ShoppingBag, Sparkles } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useSocketEvent } from '../../context/SocketContext.jsx';
import { fmtDate } from '../../lib/format.js';
import { useApi, useDocumentTitle } from '../../lib/hooks.js';
import { DoseList, NextVisit, VitalTiles } from '../../components/care.jsx';
import { Async, Badge, LoadingBlock, StatusBadge } from '../../components/ui.jsx';
import { IcuBanner } from '../../components/icu.jsx';
import { useT } from '../../lib/i18n.js';
import LanguagePicker from '../../components/LanguagePicker.jsx';

const ACTIONS = [
  { to: '/assistant', icon: Sparkles, title: 'I’m not feeling well', text: 'Describe symptoms to the health assistant', tone: 'accent' },
  { to: '/book', icon: CalendarPlus, title: 'Book a visit', text: 'Doctor, nurse, physio or tests at home', tone: '' },
  { to: '/health', icon: HeartPulse, title: 'Add a reading', text: 'BP, sugar, oxygen or heart rate', tone: 'info' },
  { to: '/store', icon: ShoppingBag, title: 'Order medicines', text: 'Delivered to your door', tone: 'warn' },
];

export default function Home() {
  useDocumentTitle('Home');
  const { user } = useAuth();
  const t = useT();
  const overview = useApi('/family/overview');
  const meds = useApi('/medications');
  const upcoming = useApi('/bookings?status=active&limit=3');

  useSocketEvent('vitals', () => overview.reload());
  useSocketEvent('alert', () => overview.reload());
  useSocketEvent('booking:update', () => upcoming.reload());
  useSocketEvent('notification', (n) => n.kind === 'medicine_reminder' && meds.reload());

  const activeAlerts = overview.data?.alerts.filter((a) => a.status !== 'resolved') ?? [];

  return (
    <div className="stack" style={{ '--gap': '24px' }}>
      <div>
        <div className="eyebrow small strong" style={{ color: 'var(--accent)', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
          {fmtDate(new Date(), { weekday: 'long', day: 'numeric', month: 'long' })}
        </div>
        <h1>{t('Hello, {name}', { name: user.name.split(' ')[0] })}</h1>
        <div style={{ marginTop: 10 }}>
          <LanguagePicker compact />
        </div>
      </div>

      <IcuBanner path="/icu" />

      {activeAlerts.map((a) => (
        <Link key={a.id} to={`/alerts/${a.id}`} className={`callout ${a.severity === 'critical' ? 'danger' : 'warn'}`} style={{ textDecoration: 'none', color: 'inherit' }}>
          <ShieldAlert size={22} />
          <div className="grow">
            <strong>{a.title}</strong> — {a.message}
          </div>
          <StatusBadge kind="alert" value={a.status} />
        </Link>
      ))}

      <div className="grid cols-4" style={{ '--gap': '12px' }}>
        {ACTIONS.map((a) => (
          <Link key={a.to} to={a.to} className="card tight card-link stack" style={{ '--gap': '10px' }}>
            <div className={`icon-tile ${a.tone}`}>
              <a.icon size={22} />
            </div>
            <div>
              <div className="strong">{t(a.title)}</div>
              <div className="small muted">{t(a.text)}</div>
            </div>
          </Link>
        ))}
      </div>

      <div className="grid cols-2" style={{ alignItems: 'start' }}>
        <section className="card">
          <div className="card-head">
            <h2>{t('Upcoming visits')}</h2>
            <Link to="/bookings" className="small strong">
              {t('All visits')} <ChevronRight size={14} style={{ verticalAlign: 'middle' }} />
            </Link>
          </div>
          <Async state={upcoming} rows={2}>
            {({ bookings }) =>
              bookings.length ? (
                <div className="stack" style={{ '--gap': '16px' }}>
                  {bookings.map((b) => (
                    <NextVisit key={b.id} booking={b} />
                  ))}
                </div>
              ) : (
                <NextVisit booking={null} />
              )
            }
          </Async>
        </section>

        <section className="card">
          <div className="card-head">
            <h2>
              <Pill size={18} style={{ verticalAlign: '-3px', marginRight: 6 }} />
              {t('Today’s medicines')}
            </h2>
            <Link to="/medicines" className="small strong">
              {t('Manage')}
            </Link>
          </div>
          <Async state={meds} rows={2}>
            {({ today }) => (
              <DoseList
                doses={today}
                onChange={(updated) => meds.setData((d) => ({ ...d, today: d.today.map((x) => (x.id === updated.id ? { ...x, ...updated } : x)) }))}
              />
            )}
          </Async>
        </section>
      </div>

      <section>
        <div className="row between" style={{ marginBottom: 12 }}>
          <h2>{t('Your latest readings')}</h2>
          <Link to="/health" className="small strong">
            {t('Trends & risk')}
          </Link>
        </div>
        {overview.data ? <VitalTiles latest={overview.data.latestVitals} /> : <LoadingBlock rows={1} />}
      </section>

      {overview.data && (
        <section className="card row wrap between">
          <div>
            <div className="small muted strong">{t('Care plan')}</div>
            <div className="strong" style={{ fontSize: '1.15rem' }}>
              {overview.data.plan?.name ?? t('Pay per visit')}
            </div>
            {overview.data.adherence.week !== null && (
              <div className="small muted">
                {t('Medicines taken this week')}: <strong>{overview.data.adherence.week}%</strong>
              </div>
            )}
          </div>
          <div className="row wrap">
            {overview.data.patient.care_manager_name && <Badge tone="brand">{t('Care manager')}: {overview.data.patient.care_manager_name}</Badge>}
            <Link to="/plans" className="btn soft">
              {overview.data.plan ? t('View plan') : t('Explore care plans')}
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
