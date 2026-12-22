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

describe('Phase 6: Discovery, History, Metrics & Admin Clinic APIs', () => {
  let mongoServer;
  let adminUser;
  let otherAdmin;
  let staffUser;
  let patientUser;
  let otherPatient;

  let adminToken;
  let otherAdminToken;
  let staffToken;
  let patientToken;
  let guestToken;

  function tokenFor(user) {
    return jwt.sign(
      { sub: user._id.toString(), role: user.role, isGuest: false },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );
  }

  beforeAll(async () => {
    process.env.JWT_SECRET = 'test-phase6-jwt-secret';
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
    [adminUser, otherAdmin, staffUser, patientUser, otherPatient] =
      await User.create([
        {
          name: 'Admin One',
          email: 'admin1@clinic.test',
          passwordHash,
          role: 'admin',
        },
        {
          name: 'Admin Two',
          email: 'admin2@clinic.test',
          passwordHash,
          role: 'admin',
        },
        {
          name: 'Staff One',
          email: 'staff1@clinic.test',
          passwordHash,
          role: 'staff',
        },
        {
          name: 'Patient One',
          email: 'patient1@clinic.test',
          passwordHash,
          role: 'patient',
        },
        {
          name: 'Patient Two',
          email: 'patient2@clinic.test',
          passwordHash,
          role: 'patient',
        },
      ]);

    adminToken = tokenFor(adminUser);
    otherAdminToken = tokenFor(otherAdmin);
    staffToken = tokenFor(staffUser);
    patientToken = tokenFor(patientUser);
    guestToken = jwt.sign(
      {
        sub: 'guest_phase6-test',
        role: 'guest',
        isGuest: true,
        displayName: 'Guest Test',
      },
      process.env.JWT_SECRET,
      { expiresIn: '1h' }
    );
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

  describe('Clinic-code discovery', () => {
    it('discovers an active clinic and its active queue without leaking sensitive fields', async () => {
      const clinic = await Clinic.create({
        name: 'Sunrise Medical',
        address: '100 Health Way',
        clinicCode: 'SUN01',
        owner: adminUser._id,
        staff: [staffUser._id],
        isActive: true,
      });
      const queue = await Queue.create({
        clinic: clinic._id,
        queueDate: new Date('2026-12-22T00:00:00.000Z'),
        status: 'active',
      });

      const res = await request(app).get('/api/clinics/code/sun01');
      expect(res.status).toBe(200);
      expect(res.body.data.clinic).toEqual({
        id: clinic._id.toString(),
        name: 'Sunrise Medical',
        address: '100 Health Way',
        clinicCode: 'SUN01',
        isActive: true,
      });
      expect(res.body.data.clinic.owner).toBeUndefined();
      expect(res.body.data.clinic.staff).toBeUndefined();
      expect(res.body.data.activeQueue.id).toBe(queue._id.toString());
    });

    it('rejects unknown and inactive clinic codes', async () => {
      await Clinic.create({
        name: 'Closed Clinic',
        address: '200 Old Rd',
        clinicCode: 'OLD01',
        owner: adminUser._id,
        isActive: false,
      });

      const missingRes = await request(app).get('/api/clinics/code/NOPE99');
      expect(missingRes.status).toBe(404);

      const inactiveRes = await request(app).get('/api/clinics/code/OLD01');
      expect(inactiveRes.status).toBe(409);
    });
  });

  describe('Registered patient queue history', () => {
    it('returns isolated, paginated history for the authenticated patient only', async () => {
      const clinic = await Clinic.create({
        name: 'History Clinic',
        address: '123 Care Blvd',
        clinicCode: 'HIST1',
        owner: adminUser._id,
      });
      const q1 = await Queue.create({
        clinic: clinic._id,
        queueDate: new Date('2026-12-20T00:00:00.000Z'),
      });
      const q2 = await Queue.create({
        clinic: clinic._id,
        queueDate: new Date('2026-12-21T00:00:00.000Z'),
      });
      const q3 = await Queue.create({
        clinic: clinic._id,
        queueDate: new Date('2026-12-22T00:00:00.000Z'),
      });

      await QueueEntry.create([
        {
          queue: q1._id,
          tokenNumber: 1,
          patient: patientUser._id,
          status: 'completed',
        },
        {
          queue: q2._id,
          tokenNumber: 2,
          patient: patientUser._id,
          status: 'cancelled',
        },
        {
          queue: q3._id,
          tokenNumber: 3,
          patient: patientUser._id,
          status: 'no_show',
        },
        {
          queue: q3._id,
          tokenNumber: 4,
          patient: otherPatient._id,
          status: 'completed',
        },
        {
          queue: q3._id,
          tokenNumber: 5,
          guestDisplayName: 'Walk-in Guest',
          status: 'completed',
        },
      ]);

      const page1 = await request(app)
        .get('/api/patients/me/queue-history?page=1&limit=2')
        .set('Authorization', `Bearer ${patientToken}`);

      expect(page1.status).toBe(200);
      expect(page1.body.data.entries).toHaveLength(2);
      expect(page1.body.data.pagination).toEqual({
        page: 1,
        limit: 2,
        total: 3,
        pages: 2,
      });
      expect(page1.body.data.entries[0].clinicName).toBe('History Clinic');

      // Guests are blocked from patient history
      const guestRes = await request(app)
        .get('/api/patients/me/queue-history')
        .set('Authorization', `Bearer ${guestToken}`);
      expect(guestRes.status).toBe(403);
    });
  });

  describe('Patients-ahead & queue metrics', () => {
    it('calculates patientsAhead and returns staff-only queue stats', async () => {
      const clinic = await Clinic.create({
        name: 'Metrics Clinic',
        address: '50 Stats St',
        clinicCode: 'STAT1',
        owner: adminUser._id,
        staff: [staffUser._id],
      });
      const queue = await Queue.create({
        clinic: clinic._id,
        queueDate: new Date('2026-12-22T00:00:00.000Z'),
      });

      const [e1, e2, e3] = await QueueEntry.create([
        { queue: queue._id, tokenNumber: 1, guestDisplayName: 'G1', status: 'serving' },
        { queue: queue._id, tokenNumber: 2, guestDisplayName: 'G2', status: 'waiting' },
        { queue: queue._id, tokenNumber: 3, patient: patientUser._id, status: 'waiting' },
        { queue: queue._id, tokenNumber: 4, guestDisplayName: 'G4', status: 'completed' },
        { queue: queue._id, tokenNumber: 5, guestDisplayName: 'G5', status: 'cancelled' },
      ]);

      expect(e1.tokenNumber).toBe(1);
      expect(e2.tokenNumber).toBe(2);

      // Patient sees patientsAhead = 1 (e2 is waiting ahead of e3)
      const entryRes = await request(app)
        .get(`/api/queues/${queue._id}/entries/${e3._id}`)
        .set('Authorization', `Bearer ${patientToken}`);
      expect(entryRes.status).toBe(200);
      expect(entryRes.body.data.patientsAhead).toBe(1);

      // Patient and guest are blocked from queue stats
      const patientStats = await request(app)
        .get(`/api/queues/${queue._id}/stats`)
        .set('Authorization', `Bearer ${patientToken}`);
      expect(patientStats.status).toBe(403);

      // Authorized staff gets accurate aggregated counts
      const staffStats = await request(app)
        .get(`/api/queues/${queue._id}/stats`)
        .set('Authorization', `Bearer ${staffToken}`);
      expect(staffStats.status).toBe(200);
      expect(staffStats.body.data.counts).toEqual({
        waiting: 2,
        called: 0,
        serving: 1,
        completed: 1,
        cancelled: 1,
        no_show: 0,
        total: 5,
      });
      expect(staffStats.body.data.currentlyServing.tokenNumber).toBe(1);
      expect(staffStats.body.data.nextWaiting.tokenNumber).toBe(2);
    });
  });

  describe('Admin clinic management & staff assignment', () => {
    it('allows admin to create, list, update, activate/deactivate, and manage staff', async () => {
      // Create clinic
      const createRes = await request(app)
        .post('/api/clinics')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Metro Diagnostics',
          address: '10 Center Plaza',
          clinicCode: 'metro1',
        });
      expect(createRes.status).toBe(201);
      expect(createRes.body.data.clinicCode).toBe('METRO1');
      const clinicId = createRes.body.data.id;

      // List clinics (only owned by adminUser)
      const listRes = await request(app)
        .get('/api/clinics')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data).toHaveLength(1);

      // Other admin cannot access or update this clinic
      const otherAdminUpdate = await request(app)
        .patch(`/api/clinics/${clinicId}`)
        .set('Authorization', `Bearer ${otherAdminToken}`)
        .send({ name: 'Hijacked' });
      expect(otherAdminUpdate.status).toBe(403);

      // Update clinic details & status
      const updateRes = await request(app)
        .patch(`/api/clinics/${clinicId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Metro Diagnostics Updated' });
      expect(updateRes.status).toBe(200);
      expect(updateRes.body.data.name).toBe('Metro Diagnostics Updated');

      const deactivateRes = await request(app)
        .patch(`/api/clinics/${clinicId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: false });
      expect(deactivateRes.status).toBe(200);
      expect(deactivateRes.body.data.isActive).toBe(false);

      // Assign staff (validates role and prevents duplicates)
      const assignPatientRes = await request(app)
        .post(`/api/clinics/${clinicId}/staff`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ email: patientUser.email });
      expect(assignPatientRes.status).toBe(400);

      const assignStaffRes = await request(app)
        .post(`/api/clinics/${clinicId}/staff`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ email: staffUser.email });
      expect(assignStaffRes.status).toBe(200);
      expect(assignStaffRes.body.data.staff).toHaveLength(1);

      const duplicateAssign = await request(app)
        .post(`/api/clinics/${clinicId}/staff`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ email: staffUser.email });
      expect(duplicateAssign.status).toBe(409);

      // Remove staff
      const removeRes = await request(app)
        .delete(`/api/clinics/${clinicId}/staff/${staffUser._id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(removeRes.status).toBe(200);
      expect(removeRes.body.data.staff).toHaveLength(0);
    });

    it('blocks non-admin users from administrative clinic endpoints', async () => {
      const staffAttempt = await request(app)
        .post('/api/clinics')
        .set('Authorization', `Bearer ${staffToken}`)
        .send({
          name: 'Unauthorized Clinic',
          address: '123 Fake St',
          clinicCode: 'FAKE01',
        });
      expect(staffAttempt.status).toBe(403);

      const patientAttempt = await request(app)
        .get('/api/clinics')
        .set('Authorization', `Bearer ${patientToken}`);
      expect(patientAttempt.status).toBe(403);
    });
  });
});
