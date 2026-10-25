import { Server } from 'socket.io';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { SESSION_COOKIE, userFromToken } from '../middleware/auth.js';
import { canAccessPatient } from './access.js';

let io = null;

/** Room naming keeps targeting explicit: one room per user, one for all admins, one per booking. */
export const rooms = {
  user: (id) => `user:${id}`,
  admins: 'admins',
  booking: (id) => `booking:${id}`,
};

export function emitToUser(userId, event, payload) {
  io?.to(rooms.user(userId)).emit(event, payload);
}
export function emitToAdmins(event, payload) {
  io?.to(rooms.admins).emit(event, payload);
}
export function emitToBooking(bookingId, event, payload) {
  io?.to(rooms.booking(bookingId)).emit(event, payload);
}

function parseCookieHeader(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

async function bookingParticipant(user, bookingId) {
  const booking = await db.one('SELECT id, patient_id, professional_id, status, mode FROM bookings WHERE id = $1', [
    bookingId,
  ]);
  if (!booking) return null;
  if (user.role === 'professional' && booking.professional_id === user.id) return booking;
  if (user.role !== 'professional' && (await canAccessPatient(user, booking.patient_id))) return booking;
  return null;
}

export function initRealtime(httpServer) {
  io = new Server(httpServer, {
    cors: { origin: config.corsOrigins, credentials: true },
    path: '/socket.io',
  });

  io.use(async (socket, next) => {
    const cookies = parseCookieHeader(socket.handshake.headers.cookie);
    const token = socket.handshake.auth?.token || cookies[SESSION_COOKIE];
    const user = await userFromToken(token);
    if (!user) return next(new Error('unauthorized'));
    socket.data.user = user;
    next();
  });

  io.on('connection', (socket) => {
    const user = socket.data.user;
    socket.join(rooms.user(user.id));
    if (user.role === 'admin') socket.join(rooms.admins);

    // Subscribe to a booking's live channel (tracking + call signalling).
    socket.on('booking:join', async (bookingId, ack) => {
      const booking = await bookingParticipant(user, bookingId).catch(() => null);
      if (!booking) return ack?.({ ok: false, error: 'Not allowed' });
      socket.join(rooms.booking(bookingId));
      ack?.({ ok: true });
    });
    socket.on('booking:leave', (bookingId) => socket.leave(rooms.booking(bookingId)));

    // Professional streams GPS while travelling to / attending a visit.
    socket.on('location:update', async ({ lat, lng, bookingId } = {}, ack) => {
      if (user.role !== 'professional' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
        return ack?.({ ok: false });
      }
      await db.query('UPDATE users SET lat = $1, lng = $2 WHERE id = $3', [lat, lng, user.id]);
      await db.query('UPDATE professional_profiles SET location_updated_at = now() WHERE user_id = $1', [user.id]);
      if (bookingId) {
        const booking = await db.one('SELECT id FROM bookings WHERE id = $1 AND professional_id = $2', [
          bookingId,
          user.id,
        ]);
        if (booking) emitToBooking(bookingId, 'location', { bookingId, lat, lng, at: new Date().toISOString() });
      }
      ack?.({ ok: true });
    });

    // WebRTC signalling for video consultations: relay SDP offers/answers and ICE candidates
    // to the other participants of the booking room. Media flows peer-to-peer.
    for (const event of ['call:ready', 'call:offer', 'call:answer', 'call:ice', 'call:hangup']) {
      socket.on(event, async ({ bookingId, payload } = {}) => {
        if (!bookingId || !socket.rooms.has(rooms.booking(bookingId))) return;
        socket.to(rooms.booking(bookingId)).emit(event, { from: user.id, name: user.name, payload });
      });
    }
  });

  return io;
}

export function closeRealtime() {
  io?.close();
  io = null;
}
