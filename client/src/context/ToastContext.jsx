import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const seq = useRef(0);

  const dismiss = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const toast = useCallback(
    (title, { body, tone = 'default', duration = 5000 } = {}) => {
      const id = ++seq.current;
      setToasts((list) => [...list.slice(-3), { id, title, body, tone }]);
      if (duration) setTimeout(() => dismiss(id), duration);
      return id;
    },
    [dismiss],
  );

  const value = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.tone === 'danger' ? 'danger' : ''}`}>
            <div className="grow">
              <div className="title">{t.title}</div>
              {t.body && <div className="small" style={{ opacity: 0.85 }}>{t.body}</div>}
            </div>
            <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss notification">
              <X size={18} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext).toast;
