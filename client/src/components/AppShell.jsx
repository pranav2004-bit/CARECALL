import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  BedDouble,
  Building2,
  FlaskConical,
  Package,
  ShieldCheck,
  Bell,
  CalendarCheck,
  ClipboardCheck,
  ClipboardList,
  CreditCard,
  FileHeart,
  FileText,
  HeartPulse,
  House,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  Pill,
  Server,
  ShieldAlert,
  ShoppingBag,
  Siren,
  Sparkles,
  Stethoscope,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { usePatient } from '../context/PatientContext.jsx';
import { useSocket } from '../context/SocketContext.jsx';
import { api } from '../lib/api.js';
import { PRO_KIND, timeAgo } from '../lib/format.js';
import { Avatar, Logo, Spinner } from './ui.jsx';
import SosDialog from './SosDialog.jsx';
import { useT } from '../lib/i18n.js';

const NAV = {
  patient: [
    { to: '/home', label: 'Home', icon: House, mobile: true },
    { to: '/assistant', label: 'Health assistant', short: 'Assistant', icon: Sparkles, mobile: true },
    { to: '/bookings', label: 'Visits', icon: CalendarCheck, mobile: true },
    { to: '/medicines', label: 'Medicines', icon: Pill },
    { to: '/health', label: 'Health monitor', short: 'Health', icon: HeartPulse, mobile: true },
    { to: '/records', label: 'Health records', icon: FileHeart },
    { to: '/store', label: 'Pharmacy & equipment', icon: ShoppingBag },
    { to: '/plans', label: 'Care plans', icon: CreditCard },
    { to: '/profile', label: 'Profile & family', icon: UserRound },
  ],
  family: [
    { to: '/family', label: 'Family dashboard', short: 'Dashboard', icon: LayoutDashboard, mobile: true },
    { to: '/bookings', label: 'Visits', icon: CalendarCheck, mobile: true },
    { to: '/health', label: 'Health monitor', short: 'Health', icon: HeartPulse, mobile: true },
    { to: '/assistant', label: 'Health assistant', short: 'Assistant', icon: Sparkles, mobile: true },
    { to: '/medicines', label: 'Medicines', icon: Pill },
    { to: '/records', label: 'Health records', icon: FileHeart },
    { to: '/report', label: 'Monthly report', icon: FileText },
    { to: '/store', label: 'Pharmacy & equipment', icon: ShoppingBag },
    { to: '/plans', label: 'Care plans', icon: CreditCard },
    { to: '/profile', label: 'Profile', icon: UserRound },
  ],
  professional: [
    { to: '/pro', label: 'Today', icon: ClipboardList, mobile: true, end: true },
    { to: '/pro/patients', label: 'My patients', short: 'Patients', icon: Users, mobile: true },
    { to: '/pro/alerts', label: 'Alerts', icon: ShieldAlert, mobile: true },
    { to: '/pro/earnings', label: 'Earnings', icon: Wallet, mobile: true },
    { to: '/profile', label: 'Profile', icon: UserRound },
  ],
  admin: [
    { to: '/admin', label: 'Overview', icon: LayoutDashboard, mobile: true, end: true },
    { to: '/admin/alerts', label: 'Emergencies', icon: Siren, mobile: true },
    { to: '/admin/bookings', label: 'Bookings', icon: CalendarCheck, mobile: true },
    { to: '/admin/insights', label: 'AI insights', short: 'Insights', icon: BarChart3 },
    { to: '/admin/pilot', label: 'Pilot results', short: 'Pilot', icon: ClipboardCheck },
    { to: '/admin/people', label: 'People', icon: Stethoscope },
    { to: '/admin/icu', label: 'Home ICU', icon: BedDouble },
    { to: '/admin/orders', label: 'Orders', icon: ShoppingBag },
    { to: '/admin/partners', label: 'Partners', icon: Building2 },
    { to: '/admin/enquiries', label: 'Partner enquiries', icon: Inbox },
    { to: '/admin/system', label: 'System', icon: Server },
  ],
};

/** Partner portal navigation depends on what kind of partner the organisation is. */
const PARTNER_WORK = {
  lab: { to: '/partner/lab', label: 'Lab visits', short: 'Visits', icon: FlaskConical },
  pharmacy: { to: '/partner/orders', label: 'Orders', icon: Package },
  supplier: { to: '/partner/orders', label: 'Orders', icon: Package },
  corporate: { to: '/partner/members', label: 'Covered parents', short: 'Members', icon: Users },
  insurer: { to: '/partner/policyholders', label: 'Policyholders', icon: ShieldCheck },
};
function partnerNav(kind) {
  return [
    { to: '/partner', label: 'Overview', icon: LayoutDashboard, mobile: true, end: true },
    ...(PARTNER_WORK[kind] ? [{ ...PARTNER_WORK[kind], mobile: true }] : []),
    { to: '/profile', label: 'Profile', icon: UserRound, mobile: true },
  ];
}

const ROLE_LABEL = { patient: 'Patient', family: 'Family member', professional: 'Professional', admin: 'Operations', partner: 'Partner' };

function NotificationsButton() {
  const { unread, setUnread } = useSocket();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState(null);
  const ref = useRef(null);
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    api('/notifications')
      .then((d) => {
        if (cancelled) return;
        setItems(d.notifications);
        if (d.unread) {
          api('/notifications/read', { method: 'POST', body: {} }).then(() => setUnread(0));
        }
      })
      .catch(() => setItems([]));
    const onDoc = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      cancelled = true;
      document.removeEventListener('pointerdown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, setUnread]);

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        type="button"
        className="btn ghost icon bell"
        aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Bell size={22} />
        {unread > 0 && <span className="dot">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="panel" role="dialog" aria-label="Notifications">
          <div className="panel-head">
            <strong>Notifications</strong>
          </div>
          {!items && (
            <div className="empty">
              <Spinner />
            </div>
          )}
          {items?.length === 0 && <div className="empty small">You’re all caught up.</div>}
          {items?.map((n) => {
            const Tag = n.link ? Link : 'div';
            return (
              <Tag key={n.id} to={n.link ?? undefined} className={`notif ${n.read_at ? '' : 'unread'}`}>
                <div className={`icon-tile ${n.kind === 'alert' ? 'danger' : n.kind === 'medicine_reminder' ? 'accent' : ''}`} style={{ width: 36, height: 36 }}>
                  {n.kind === 'alert' ? <ShieldAlert size={18} /> : n.kind === 'medicine_reminder' ? <Pill size={18} /> : <Bell size={18} />}
                </div>
                <div className="grow">
                  <div className="title">{n.title}</div>
                  <div className="body">{n.body}</div>
                  <div className="tiny muted">{timeAgo(n.created_at)}</div>
                </div>
              </Tag>
            );
          })}
        </div>
      )}
    </div>
  );
}

function PatientSwitcher() {
  const { linked, patient, choose } = usePatient();
  if (!linked.length) return null;
  if (linked.length === 1) {
    return (
      <div className="row" style={{ '--gap': '10px' }}>
        <Avatar name={patient.name} />
        <div>
          <div className="tiny muted">Caring for</div>
          <div className="strong">{patient.name}</div>
        </div>
      </div>
    );
  }
  return (
    <label className="row" style={{ '--gap': '10px' }}>
      <span className="tiny muted">Caring for</span>
      <select className="select" style={{ minHeight: 40, width: 'auto' }} value={patient?.id ?? ''} onChange={(e) => choose(e.target.value)}>
        {linked.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function AppShell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [sosOpen, setSosOpen] = useState(false);
  const t = useT();
  const [moreOpen, setMoreOpen] = useState(false);
  const items = user.role === 'partner' ? partnerNav(user.profile?.org_kind) : NAV[user.role] ?? [];
  const mobileItems = items.filter((i) => i.mobile).slice(0, 4);
  const moreItems = items.filter((i) => !mobileItems.includes(i));
  const canSos = user.role === 'patient' || user.role === 'family';

  useEffect(() => setMoreOpen(false), [location.pathname]);

  const signOut = async () => {
    await logout();
    navigate('/login');
  };

  const subtitle = user.role === 'professional' ? PRO_KIND[user.profile?.kind] ?? 'Professional' : user.role === 'partner' ? user.profile?.org_name ?? 'Partner' : ROLE_LABEL[user.role];

  return (
    <div className="shell">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <aside className="sidebar" aria-label="Main navigation">
        <Logo />
        <nav className="nav">
          {items.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.end} title={t(i.label)}>
              <i.icon size={21} aria-hidden="true" />
              <span>{t(i.label)}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="who">
            <Avatar name={user.name} />
            <div className="meta grow" style={{ minWidth: 0 }}>
              <div className="name truncate">{user.name}</div>
              <div className="role">{subtitle}</div>
            </div>
          </div>
          <button type="button" className="btn ghost sm" onClick={signOut} title="Sign out">
            <LogOut size={18} />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <Logo />
          <div className="context">{user.role === 'family' ? <PatientSwitcher /> : <span className="muted small">{greeting()}, {user.name.split(' ')[user.name.startsWith('Dr.') ? 1 : 0]}</span>}</div>
          <div className="topbar-spacer" />
          {canSos && (
            <button type="button" className="sos-chip" onClick={() => setSosOpen(true)} aria-label={t('SOS — get emergency help')}>
              <Siren size={20} />
              <span className="label">SOS</span>
            </button>
          )}
          <NotificationsButton />
        </header>
        <main id="main" className="content" tabIndex={-1}>
          <Outlet />
        </main>
      </div>

      <nav className="bottom-nav" aria-label="Main navigation">
        {mobileItems.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.end}>
            <i.icon size={23} aria-hidden="true" />
            {t(i.short ?? i.label)}
          </NavLink>
        ))}
        <button type="button" onClick={() => setMoreOpen(true)} aria-haspopup="dialog">
          <Menu size={23} aria-hidden="true" />
          More
        </button>
      </nav>

      {moreOpen && (
        <>
          <div className="sheet-backdrop" onClick={() => setMoreOpen(false)} />
          <div className="sheet" role="dialog" aria-label="More">
            <div className="grabber" />
            {user.role === 'family' && (
              <div style={{ padding: '0 12px 12px' }}>
                <PatientSwitcher />
              </div>
            )}
            <nav className="nav">
              {moreItems.map((i) => (
                <NavLink key={i.to} to={i.to} end={i.end}>
                  <i.icon size={21} aria-hidden="true" />
                  <span>{t(i.label)}</span>
                </NavLink>
              ))}
              <a
                href="#signout"
                onClick={(e) => {
                  e.preventDefault();
                  signOut();
                }}
              >
                <LogOut size={21} aria-hidden="true" />
                <span>Sign out</span>
              </a>
            </nav>
          </div>
        </>
      )}

      {canSos && <SosDialog open={sosOpen} onClose={() => setSosOpen(false)} />}
    </div>
  );
}

function greeting() {
  const h = Number(new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', hour12: false }));
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

