import express from 'express';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import app from '../app.js';
import User from '../models/user.model.js';
import {
  authenticate,
  authorize,
  requireRegisteredUser,
} from '../middleware/auth.middleware.js';
import { errorHandler } from '../middleware/error.middleware.js';

describe('Authentication & Authorization', () => {
  let mongoServer;

  beforeAll(async () => {
    process.env.JWT_SECRET = 'test-jwt-secret-for-auth-suite';
    process.env.JWT_EXPIRES_IN = '1h';
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
  }, 60000);

  afterEach(async () => {
    await User.deleteMany({});
  });

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  describe('POST /api/auth/register', () => {
    it('registers a patient, hashes password, and omits passwordHash', async () => {
      const res = await request(app).post('/api/auth/register').send({
        name: 'Alice Patient',
        email: 'Alice@Example.com',
        password: 'StrongPassword123!',
      });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(typeof res.body.data.token).toBe('string');
      expect(res.body.data.user.email).toBe('alice@example.com');
      expect(res.body.data.user.role).toBe('patient');
      expect(res.body.data.user.passwordHash).toBeUndefined();

      const stored = await User.findOne({ email: 'alice@example.com' }).select(
        '+passwordHash'
      );
      expect(stored).not.toBeNull();
      expect(stored.passwordHash).not.toBe('StrongPassword123!');
      expect(await stored.comparePassword('StrongPassword123!')).toBe(true);
    });

    it('rejects duplicate email registration with HTTP 409', async () => {
      await request(app).post('/api/auth/register').send({
        name: 'Alice Patient',
        email: 'alice@example.com',
        password: 'StrongPassword123!',
      });

      const res = await request(app).post('/api/auth/register').send({
        name: 'Alice Clone',
        email: 'alice@example.com',
        password: 'AnotherPassword123!',
      });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
    });

    it('rejects privileged role assignment and invalid input via Zod', async () => {
      const res = await request(app).post('/api/auth/register').send({
        name: 'Eve',
        email: 'not-an-email',
        password: 'short',
        role: 'admin',
      });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(Array.isArray(res.body.details)).toBe(true);
    });
  });

  describe('POST /api/auth/login', () => {
    beforeAll(async () => {
      // Ensure clean state before login suite
      await User.deleteMany({});
    });

    it('logs in with valid credentials and returns JWT without passwordHash', async () => {
      await request(app).post('/api/auth/register').send({
        name: 'Bob Patient',
        email: 'bob@example.com',
        password: 'CorrectPassword123!',
      });

      const res = await request(app).post('/api/auth/login').send({
        email: 'bob@example.com',
        password: 'CorrectPassword123!',
      });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(typeof res.body.data.token).toBe('string');
      expect(res.body.data.user.email).toBe('bob@example.com');
      expect(res.body.data.user.passwordHash).toBeUndefined();
    });

    it('rejects incorrect password with HTTP 401', async () => {
      await request(app).post('/api/auth/register').send({
        name: 'Bob Patient',
        email: 'bob@example.com',
        password: 'CorrectPassword123!',
      });

      const res = await request(app).post('/api/auth/login').send({
        email: 'bob@example.com',
        password: 'WrongPassword!',
      });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });
  });

  describe('POST /api/auth/guest', () => {
    it('issues a restricted guest JWT', async () => {
      const res = await request(app).post('/api/auth/guest').send({
        displayName: 'Walk-in Guest',
      });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(typeof res.body.data.token).toBe('string');
      expect(res.body.data.guest.role).toBe('guest');
      expect(res.body.data.guest.isGuest).toBe(true);
      expect(res.body.data.guest.displayName).toBe('Walk-in Guest');
    });
  });

  describe('JWT & Role-Based Access Middleware', () => {
    function createProtectedTestApp() {
      const testApp = express();
      testApp.get(
        '/registered-only',
        authenticate,
        requireRegisteredUser,
        (req, res) => res.json({ success: true, user: req.user })
      );
      testApp.get(
        '/staff-only',
        authenticate,
        authorize('staff', 'admin'),
        (req, res) => res.json({ success: true, user: req.user })
      );
      testApp.use(errorHandler);
      return testApp;
    }

    it('rejects missing or invalid JWT with HTTP 401', async () => {
      const testApp = createProtectedTestApp();

      const missingRes = await request(testApp).get('/staff-only');
      expect(missingRes.status).toBe(401);

      const invalidRes = await request(testApp)
        .get('/staff-only')
        .set('Authorization', 'Bearer invalid.jwt.token');
      expect(invalidRes.status).toBe(401);
    });

    it('blocks guests from registered-only and staff/admin routes with HTTP 403', async () => {
      const testApp = createProtectedTestApp();
      const guestRes = await request(app).post('/api/auth/guest').send({
        displayName: 'Guest User',
      });
      const guestToken = guestRes.body.data.token;

      const regRes = await request(testApp)
        .get('/registered-only')
        .set('Authorization', `Bearer ${guestToken}`);
      expect(regRes.status).toBe(403);

      const staffRes = await request(testApp)
        .get('/staff-only')
        .set('Authorization', `Bearer ${guestToken}`);
      expect(staffRes.status).toBe(403);
    });

    it('enforces role permissions for patient vs staff vs admin', async () => {
      const testApp = createProtectedTestApp();

      const patientReg = await request(app).post('/api/auth/register').send({
        name: 'Pat',
        email: 'pat@example.com',
        password: 'Password123!',
      });
      const patientToken = patientReg.body.data.token;

      const passwordHash = await User.hashPassword('StaffPass123!');
      await User.create({
        name: 'Sam Staff',
        email: 'staff@example.com',
        passwordHash,
        role: 'staff',
      });
      const staffLogin = await request(app).post('/api/auth/login').send({
        email: 'staff@example.com',
        password: 'StaffPass123!',
      });
      const staffToken = staffLogin.body.data.token;

      const patientAccess = await request(testApp)
        .get('/staff-only')
        .set('Authorization', `Bearer ${patientToken}`);
      expect(patientAccess.status).toBe(403);

      const staffAccess = await request(testApp)
        .get('/staff-only')
        .set('Authorization', `Bearer ${staffToken}`);
      expect(staffAccess.status).toBe(200);
      expect(staffAccess.body.user.role).toBe('staff');
    });
  });
});
