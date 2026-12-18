import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, withQuery } from '../lib/api.js';
import { storage } from '../lib/hooks.js';
import { useAuth } from './AuthContext.jsx';

const PatientContext = createContext(null);

/**
 * Which patient the current screen is about.
 *  - patients: always themselves
 *  - family members: whichever linked parent they picked (remembered on this device)
 */
export function PatientProvider({ children }) {
  const { user } = useAuth();
  const [linked, setLinked] = useState([]);
  const [selectedId, setSelectedId] = useState(() => storage.get('cc.activePatient'));
  // Which user the linked list belongs to — avoids acting on a stale list for one render
  // right after sign-in.
  const [loadedFor, setLoadedFor] = useState(null);

  const reloadLinked = useCallback(async () => {
    if (user?.role !== 'family') return;
    try {
      const { patients } = await api('/family/patients');
      setLinked(patients);
    } finally {
      setLoadedFor(user.id);
    }
  }, [user]);

  useEffect(() => {
    if (user?.role === 'family') reloadLinked();
  }, [user, reloadLinked]);

  const loaded = user?.role !== 'family' || loadedFor === user.id;

  const choose = useCallback((id) => {
    setSelectedId(id);
    storage.set('cc.activePatient', id);
  }, []);

  const value = useMemo(() => {
    let patientId = null;
    let patient = null;
    if (user?.role === 'patient') {
      patientId = user.id;
      patient = { id: user.id, name: user.name };
    } else if (user?.role === 'family') {
      patient = linked.find((p) => p.id === selectedId) ?? linked[0] ?? null;
      patientId = patient?.id ?? null;
    }
    const isSelf = user?.role === 'patient';
    return {
      patientId,
      patient,
      linked,
      loaded,
      isSelf,
      choose,
      reloadLinked,
      /** Adds ?patientId= for family members; patients act on themselves. */
      q: (path, params = {}) => withQuery(path, { ...(isSelf ? {} : { patientId }), ...params }),
      body: (payload = {}) => (isSelf ? payload : { ...payload, patientId }),
      who: isSelf ? 'you' : patient?.name?.split(' ')[0] ?? 'them',
    };
  }, [user, linked, selectedId, loaded, choose, reloadLinked]);

  return <PatientContext.Provider value={value}>{children}</PatientContext.Provider>;
}

export const usePatient = () => useContext(PatientContext);
