import { db } from '../db/index.js';
import { haversineKm, round } from './util.js';

/**
 * Finds the nearest suitable professional for a booking:
 *  - matching professional kind (doctor / nurse / physio / lab_tech / caregiver)
 *  - verified and marked available
 *  - the patient lies within the professional's service radius
 *  - no other active booking overlapping the requested slot
 * A preferred specialisation (e.g. "Geriatric") is used as a tie-breaker, not a hard filter,
 * so a request is never left unassigned just because no specialist is nearby.
 */
export async function findBestProfessional({ kind, specialization, lat, lng, scheduledAt, durationMinutes = 60, excludeIds = [] }) {
  const candidates = await db.many(
    `SELECT u.id, u.name, u.lat, u.lng, u.phone, pp.kind, pp.specialization, pp.service_radius_km, pp.experience_years
     FROM users u JOIN professional_profiles pp ON pp.user_id = u.id
     WHERE pp.kind = $1 AND pp.available AND pp.verified AND u.lat IS NOT NULL
       AND NOT (u.id = ANY($2::uuid[]))
       AND NOT EXISTS (
         SELECT 1 FROM bookings b JOIN services s ON s.id = b.service_id
         WHERE b.professional_id = u.id AND b.status IN ('assigned','en_route','in_progress')
           AND b.scheduled_at < $3::timestamptz + make_interval(mins => $4)
           AND b.scheduled_at + make_interval(mins => s.duration_minutes) > $3::timestamptz
       )`,
    [kind, excludeIds, scheduledAt, durationMinutes],
  );
  const scored = candidates
    .map((c) => ({ ...c, distanceKm: haversineKm(lat, lng, c.lat, c.lng) }))
    .filter((c) => c.distanceKm !== null && c.distanceKm <= c.service_radius_km)
    .map((c) => {
      const specialistMatch = specialization && c.specialization?.toLowerCase().includes(specialization.toLowerCase());
      // Each km costs 1 point; a matching specialist gets a 5 km head start.
      return { ...c, score: c.distanceKm - (specialistMatch ? 5 : 0), specialistMatch: Boolean(specialistMatch) };
    })
    .sort((a, b) => a.score - b.score);
  const best = scored[0];
  return best ? { ...best, distanceKm: round(best.distanceKm, 1) } : null;
}
