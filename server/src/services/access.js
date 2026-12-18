import { db } from '../db/index.js';
import { forbidden, notFound } from '../middleware/errors.js';

/**
 * Who may see a patient's health data:
 *  - the patient themself
 *  - linked family members
 *  - professionals with an active/past (non-cancelled) booking for the patient, their care manager,
 *    or the doctor / nurse of an open Home ICU episode
 *  - admins
 */
export async function canAccessPatient(user, patientId) {
  if (!user || !patientId) return false;
  if (user.role === 'admin') return true;
  if (user.role === 'patient') return user.id === patientId;
  if (user.role === 'family') {
    return Boolean(
      await db.one('SELECT 1 FROM family_links WHERE family_id = $1 AND patient_id = $2', [user.id, patientId]),
    );
  }
  if (user.role === 'professional') {
    return Boolean(
      await db.one(
        `SELECT 1 FROM bookings WHERE professional_id = $1 AND patient_id = $2 AND status <> 'cancelled'
         UNION ALL
         SELECT 1 FROM patient_profiles WHERE user_id = $2 AND care_manager_id = $1
         UNION ALL
         SELECT 1 FROM icu_episodes WHERE patient_id = $2 AND status <> 'closed' AND (doctor_id = $1 OR nurse_id = $1)
         LIMIT 1`,
        [user.id, patientId],
      ),
    );
  }
  return false;
}

export async function assertPatientAccess(user, patientId) {
  const patient = await db.one(`SELECT id FROM users WHERE id = $1 AND role = 'patient'`, [patientId]);
  if (!patient) throw notFound('Patient not found');
  if (!(await canAccessPatient(user, patientId))) throw forbidden();
}

/**
 * Resolves which patient a request is about. Patients act on themselves; family and
 * staff must name the patient via ?patientId= / body.patientId.
 */
export async function resolvePatientId(req) {
  if (req.user.role === 'patient') return req.user.id;
  const id = req.query?.patientId || req.body?.patientId || req.params?.patientId;
  if (!id) {
    if (req.user.role === 'family') {
      const first = await db.one(
        'SELECT patient_id FROM family_links WHERE family_id = $1 ORDER BY created_at LIMIT 1',
        [req.user.id],
      );
      if (first) return first.patient_id;
      throw notFound('Link a family member first using their CareCall family code');
    }
    throw notFound('patientId is required');
  }
  await assertPatientAccess(req.user, id);
  return id;
}

/** Everyone who should hear about something happening to a patient (family + care manager). */
export async function patientWatchers(patientId) {
  return db.many(
    `SELECT u.id, u.name, u.phone, 'family' AS relation FROM family_links f JOIN users u ON u.id = f.family_id WHERE f.patient_id = $1
     UNION
     SELECT u.id, u.name, u.phone, 'care_manager' FROM patient_profiles p JOIN users u ON u.id = p.care_manager_id WHERE p.user_id = $1`,
    [patientId],
  );
}
