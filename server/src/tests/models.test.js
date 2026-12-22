import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import Clinic from '../models/clinic.model.js';
import Queue from '../models/queue.model.js';
import QueueEntry from '../models/queueEntry.model.js';
import QueueCounter from '../models/queueCounter.model.js';
import ServiceRecord from '../models/serviceRecord.model.js';
import User from '../models/user.model.js';
import { getNextTokenNumber } from '../services/queueCounter.service.js';

describe('MongoDB Models & Atomic Counter Concurrency', () => {
  let mongoServer;

  beforeAll(async () => {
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

  it('validates clinic ownership and staff access', async () => {
    const passwordHash = await User.hashPassword('Password123!');
    const [admin, staffMember, outsider] = await User.create([
      { name: 'Admin', email: 'admin@clinic.com', passwordHash, role: 'admin' },
      { name: 'Staff', email: 'staff@clinic.com', passwordHash, role: 'staff' },
      { name: 'Outsider', email: 'other@clinic.com', passwordHash, role: 'staff' },
    ]);

    const clinic = await Clinic.create({
      name: 'City Health Clinic',
      address: '123 Main St',
      clinicCode: 'CITY01',
      owner: admin._id,
      staff: [staffMember._id],
    });

    expect(clinic.isOwnedBy(admin._id)).toBe(true);
    expect(clinic.isOwnedBy(staffMember._id)).toBe(false);
    expect(clinic.canAccess({ id: admin._id, role: 'admin', isGuest: false })).toBe(true);
    expect(clinic.canAccess({ id: staffMember._id, role: 'staff', isGuest: false })).toBe(true);
    expect(clinic.canAccess({ id: outsider._id, role: 'staff', isGuest: false })).toBe(false);
    expect(clinic.canAccess({ id: admin._id, role: 'admin', isGuest: true })).toBe(false);
  });

  it('generates unique sequential tokens under concurrent requests', async () => {
    const passwordHash = await User.hashPassword('Password123!');
    const owner = await User.create({
      name: 'Owner',
      email: 'owner@clinic.com',
      passwordHash,
      role: 'admin',
    });
    const clinic = await Clinic.create({
      name: 'Concurrent Clinic',
      address: '456 Oak Ave',
      clinicCode: 'CONC01',
      owner: owner._id,
    });
    const queue = await Queue.create({
      clinic: clinic._id,
      queueDate: new Date('2026-12-22T00:00:00.000Z'),
    });

    const concurrency = 25;
    const tokens = await Promise.all(
      Array.from({ length: concurrency }, () => getNextTokenNumber(queue._id))
    );

    const uniqueTokens = new Set(tokens);
    expect(uniqueTokens.size).toBe(concurrency);
    expect([...uniqueTokens].sort((a, b) => a - b)).toEqual(
      Array.from({ length: concurrency }, (_, i) => i + 1)
    );
  });

  it('prevents duplicate token numbers within the same queue', async () => {
    const passwordHash = await User.hashPassword('Password123!');
    const owner = await User.create({
      name: 'Owner',
      email: 'owner2@clinic.com',
      passwordHash,
      role: 'admin',
    });
    const clinic = await Clinic.create({
      name: 'Unique Token Clinic',
      address: '789 Pine Rd',
      clinicCode: 'UNIQ01',
      owner: owner._id,
    });
    const queue = await Queue.create({
      clinic: clinic._id,
      queueDate: new Date('2026-12-22T00:00:00.000Z'),
    });

    await QueueEntry.create({
      queue: queue._id,
      tokenNumber: 1,
      guestDisplayName: 'Guest One',
    });

    await expect(
      QueueEntry.create({
        queue: queue._id,
        tokenNumber: 1,
        guestDisplayName: 'Guest Two',
      })
    ).rejects.toMatchObject({ code: 11000 });
  });

  it('calculates service duration in ServiceRecord', async () => {
    const passwordHash = await User.hashPassword('Password123!');
    const owner = await User.create({
      name: 'Owner',
      email: 'owner3@clinic.com',
      passwordHash,
      role: 'admin',
    });
    const clinic = await Clinic.create({
      name: 'Duration Clinic',
      address: '101 Elm St',
      clinicCode: 'DURA01',
      owner: owner._id,
    });
    const queue = await Queue.create({
      clinic: clinic._id,
      queueDate: new Date('2026-12-22T00:00:00.000Z'),
    });
    const entry = await QueueEntry.create({
      queue: queue._id,
      tokenNumber: 1,
      guestDisplayName: 'Patient Guest',
    });

    const startedAt = new Date('2026-12-22T10:00:00.000Z');
    const completedAt = new Date('2026-12-22T10:07:30.000Z');

    const record = await ServiceRecord.create({
      queueEntry: entry._id,
      startedAt,
      completedAt,
    });

    expect(record.durationSeconds).toBe(450);
  });
});
