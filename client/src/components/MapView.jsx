import { useEffect } from 'react';
import { Circle, MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const pinCache = new Map();
/** Markers drawn as inline SVG — no external marker images to break. */
function pin(color, glyph = '') {
  const key = `${color}|${glyph}`;
  if (!pinCache.has(key)) {
    pinCache.set(
      key,
      L.divIcon({
        className: '',
        iconSize: [34, 42],
        iconAnchor: [17, 40],
        popupAnchor: [0, -36],
        html: `<svg width="34" height="42" viewBox="0 0 34 42" xmlns="http://www.w3.org/2000/svg">
          <path d="M17 41s14-12.6 14-24A14 14 0 0 0 3 17c0 11.4 14 24 14 24Z" fill="${color}" stroke="#fff" stroke-width="2.5"/>
          <text x="17" y="21.5" text-anchor="middle" font-family="Atkinson Hyperlegible, sans-serif" font-size="12" font-weight="700" fill="#fff">${glyph}</text>
        </svg>`,
      }),
    );
  }
  return pinCache.get(key);
}

export const PIN = {
  home: (glyph = '⌂') => pin('#1d4f45', glyph),
  pro: (glyph = '+') => pin('#b9532a', glyph),
  alert: (glyph = '!') => pin('#b3261e', glyph),
  muted: (glyph = '') => pin('#5f6d69', glyph),
};

function FitBounds({ points }) {
  const map = useMap();
  const key = points.map((p) => `${p[0].toFixed(4)},${p[1].toFixed(4)}`).join('|');
  useEffect(() => {
    if (!points.length) return;
    if (points.length === 1) map.setView(points[0], 14);
    else map.fitBounds(points, { padding: [40, 40], maxZoom: 15 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return null;
}

/**
 * markers: [{ id, lat, lng, icon, popup }]
 * circles: [{ id, lat, lng, radius (m), color }]
 */
export default function MapView({ markers = [], circles = [], tall = false, ariaLabel = 'Map', fit = true }) {
  const valid = markers.filter((m) => Number.isFinite(m.lat) && Number.isFinite(m.lng));
  const center = valid[0] ? [valid[0].lat, valid[0].lng] : [12.9716, 77.5946];
  return (
    <div className={`map ${tall ? 'tall' : ''}`} role="region" aria-label={ariaLabel}>
      <MapContainer center={center} zoom={12} style={{ height: '100%', width: '100%' }} scrollWheelZoom={false}>
        <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
        {circles.map((c) => (
          <Circle key={c.id} center={[c.lat, c.lng]} radius={c.radius} pathOptions={{ color: c.color, fillColor: c.color, fillOpacity: 0.18, weight: 1.5 }}>
            {c.popup && <Popup>{c.popup}</Popup>}
          </Circle>
        ))}
        {valid.map((m) => (
          <Marker key={m.id} position={[m.lat, m.lng]} icon={m.icon ?? PIN.home()}>
            {m.popup && <Popup>{m.popup}</Popup>}
          </Marker>
        ))}
        {fit && <FitBounds points={[...valid.map((m) => [m.lat, m.lng]), ...circles.map((c) => [c.lat, c.lng])]} />}
      </MapContainer>
    </div>
  );
}
