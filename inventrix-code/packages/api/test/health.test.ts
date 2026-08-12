import { describe, it, expect } from 'vitest';
import { createTestDb } from './helpers/testDb.js';
import { makeAgent } from './helpers/testApp.js';
import type { Db } from '../src/db/pool.js';

describe('health and readiness', () => {
  it('GET /health is 200 and never queries the db', async () => {
    const { db } = await createTestDb({ seed: false });
    const res = await makeAgent(db).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('GET /ready is 200 when the db is reachable', async () => {
    const { db } = await createTestDb({ seed: false });
    const res = await makeAgent(db).get('/ready');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'healthy', db: 'connected' });
  });

  it('GET /ready is 503 when the db is unreachable', async () => {
    const brokenDb: Db = {
      query: async () => {
        throw new Error('db down');
      },
      withTransaction: async () => {
        throw new Error('db down');
      },
      close: async () => {},
    };
    const res = await makeAgent(brokenDb).get('/ready');
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: 'unhealthy', db: 'disconnected' });
  });
});
