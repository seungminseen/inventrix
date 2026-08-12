import { describe, it, expect } from 'vitest';
import { createTestDb } from './helpers/testDb.js';
import { makeAgent } from './helpers/testApp.js';

describe('smoke: pg-mem harness', () => {
  it('runs migrations + seed and serves products', async () => {
    const { db } = await createTestDb();
    const res = await makeAgent(db).get('/api/products');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body).toHaveLength(24);
    // Money is a string (IC-1 / FR-2a).
    expect(typeof res.body[0].price).toBe('string');
  });

  it('health is always 200 without touching the db', async () => {
    const { db } = await createTestDb({ seed: false });
    const res = await makeAgent(db).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});
