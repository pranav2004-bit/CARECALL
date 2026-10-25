import http from 'node:http';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { io as connect } from 'socket.io-client';
import { inHours, makeProfessional, setup, signUp, teardown } from './helpers.js';
import { closeRealtime, initRealtime } from '../src/services/realtime.js';

let server;
let url;
const sockets = [];

before(async () => {
  const app = await setup();
  server = http.createServer(app);
  initRealtime(server);
  await new Promise((r) => server.listen(0, r));
  url = `http://localhost:${server.address().port}`;
});

after(async () => {
  sockets.forEach((s) => s.close());
  closeRealtime();
  server.close();
  await teardown();
});

function open(token) {
  const s = connect(url, { auth: { token }, transports: ['websocket'], reconnection: false });
  sockets.push(s);
  return s;
}
const once = (socket, event) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), 4000);
  socket.once(event, (payload) => { clearTimeout(t); resolve(payload); });
});

describe('real-time channel', () => {
  test('rejects connections without a valid token', async () => {
    const s = open('not-a-token');
    const err = await once(s, 'connect_error');
    assert.equal(err.message, 'unauthorized');
  });

  test('pushes notifications live and relays professional location to booking participants only', async () => {
    const patient = await signUp('patient', { lat: 12.9, lng: 77.6 });
    const outsider = await signUp('patient');
    const doc = await makeProfessional('doctor', { lat: 12.901, lng: 77.601 });

    const patientSocket = open(patient.token);
    const docSocket = open(doc.token);
    const outsiderSocket = open(outsider.token);
    await Promise.all([once(patientSocket, 'connect'), once(docSocket, 'connect'), once(outsiderSocket, 'connect')]);

    const notified = once(patientSocket, 'notification');
    const created = await patient.agent.post('/api/bookings').send({ serviceCode: 'doc-gp', scheduledAt: inHours(2) });
    const bookingId = created.body.booking.id;
    assert.match((await notified).title, /will attend/);

    const joinAck = (s) => new Promise((r) => s.emit('booking:join', bookingId, r));
    assert.equal((await joinAck(patientSocket)).ok, true);
    assert.equal((await joinAck(docSocket)).ok, true);
    assert.equal((await joinAck(outsiderSocket)).ok, false, 'unrelated users cannot subscribe to a visit');

    const located = once(patientSocket, 'location');
    docSocket.emit('location:update', { lat: 12.905, lng: 77.605, bookingId });
    const loc = await located;
    assert.equal(loc.lat, 12.905);
  });

  test('video-call signalling is relayed only between participants of the visit', async () => {
    const patient = await signUp('patient', { lat: 13.3, lng: 77.1 });
    const outsider = await signUp('patient');
    const doc = await makeProfessional('doctor', { lat: 13.301, lng: 77.101 });
    const created = await patient.agent.post('/api/bookings').send({ serviceCode: 'doc-gp', mode: 'video', scheduledAt: inHours(3) });
    const bookingId = created.body.booking.id;
    assert.equal(created.body.booking.professional_id, doc.user.id);

    const p = open(patient.token);
    const d = open(doc.token);
    const o = open(outsider.token);
    await Promise.all([once(p, 'connect'), once(d, 'connect'), once(o, 'connect')]);
    const join = (s) => new Promise((r) => s.emit('booking:join', bookingId, r));
    await join(p);
    await join(d);
    await join(o); // refused — outsider never enters the room

    let outsiderGotOffer = false;
    o.on('call:offer', () => (outsiderGotOffer = true));
    const offer = once(p, 'call:offer');
    d.emit('call:offer', { bookingId, payload: { type: 'offer', sdp: 'v=0 test' } });
    const got = await offer;
    assert.equal(got.payload.sdp, 'v=0 test');
    assert.equal(got.from, doc.user.id);

    const answer = once(d, 'call:answer');
    p.emit('call:answer', { bookingId, payload: { type: 'answer', sdp: 'v=0 reply' } });
    assert.equal((await answer).payload.sdp, 'v=0 reply');

    // An outsider emitting into the room is ignored.
    let docGotRogue = false;
    d.on('call:ice', () => (docGotRogue = true));
    o.emit('call:ice', { bookingId, payload: { candidate: 'x' } });
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(outsiderGotOffer, false);
    assert.equal(docGotRogue, false);
  });
});
