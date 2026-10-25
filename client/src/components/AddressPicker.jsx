import { useState } from 'react';
import { Crosshair, MapPin, Search } from 'lucide-react';
import { api, withQuery } from '../lib/api.js';
import { getPosition } from '../lib/hooks.js';

/**
 * Address entry with OpenStreetMap search and "use my location". Visits are matched to the
 * nearest professional, so we need coordinates — this collects them without making people
 * think about latitude and longitude.
 *
 * value: { address, lat, lng, city }
 */
export default function AddressPicker({ value, onChange, error, label = 'Home address', id = 'address' }) {
  const [results, setResults] = useState(null);
  const [busy, setBusy] = useState(null);
  const [problem, setProblem] = useState(null);

  const search = async () => {
    if (!value.address || value.address.trim().length < 3) {
      setProblem('Type at least a few words of the address first.');
      return;
    }
    setBusy('search');
    setProblem(null);
    try {
      const { results: found } = await api(withQuery('/catalog/geocode', { q: value.address }));
      setResults(found);
      if (!found.length) setProblem('No matches. Try adding the area and city, e.g. “Jayanagar, Bengaluru”.');
    } catch (err) {
      setProblem(err.message);
    } finally {
      setBusy(null);
    }
  };

  const locate = async () => {
    setBusy('locate');
    setProblem(null);
    try {
      const pos = await getPosition();
      const rev = await api(withQuery('/catalog/reverse-geocode', { lat: pos.lat, lng: pos.lng })).catch(() => ({}));
      onChange({ ...value, lat: pos.lat, lng: pos.lng, address: value.address || rev.label || '', city: value.city || rev.city || '' });
      setResults(null);
    } catch (err) {
      setProblem(err.message);
    } finally {
      setBusy(null);
    }
  };

  const located = Number.isFinite(value.lat) && Number.isFinite(value.lng);

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        className="textarea"
        style={{ minHeight: 76 }}
        value={value.address}
        aria-invalid={error ? 'true' : undefined}
        placeholder="House / flat, street, area, city"
        onChange={(e) => onChange({ ...value, address: e.target.value })}
        autoComplete="street-address"
      />
      <div className="row wrap" style={{ '--gap': '8px' }}>
        <button type="button" className="btn sm" onClick={search} disabled={Boolean(busy)}>
          {busy === 'search' ? <span className="spinner" /> : <Search size={16} />} Find on map
        </button>
        <button type="button" className="btn sm" onClick={locate} disabled={Boolean(busy)}>
          {busy === 'locate' ? <span className="spinner" /> : <Crosshair size={16} />} Use my location
        </button>
        {located && (
          <span className="badge ok">
            <MapPin size={14} /> Location set
          </span>
        )}
      </div>
      {results?.length > 0 && (
        <ul className="list card tight" style={{ marginTop: 4 }} aria-label="Address matches">
          {results.map((r) => (
            <li key={`${r.lat},${r.lng}`}>
              <button
                type="button"
                className="btn ghost block"
                style={{ justifyContent: 'flex-start', whiteSpace: 'normal', textAlign: 'left', minHeight: 44, height: 'auto', padding: '8px 10px', fontWeight: 400 }}
                onClick={() => {
                  onChange({ ...value, lat: r.lat, lng: r.lng, city: value.city || r.city || '' });
                  setResults(null);
                }}
              >
                <MapPin size={16} style={{ flex: 'none' }} /> {r.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      {(problem || error) && <div className="error">{problem || error}</div>}
      {!located && !problem && !error && <div className="hint">We use the location to send the nearest available professional.</div>}
    </div>
  );
}
