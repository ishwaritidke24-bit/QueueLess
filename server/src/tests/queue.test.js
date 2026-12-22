import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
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

describe('Queue management API', () => {
  let mongoServer;
  let owner;
  let staff;
  let patient;
  let otherPatient;
  let outsider;
  let clinic;
  let ownerToken;
  let staffToken;
  let patientToken;
  let otherPatientToken;
  let outsiderToken;

  function tokenFor(user) {
    return jwt.sign(
      { sub: user._id.toString(), role: user.role, isGuest: false },
      process.env.JWT_SECRET
    );
  }

  async function createQueue(overrides = {}) {
    const response = await request(app)
      .post(`/api/queues/clinics/${clinic._id}/queues`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        queueDate: '2026-12-22T10:00:00.000Z',
        ...overrides,
      });
    return response;
  }

  async function makeQueueEntry(queue, values = {}) {
    const tokenNumber = values.tokenNumber ?? 1;
    return QueueEntry.create({
      queue: queue._id,
      tokenNumber,
      guestDisplayName: `Guest ${tokenNumber}`,
      ...values,
    });
  }

  beforeAll(async () => {
    process.env.JWT_SECRET = 'test-queue-jwt-secret';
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
  }, 60000);

  beforeEach(async () => {
    const passwordHash = await User.hashPassword('Password123!');
    [owner, staff, patient, otherPatient, outsider] = await User.create([
      {
        name: 'Clinic Owner',
        email: 'owner@queue.test',
        passwordHash,
        role: 'admin',
      },
      {
        name: 'Clinic Staff',
        email: 'staff@queue.test',
        passwordHash,
        role: 'staff',
      },
      {
        name: 'Patient One',
        email: 'patient@queue.test',
        passwordHash,
        role: 'patient',
      },
      {
        name: 'Patient Two',
        email: 'patient2@queue.test',
        passwordHash,
        role: 'patient',
      },
      {
        name: 'Other Clinic Staff',
        email: 'outsider@queue.test',
        passwordHash,
        role: 'staff',
      },
    ]);
    clinic = await Clinic.create({
      name: 'Queue Test Clinic',
      address: '100 Test Street',
      clinicCode: 'QUEUETEST',
      owner: owner._id,
      staff: [staff._id],
    });
    ownerToken = tokenFor(owner);
    staffToken = tokenFor(staff);
    patientToken = tokenFor(patient);
    otherPatientToken = tokenFor(otherPatient);
    outsiderToken = tokenFor(outsider);
  });

  afterEach(async () => {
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
    await mongoose.disconnect();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  it('creates one queue per clinic and UTC date', async () => {
    const created = await createQueue();
    expect(created.status).toBe(201);
    expect(created.body.success).toBe(true);
    expect(created.body.data.queueDate).toBe('2026-12-22T00:00:00.000Z');

    const duplicate = await createQueue({
      queueDate: '2026-12-22T22:30:00.000Z',
    });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.success).toBe(false);
  });

  it('denies staff from managing another clinic queue', async () => {
    const denied = await request(app)
      .post(`/api/queues/clinics/${clinic._id}/queues`)
      .set('Authorization', `Bearer ${outsiderToken}`)
      .send({});
    expect(denied.status).toBe(403);
    expect(denied.body.success).toBe(false);
  });

  it('joins registered patients without trusting client identity fields', async () => {
    const queueResponse = await createQueue();
    const queueId = queueResponse.body.data._id;
    const joined = await request(app)
      .post(`/api/queues/${queueId}/entries`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({
        idempotencyKey: 'registered-patient-key-1',
        patientId: otherPatient._id.toString(),
        role: 'admin',
      });

    expect(joined.status).toBe(400);
    expect(joined.body.success).toBe(false);

    const validJoin = await request(app)
      .post(`/api/queues/${queueId}/entries`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ idempotencyKey: 'registered-patient-key-2' });
    expect(validJoin.status).toBe(201);
    expect(validJoin.body.data.tokenNumber).toBe(1);
    expect(validJoin.body.data.displayName).toBe('Patient One');

    const storedEntry = await QueueEntry.findById(validJoin.body.data.id);
    expect(storedEntry.patient.toString()).toBe(patient._id.toString());
  });

  it('joins guests and restricts entry access to the guest identity', async () => {
    const queueResponse = await createQueue();
    const queueId = queueResponse.body.data._id;
    const guestToken = jwt.sign(
      {
        sub: 'guest_queue_test_one',
        role: 'guest',
        isGuest: true,
        displayName: 'Walk-in Guest',
      },
      process.env.JWT_SECRET
    );
    const otherGuestToken = jwt.sign(
      {
        sub: 'guest_queue_test_two',
        role: 'guest',
        isGuest: true,
        displayName: 'Other Guest',
      },
      process.env.JWT_SECRET
    );

    const joined = await request(app)
      .post(`/api/queues/${queueId}/entries`)
      .set('Authorization', `Bearer ${guestToken}`)
      .send({ idempotencyKey: 'guest-idempotency-key-1' });
    expect(joined.status).toBe(201);
    expect(joined.body.data.displayName).toBe('Walk-in Guest');

    const ownEntry = await request(app)
      .get(`/api/queues/${queueId}/entries/${joined.body.data.id}`)
      .set('Authorization', `Bearer ${guestToken}`);
    expect(ownEntry.status).toBe(200);

    const otherEntry = await request(app)
      .get(`/api/queues/${queueId}/entries/${joined.body.data.id}`)
      .set('Authorization', `Bearer ${otherGuestToken}`);
    expect(otherEntry.status).toBe(403);
  });

  it('returns the same entry for an idempotent retry and rejects key reuse by another patient', async () => {
    const queueResponse = await createQueue();
    const queueId = queueResponse.body.data._id;
    const first = await request(app)
      .post(`/api/queues/${queueId}/entries`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ idempotencyKey: 'same-request-idempotency-key' });
    const retry = await request(app)
      .post(`/api/queues/${queueId}/entries`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ idempotencyKey: 'same-request-idempotency-key' });
    const otherOwner = await request(app)
      .post(`/api/queues/${queueId}/entries`)
      .set('Authorization', `Bearer ${otherPatientToken}`)
      .send({ idempotencyKey: 'same-request-idempotency-key' });

    expect(first.status).toBe(201);
    expect(retry.status).toBe(200);
    expect(retry.body.data.id).toBe(first.body.data.id);
    expect(otherOwner.status).toBe(409);
  });

  it('calls the next waiting patient in token order and blocks a second active call', async () => {
    const queueResponse = await createQueue();
    const queueId = queueResponse.body.data._id;
    await makeQueueEntry(await Queue.findById(queueId), { tokenNumber: 2 });
    await makeQueueEntry(await Queue.findById(queueId), { tokenNumber: 1 });

    const called = await request(app)
      .post(`/api/queues/${queueId}/next`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(called.status).toBe(200);
    expect(called.body.data.tokenNumber).toBe(1);
    expect(called.body.data.status).toBe('called');

    const secondCall = await request(app)
      .post(`/api/queues/${queueId}/next`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(secondCall.status).toBe(409);
  });

  it('enforces queue and entry state transitions', async () => {
    const queueResponse = await createQueue();
    const queueId = queueResponse.body.data._id;
    const paused = await request(app)
      .patch(`/api/queues/${queueId}/status`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ status: 'paused' });
    expect(paused.status).toBe(200);

    const invalidCall = await request(app)
      .post(`/api/queues/${queueId}/next`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(invalidCall.status).toBe(409);

    const resumed = await request(app)
      .patch(`/api/queues/${queueId}/status`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ status: 'active' });
    expect(resumed.status).toBe(200);

    const joined = await request(app)
      .post(`/api/queues/${queueId}/entries`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ idempotencyKey: 'transition-test-join-key' });
    const entryId = joined.body.data.id;

    const invalidServing = await request(app)
      .patch(`/api/queues/${queueId}/entries/${entryId}/serving`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(invalidServing.status).toBe(409);

    const called = await request(app)
      .post(`/api/queues/${queueId}/next`)
      .set('Authorization', `Bearer ${staffToken}`);
    const serving = await request(app)
      .patch(`/api/queues/${queueId}/entries/${entryId}/serving`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(called.status).toBe(200);
    expect(serving.status).toBe(200);
    expect(serving.body.data.status).toBe('serving');

    const completed = await request(app)
      .patch(`/api/queues/${queueId}/entries/${entryId}/complete`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(completed.status).toBe(200);
    expect(completed.body.data.status).toBe('completed');

    const duplicateComplete = await request(app)
      .patch(`/api/queues/${queueId}/entries/${entryId}/complete`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(duplicateComplete.status).toBe(409);
  });

  it('allows only the entry owner to cancel a waiting entry and marks called entries no-show', async () => {
    const queueResponse = await createQueue();
    const queueId = queueResponse.body.data._id;
    const cancelledJoin = await request(app)
      .post(`/api/queues/${queueId}/entries`)
      .set('Authorization', `Bearer ${patientToken}`)
      .send({ idempotencyKey: 'cancel-owner-test-key' });
    const deniedCancel = await request(app)
      .patch(`/api/queues/${queueId}/entries/${cancelledJoin.body.data.id}/cancel`)
      .set('Authorization', `Bearer ${otherPatientToken}`);
    expect(deniedCancel.status).toBe(404);

    const cancelled = await request(app)
      .patch(`/api/queues/${queueId}/entries/${cancelledJoin.body.data.id}/cancel`)
      .set('Authorization', `Bearer ${patientToken}`);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.status).toBe('cancelled');

    const noShowJoin = await request(app)
      .post(`/api/queues/${queueId}/entries`)
      .set('Authorization', `Bearer ${otherPatientToken}`)
      .send({ idempotencyKey: 'no-show-owner-test-key' });
    await request(app)
      .post(`/api/queues/${queueId}/next`)
      .set('Authorization', `Bearer ${staffToken}`);
    const noShow = await request(app)
      .patch(
        `/api/queues/${queueId}/entries/${noShowJoin.body.data.id}/no-show`
      )
      .set('Authorization', `Bearer ${staffToken}`);
    expect(noShow.status).toBe(200);
    expect(noShow.body.data.status).toBe('no_show');
  });

  it('uses the latest ten completed service durations and labels ETAs as estimates', async () => {
    const queueResponse = await createQueue();
    const queue = await Queue.findById(queueResponse.body.data._id);
    const durations = Array.from({ length: 10 }, (_, index) => (index + 1) * 60);
    const baseTime = new Date('2026-12-22T08:00:00.000Z');

    for (let index = 0; index < durations.length; index += 1) {
      const entry = await makeQueueEntry(queue, {
        tokenNumber: index + 1,
        status: 'completed',
      });
      const startedAt = new Date(baseTime.getTime() + index * 1000);
      await ServiceRecord.create({
        queueEntry: entry._id,
        startedAt,
        completedAt: new Date(startedAt.getTime() + durations[index] * 1000),
      });
    }

    await makeQueueEntry(queue, {
      tokenNumber: 11,
      status: 'waiting',
    });
    const waiting = await makeQueueEntry(queue, {
      tokenNumber: 12,
      status: 'waiting',
    });
    const current = await request(app)
      .get(`/api/queues/${queue._id}`)
      .set('Authorization', `Bearer ${staffToken}`);

    expect(current.status).toBe(200);
    expect(current.body.data.entries).toHaveLength(2);
    const patientEstimate = current.body.data.entries.find(
      (entry) => entry.id === waiting._id.toString()
    );
    expect(patientEstimate.estimatedWaitMinutes).toBe(6);
    expect(patientEstimate.estimateSource).toBe(
      'recent-completed-services'
    );
    expect(patientEstimate.isEstimate).toBe(true);
    expect(patientEstimate.guaranteed).toBe(false);
  });

  it('falls back to the configured queue average when fewer than ten records exist', async () => {
    const queueResponse = await createQueue({ averageServiceDuration: 7.5 });
    const queue = await Queue.findById(queueResponse.body.data._id);
    const completed = await makeQueueEntry(queue, {
      tokenNumber: 1,
      status: 'completed',
    });
    await ServiceRecord.create({
      queueEntry: completed._id,
      startedAt: new Date('2026-12-22T08:00:00.000Z'),
      completedAt: new Date('2026-12-22T08:02:00.000Z'),
    });
    await makeQueueEntry(queue, { tokenNumber: 2, status: 'waiting' });
    const waiting = await makeQueueEntry(queue, {
      tokenNumber: 3,
      status: 'waiting',
    });

    const current = await request(app)
      .get(`/api/queues/${queue._id}`)
      .set('Authorization', `Bearer ${staffToken}`);

    expect(current.status).toBe(200);
    const patientEstimate = current.body.data.entries.find(
      (entry) => entry.id === waiting._id.toString()
    );
    expect(patientEstimate.estimatedWaitMinutes).toBe(8);
    expect(patientEstimate.estimateSource).toBe(
      'configured-average'
    );
  });
});
