import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { api } from '../lib/api.js';
import { useAuth } from './AuthContext.jsx';
import { useToast } from './ToastContext.jsx';

const SocketContext = createContext(null);

/**
 * One Socket.IO connection per signed-in session. Live notifications bump the unread
 * badge and show a toast; critical alerts use the danger style.
 */
export function SocketProvider({ children }) {
  const { user } = useAuth();
  const toast = useToast();
  const [socket, setSocket] = useState(null);
  const [unread, setUnread] = useState(0);
  const [connected, setConnected] = useState(false);
  const toastRef = useRef(toast);
  toastRef.current = toast;

  useEffect(() => {
    if (!user) {
      setSocket(null);
      setUnread(0);
      return undefined;
    }
    api('/notifications')
      .then((d) => setUnread(d.unread))
      .catch(() => {});
    // Empty string connects to the page's own origin (local dev, or the Render monolith);
    // VITE_API_URL points it at a separately-hosted API (e.g. the web app on Vercel).
    const s = io(import.meta.env.VITE_API_URL || '', { path: '/socket.io', withCredentials: true, transports: ['websocket', 'polling'] });
    s.on('connect', () => setConnected(true));
    s.on('disconnect', () => setConnected(false));
    s.on('notification', (n) => {
      setUnread((u) => u + 1);
      if (n.kind !== 'alert') toastRef.current(n.title, { body: n.body });
    });
    s.on('alert', (a) => {
      if (a.status === 'open') {
        toastRef.current(`${a.title}${a.patient_name ? ` — ${a.patient_name}` : ''}`, {
          body: a.message,
          tone: a.severity === 'critical' ? 'danger' : 'default',
          duration: a.severity === 'critical' ? 12000 : 6000,
        });
      }
    });
    setSocket(s);
    return () => {
      s.close();
    };
  }, [user]);

  return <SocketContext.Provider value={{ socket, connected, unread, setUnread }}>{children}</SocketContext.Provider>;
}

export const useSocket = () => useContext(SocketContext);

/** Subscribe to a socket event for the lifetime of the component. */
export function useSocketEvent(event, handler) {
  const { socket } = useSocket();
  const saved = useRef(handler);
  saved.current = handler;
  useEffect(() => {
    if (!socket) return undefined;
    const fn = (payload) => saved.current(payload);
    socket.on(event, fn);
    return () => socket.off(event, fn);
  }, [socket, event]);
}
