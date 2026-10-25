import { useEffect, useId, useRef } from 'react';
import { AlertCircle, RefreshCw, X } from 'lucide-react';
import { ALERT_STATUS, BOOKING_STATUS, ORDER_STATUS, SEVERITY, URGENCY } from '../lib/format.js';

export function Logo({ withText = true, to }) {
  const mark = (
    <svg className="mark" viewBox="0 0 40 40" aria-hidden="true">
      <rect width="40" height="40" rx="11" fill="var(--brand)" />
      <path d="M9 19.5 20 10l11 9.5V30a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2Z" fill="none" stroke="#f3e2d6" strokeWidth="2.4" strokeLinejoin="round" />
      <path d="M12.5 24h4l2-4.5 3 8 2-3.5h4" fill="none" stroke="#f2a07a" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
  const content = (
    <>
      {mark}
      {withText && <span>CareCall</span>}
    </>
  );
  return to ? (
    <a href={to} className="logo" aria-label="CareCall home">
      {content}
    </a>
  ) : (
    <span className="logo">{content}</span>
  );
}

export function Badge({ tone = '', dot = false, children }) {
  return <span className={`badge ${tone} ${dot ? 'dot' : ''}`}>{children}</span>;
}

const MAPS = { booking: BOOKING_STATUS, urgency: URGENCY, severity: SEVERITY, alert: ALERT_STATUS, order: ORDER_STATUS };
export function StatusBadge({ kind, value }) {
  const entry = MAPS[kind]?.[value] ?? { label: value, tone: '' };
  return (
    <Badge tone={entry.tone} dot>
      {entry.label}
    </Badge>
  );
}

export function Spinner({ label = 'Loading' }) {
  return <span className="spinner" role="status" aria-label={label} />;
}

export function Field({ label, hint, error, children, htmlFor, optional }) {
  const autoId = useId();
  const id = htmlFor ?? autoId;
  return (
    <div className="field">
      {label && (
        <label htmlFor={id}>
          {label}
          {optional && <span className="muted" style={{ fontWeight: 400 }}> (optional)</span>}
        </label>
      )}
      {typeof children === 'function' ? children({ id, 'aria-invalid': error ? 'true' : undefined, 'aria-describedby': error || hint ? `${id}-desc` : undefined }) : children}
      {(error || hint) && (
        <div id={`${id}-desc`} className={error ? 'error' : 'hint'}>
          {error || hint}
        </div>
      )}
    </div>
  );
}

export function FormError({ error }) {
  if (!error) return null;
  return (
    <div className="form-error" role="alert">
      {error.message || String(error)}
    </div>
  );
}

export function Empty({ icon: Icon, title, children, action }) {
  return (
    <div className="empty">
      {Icon && (
        <div className="icon-tile">
          <Icon size={26} />
        </div>
      )}
      {title && <h3>{title}</h3>}
      {children && <p style={{ maxWidth: '46ch' }}>{children}</p>}
      {action}
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  return (
    <div className="callout danger" role="alert">
      <AlertCircle size={20} />
      <div className="grow">
        <strong>Couldn’t load this.</strong> <span>{error?.message}</span>
      </div>
      {onRetry && (
        <button type="button" className="btn sm" onClick={onRetry}>
          <RefreshCw size={16} /> Retry
        </button>
      )}
    </div>
  );
}

export function Skeleton({ height = 18, width = '100%', style }) {
  return <div className="skeleton" style={{ height, width, ...style }} aria-hidden="true" />;
}

export function LoadingBlock({ rows = 3 }) {
  return (
    <div className="stack" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} height={i === 0 ? 28 : 64} width={i === 0 ? '40%' : '100%'} />
      ))}
    </div>
  );
}

/** Renders loading / error / content for a useApi() result. */
export function Async({ state, children, rows }) {
  if (state.error && !state.data) return <ErrorState error={state.error} onRetry={state.reload} />;
  if (!state.data) return <LoadingBlock rows={rows} />;
  return children(state.data);
}

export function PageHead({ eyebrow, title, lede, actions }) {
  return (
    <div className="page-head">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {lede && <p className="lede">{lede}</p>}
      </div>
      {actions && <div className="row wrap">{actions}</div>}
    </div>
  );
}

/** Accessible modal built on the native <dialog> element. */
export function Dialog({ open, onClose, title, children, footer, wide }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="dialog"
      style={wide ? { width: 'min(760px, calc(100vw - 32px))' } : undefined}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      aria-labelledby="dialog-title"
    >
      {open && (
        <>
          <div className="dialog-head">
            <h2 id="dialog-title" style={{ fontSize: '1.3rem' }}>
              {title}
            </h2>
            <button type="button" className="btn ghost icon sm" onClick={onClose} aria-label="Close">
              <X size={20} />
            </button>
          </div>
          <div className="dialog-body">{children}</div>
          {footer && <div className="dialog-foot">{footer}</div>}
        </>
      )}
    </dialog>
  );
}

export function Meter({ value, max = 100, tone }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className={`meter ${tone ?? ''}`} role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max}>
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Avatar({ name, size }) {
  const init = (name || '?')
    .replace(/^(Dr\.)\s*/i, '')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');
  return (
    <span className={`avatar ${size ?? ''}`} aria-hidden="true">
      {init}
    </span>
  );
}

export function Kpi({ label, value, foot, icon: Icon }) {
  return (
    <div className="card tight kpi">
      <div className="label">
        {Icon && <Icon size={17} />}
        {label}
      </div>
      <div className="value">{value}</div>
      {foot && <div className="foot">{foot}</div>}
    </div>
  );
}
