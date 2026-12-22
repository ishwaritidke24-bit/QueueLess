import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import app from '../app.js';
import { errorHandler } from '../middleware/error.middleware.js';

describe('QueueLess Express application', () => {
  const originalNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
  });

  describe('GET /api/health', () => {
    it('returns HTTP 200 with success=true and an ISO timestamp', async () => {
      const res = await request(app).get('/api/health');

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('QueueLess API is running');
      expect(typeof res.body.timestamp).toBe('string');
      expect(new Date(res.body.timestamp).toISOString()).toBe(res.body.timestamp);
    });
  });

  describe('404 and error handling', () => {
    it('returns HTTP 404 with standard error JSON for unknown routes', async () => {
      const res = await request(app).get('/api/non-existent-route');

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(typeof res.body.message).toBe('string');
      expect(res.body.message).toContain('Route not found');
    });

    it('returns structured JSON for malformed JSON payloads', async () => {
      const res = await request(app)
        .post('/api/health')
        .set('Content-Type', 'application/json')
        .send('{"invalidJson": ');

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(typeof res.body.message).toBe('string');
    });

    it('hides internal error messages and stack traces in production', async () => {
      process.env.NODE_ENV = 'production';
      const testApp = express();
      testApp.get('/boom', () => {
        throw new Error('Sensitive database details');
      });
      testApp.use(errorHandler);

      const res = await request(testApp).get('/boom');

      expect(res.status).toBe(500);
      expect(res.body).toEqual({
        success: false,
        message: 'Internal server error',
      });
      expect(res.body.stack).toBeUndefined();
    });

    it('includes error message and stack trace in development', async () => {
      process.env.NODE_ENV = 'development';
      const testApp = express();
      testApp.get('/boom', () => {
        throw new Error('Detailed dev error');
      });
      testApp.use(errorHandler);

      const res = await request(testApp).get('/boom');

      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Detailed dev error');
      expect(typeof res.body.stack).toBe('string');
    });
  });
});
