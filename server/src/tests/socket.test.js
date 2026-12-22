import http from 'node:http';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Server } from 'socket.io';
import { io as createClient } from 'socket.io-client';
import request from 'supertest';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from 'vitest';
import app from '../app.js';
import Clinic from '../models/clinic.model.js';
import Queue from '../models/queue.model.js';
import QueueCounter from '../models/queueCounter.model.js';
import QueueEntry from '../models/queueEntry.model.js';
import ServiceRecord from '../models/serviceRecord.model.js';
import User from '../models/user.model.js';
import { registerSocketHandlers } from '../sockets/index.js';

describe('Socket.IO Real-Time Queue System', () => {
  let mongoServer;
  let httpServer;
  let io;
  let baseUrl;
  const openSockets = [];

  let staffUser;
  let outsiderStaff;
  let patientUser;
  let clinic;
  let privateClinic;
  let queue;
  let guestBlockedQueue;

  let staffToken;
  let outsiderToken;
  let patientToken;
  let guestToken;

  function signToken(payload, options = {}) {
    return jwt.sign(payload, process.env.JWT_SECRET, {
      expiresIn: '1h',
      ...options,
    });
  }

  function connectSocket(token, extraAuth = {}) {
    const client = createClient(baseUrl, {
      auth: { token, ...extraAuth },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
    });
    openSockets.push(client);
    return client;
  }

  function waitForConnect(client) {
    return new Promise((resolve, reject) => {
      client.once('connect', () => resolve(client));
      client.once('connect_error', (err) => reject(err));
    });
  }

  function waitForConnectError(client) {
    return new Promise((resolve, reject) => {
      client.once('connect', () =>
        reject(new Error('Expected connection to be rejected'))
      );
      client.once('connect_error', (err) => resolve(err));
    });
  }

  function emitWithAck(client, event, payload) {
    return new Promise((resolve) => {
      client.emit(event, payload, (response) => resolve(response));
    });
  }

  function waitForEvent(client, eventName, timeoutMs = 2000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`Timed out waiting for event: ${eventName}`));
      }, timeoutMs);
      client.once(eventName, (data) => {
        clearTimeout(timer);
        resolve(data);
      });
    });
  }

  beforeAll(async () => {
    process.env.JWT_SECRET = 'test-socket-jwt-secret';
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    await Promise.all([
      User.init(),
      Clinic.init(),
      Queue.init(),
      QueueEntry.init(),
      QueueCounter.init(),
      ServiceRecord.init(),
    ]);

    httpServer = http.createServer(app);
    io = new Server(httpServer, {
      cors: { origin: '*', credentials: true },
    });
    registerSocketHandlers(io);
    app.set('io', io);

    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        const address = httpServer.address();
        baseUrl = `http://127.0.0.1:${address.port}`;
        resolve();
      });
    });
  }, 60000);

  beforeEach(async () => {
    const passwordHash = await User.hashPassword('Password123!');
    [staffUser, outsiderStaff, patientUser] = await User.create([
      {
        name: 'Clinic Staff',
        email: 'staff@socket.test',
        passwordHash,
        role: 'staff',
      },
      {
        name: 'Outsider Staff',
        email: 'outsider@socket.test',
        passwordHash,
        role: 'staff',
      },
      {
        name: 'Patient One',
        email: 'patient@socket.test',
        passwordHash,
        role: 'patient',
      },
    ]);

    clinic = await Clinic.create({
      name: 'Socket Clinic',
      address: '123 RealTime Ave',
      clinicCode: 'SOCK01',
      owner: staffUser._id,
      staff: [staffUser._id],
      isActive: true,
    });

    privateClinic = await Clinic.create({
      name: 'Inactive Clinic',
      address: '456 Closed St',
      clinicCode: 'SOCK02',
      owner: staffUser._id,
      staff: [staffUser._id],
      isActive: false,
    });

    queue = await Queue.create({
      clinic: clinic._id,
      queueDate: new Date('2026-12-22T00:00:00.000Z'),
      config: { allowGuestJoin: true },
    });

    guestBlockedQueue = await Queue.create({
      clinic: clinic._id,
      queueDate: new Date('2026-12-23T00:00:00.000Z'),
      config: { allowGuestJoin: false },
    });

    staffToken = signToken({
      sub: staffUser._id.toString(),
      role: 'staff',
      isGuest: false,
    });
    outsiderToken = signToken({
      sub: outsiderStaff._id.toString(),
      role: 'staff',
      isGuest: false,
    });
    patientToken = signToken({
      sub: patientUser._id.toString(),
      role: 'patient',
      isGuest: false,
    });
    guestToken = signToken({
      sub: 'guest_test-uuid-1234',
      role: 'guest',
      isGuest: true,
      displayName: 'Walk-in Guest',
    });
  });

  afterEach(async () => {
    while (openSockets.length > 0) {
      const sock = openSockets.pop();
      if (sock.connected) {
        sock.disconnect();
      } else {
        sock.close();
      }
    }

    await Promise.all([
      ServiceRecord.deleteMany({}),
      QueueCounter.deleteMany({}),
      QueueEntry.deleteMany({}),
      Queue.deleteMany({}),
      Clinic.deleteMany({}),
      User.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    app.set('io', null);
    if (io) {
      await io.close();
    }
    if (httpServer && httpServer.listening) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await mongoose.disconnect();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  it('allows authenticated socket connections for staff, patients, and guests', async () => {
    const staffClient = await waitForConnect(connectSocket(staffToken));
    const patientClient = await waitForConnect(connectSocket(patientToken));
    const guestClient = await waitForConnect(connectSocket(guestToken));

    expect(staffClient.connected).toBe(true);
    expect(patientClient.connected).toBe(true);
    expect(guestClient.connected).toBe(true);
  });

  it('rejects invalid or missing JWT during handshake', async () => {
    const invalidErr = await waitForConnectError(
      connectSocket('invalid.jwt.token')
    );
    expect(invalidErr.message).toMatch(/invalid or expired token/i);

    const missingErr = await waitForConnectError(connectSocket(''));
    expect(missingErr.message).toMatch(/authentication required/i);
  });

  it('rejects expired JWT during handshake', async () => {
    const expiredToken = signToken(
      { sub: patientUser._id.toString(), role: 'patient', isGuest: false },
      { expiresIn: -10 }
    );

    const err = await waitForConnectError(connectSocket(expiredToken));
    expect(err.message).toMatch(/invalid or expired token/i);
  });

  it('allows authorized staff to join their clinic queue room', async () => {
    const staffClient = await waitForConnect(connectSocket(staffToken));
    const ack = await emitWithAck(staffClient, 'queue:join', {
      queueId: queue._id.toString(),
    });

    expect(ack).toEqual({
      ok: true,
      queueId: queue._id.toString(),
      room: `queue:${queue._id.toString()}`,
    });
  });

  it('denies unauthorized staff from joining another clinic queue room', async () => {
    const outsiderClient = await waitForConnect(connectSocket(outsiderToken));
    const ack = await emitWithAck(outsiderClient, 'queue:join', {
      queueId: queue._id.toString(),
    });

    expect(ack.ok).toBe(false);
    expect(ack.error).toMatch(/access denied/i);
  });

  it('enforces patient and guest room-access restrictions and rejects arbitrary room names', async () => {
    const patientClient = await waitForConnect(connectSocket(patientToken));
    const guestClient = await waitForConnect(connectSocket(guestToken));

    // Patient and guest without an entry in the queue are denied
    const unjoinedPatientAck = await emitWithAck(patientClient, 'queue:join', {
      queueId: queue._id.toString(),
    });
    expect(unjoinedPatientAck.ok).toBe(false);

    const unjoinedGuestAck = await emitWithAck(guestClient, 'queue:join', {
      queueId: queue._id.toString(),
    });
    expect(unjoinedGuestAck.ok).toBe(false);

    // After joining the queue via REST, they are permitted to subscribe
    await QueueEntry.create([
      {
        queue: queue._id,
        tokenNumber: 1,
        patient: patientUser._id,
      },
      {
        queue: queue._id,
        tokenNumber: 2,
        guestDisplayName: 'Walk-in Guest',
        guestIdentityId: 'guest_test-uuid-1234',
      },
    ]);

    const patientAck = await emitWithAck(patientClient, 'queue:join', {
      queueId: queue._id.toString(),
    });
    expect(patientAck.ok).toBe(true);

    const guestAck = await emitWithAck(guestClient, 'queue:join', {
      queueId: queue._id.toString(),
    });
    expect(guestAck.ok).toBe(true);

    // Guest denied on queue with allowGuestJoin=false (and no existing entry)
    const blockedGuestAck = await emitWithAck(guestClient, 'queue:join', {
      queueId: guestBlockedQueue._id.toString(),
    });
    expect(blockedGuestAck.ok).toBe(false);

    // Patient denied on inactive clinic queue
    const inactiveQueue = await Queue.create({
      clinic: privateClinic._id,
      queueDate: new Date('2026-12-22T00:00:00.000Z'),
    });
    const inactiveAck = await emitWithAck(patientClient, 'queue:join', {
      queueId: inactiveQueue._id.toString(),
    });
    expect(inactiveAck.ok).toBe(false);

    // Arbitrary room name rejected
    const arbitraryAck = await emitWithAck(patientClient, 'queue:join', {
      queueId: 'admin:secret-room',
    });
    expect(arbitraryAck.ok).toBe(false);
  });

  it('delivers sanitized real-time events to room members on successful mutations', async () => {
    const staffClient = await waitForConnect(connectSocket(staffToken));
    const patientClient = await waitForConnect(connectSocket(patientToken));
    const outsiderClient = await waitForConnect(connectSocket(outsiderToken));

    await emitWithAck(staffClient, 'queue:join', {
      queueId: queue._id.toString(),
    });

    let outsiderReceived = false;
    outsiderClient.on('queue:entry_joined', () => {
      outsiderReceived = true;
    });
    outsiderClient.on('queue:updated', () => {
      outsiderReceived = true;
    });

    // 1. Patient joins queue
    const joinedPromise = waitForEvent(staffClient, 'queue:entry_joined');
    const joinRes = await request(app)
      .post(`/api/queues/${queue._id}/entries`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ idempotencyKey: 'secret-idem-key-123' });
    expect(joinRes.status).toBe(201);

    const joinedEvent = await joinedPromise;
    expect(joinedEvent.queueId).toBe(queue._id.toString());
    expect(joinedEvent.entryId).toBe(joinRes.body.data.id);
    expect(joinedEvent.tokenNumber).toBe(1);
    expect(joinedEvent.status).toBe('waiting');
    expect(typeof joinedEvent.estimatedWaitMinutes).toBe('number');
    expect(typeof joinedEvent.timestamp).toBe('string');

    // Verify no sensitive fields or patient names are leaked in broadcast payload
    expect(joinedEvent.displayName).toBeUndefined();
    expect(joinedEvent.passwordHash).toBeUndefined();
    expect(joinedEvent.idempotencyKey).toBeUndefined();
    expect(joinedEvent.idempotencyKeyHash).toBeUndefined();
    expect(joinedEvent.guestIdentityId).toBeUndefined();
    expect(joinedEvent.email).toBeUndefined();
    expect(joinedEvent.token).toBeUndefined();

    // Now that patient has an entry, patient subscribes to the queue room
    const patientJoinAck = await emitWithAck(patientClient, 'queue:join', {
      queueId: queue._id.toString(),
    });
    expect(patientJoinAck.ok).toBe(true);

    // 2. Staff calls next patient
    const calledPromise = waitForEvent(patientClient, 'queue:entry_called');
    const callRes = await request(app)
      .post(`/api/queues/${queue._id}/next`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(callRes.status).toBe(200);
    const calledEvent = await calledPromise;
    expect(calledEvent.status).toBe('called');
    expect(calledEvent.tokenNumber).toBe(1);

    // 3. Staff starts serving
    const servingPromise = waitForEvent(patientClient, 'queue:entry_serving');
    const serveRes = await request(app)
      .patch(`/api/queues/${queue._id}/entries/${joinRes.body.data.id}/serving`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(serveRes.status).toBe(200);
    const servingEvent = await servingPromise;
    expect(servingEvent.status).toBe('serving');

    // 4. Staff completes service
    const completedPromise = waitForEvent(patientClient, 'queue:entry_completed');
    const completeRes = await request(app)
      .patch(`/api/queues/${queue._id}/entries/${joinRes.body.data.id}/complete`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(completeRes.status).toBe(200);
    const completedEvent = await completedPromise;
    expect(completedEvent.status).toBe('completed');

    // 5. Staff pauses and resumes queue
    const pausedPromise = waitForEvent(patientClient, 'queue:paused');
    await request(app)
      .patch(`/api/queues/${queue._id}/status`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ status: 'paused' });
    const pausedEvent = await pausedPromise;
    expect(pausedEvent.status).toBe('paused');

    const resumedPromise = waitForEvent(patientClient, 'queue:resumed');
    await request(app)
      .patch(`/api/queues/${queue._id}/status`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ status: 'active' });
    const resumedEvent = await resumedPromise;
    expect(resumedEvent.status).toBe('active');

    expect(outsiderReceived).toBe(false);
  });

  it('does not emit events when a mutation fails', async () => {
    const staffClient = await waitForConnect(connectSocket(staffToken));
    await emitWithAck(staffClient, 'queue:join', {
      queueId: queue._id.toString(),
    });

    let emitted = false;
    staffClient.on('queue:updated', () => {
      emitted = true;
    });

    // Unauthorized outsider attempts to call next
    const failedCall = await request(app)
      .post(`/api/queues/${queue._id}/next`)
      .set('Authorization', `Bearer ${outsiderToken}`);
    expect(failedCall.status).toBe(403);

    // Calling next on empty queue fails with 409
    const emptyCall = await request(app)
      .post(`/api/queues/${queue._id}/next`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(emptyCall.status).toBe(409);

    await new Promise((r) => setTimeout(r, 100));
    expect(emitted).toBe(false);
  });

  it('recovers latest queue state via REST snapshot after disconnection and reconnect', async () => {
    const staffClient = await waitForConnect(connectSocket(staffToken));
    await emitWithAck(staffClient, 'queue:join', {
      queueId: queue._id.toString(),
    });

    // Simulate temporary disconnect
    staffClient.disconnect();

    // Mutation happens while disconnected
    const joinRes = await request(app)
      .post(`/api/queues/${queue._id}/entries`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ idempotencyKey: 'reconnect-sync-key' });
    expect(joinRes.status).toBe(201);

    // Reconnect and re-subscribe idempotently
    const reconnectedClient = await waitForConnect(connectSocket(staffToken));
    const reJoinAck = await emitWithAck(reconnectedClient, 'queue:join', {
      queueId: queue._id.toString(),
    });
    expect(reJoinAck.ok).toBe(true);

    // Fetch authoritative snapshot from REST API
    const snapshotRes = await request(app)
      .get(`/api/queues/${queue._id}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(snapshotRes.status).toBe(200);
    expect(snapshotRes.body.data.entries).toHaveLength(1);
    expect(snapshotRes.body.data.entries[0].id).toBe(joinRes.body.data.id);
    expect(snapshotRes.body.data.entries[0].tokenNumber).toBe(1);
  });
});
