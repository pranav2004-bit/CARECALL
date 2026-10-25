import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

/**
 * Loads `path` from the API and keeps it in state. Pass null to skip.
 * Returns { data, error, loading, reload, setData }.
 */
export function useApi(path, { keepPrevious = true } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: Boolean(path) });
  const latest = useRef(path);
  latest.current = path;

  const load = useCallback(
    async (signal) => {
      if (!path) return;
      setState((s) => ({ data: keepPrevious ? s.data : null, error: null, loading: true }));
      try {
        const data = await api(path, { signal });
        if (latest.current === path) setState({ data, error: null, loading: false });
      } catch (error) {
        if (error.name === 'AbortError') return;
        if (latest.current === path) setState((s) => ({ data: s.data, error, loading: false }));
      }
    },
    [path, keepPrevious],
  );

  useEffect(() => {
    const ctrl = new AbortController();
    load(ctrl.signal);
    return () => ctrl.abort();
  }, [load]);

  const reload = useCallback(() => load(), [load]);
  const setData = useCallback((updater) => setState((s) => ({ ...s, data: typeof updater === 'function' ? updater(s.data) : updater })), []);
  return { ...state, reload, setData };
}

/** Runs an async action, exposing pending/error state — for buttons and forms. */
export function useAction(fn) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(null);
  const run = useCallback(
    async (...args) => {
      setPending(true);
      setError(null);
      try {
        return await fn(...args);
      } catch (err) {
        setError(err);
        throw err;
      } finally {
        setPending(false);
      }
    },
    [fn],
  );
  return { run, pending, error, setError };
}

export function useInterval(fn, ms) {
  const saved = useRef(fn);
  saved.current = fn;
  useEffect(() => {
    if (!ms) return undefined;
    const id = setInterval(() => saved.current(), ms);
    return () => clearInterval(id);
  }, [ms]);
}

export function useDocumentTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} · CareCall` : 'CareCall — Healthcare comes home';
  }, [title]);
}

/** Small wrapper around localStorage that never throws (private mode, blocked storage). */
export const storage = {
  get(key, fallback = null) {
    try {
      const v = localStorage.getItem(key);
      return v === null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* storage unavailable — ignore */
    }
  },
};

/** Browser geolocation as a promise with a sensible timeout. */
export function getPosition({ timeout = 10_000 } = {}) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Location is not available on this device'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (err) => reject(new Error(err.code === 1 ? 'Location permission was denied. Allow location access in your browser settings.' : 'Could not get your location. Try again.')),
      { enableHighAccuracy: true, timeout, maximumAge: 30_000 },
    );
  });
}
