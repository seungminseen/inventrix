import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers/testDb.js';
import { makeAgent, ADMIN } from './helpers/testApp.js';
import type { Db } from '../src/db/pool.js';

let db: Db;
beforeEach(async () => {
  db = (await createTestDb()).db;
});

describe('POST /api/auth/login', () => {
  it('returns a token and user (without password) for valid credentials', async () => {
    const res = await makeAgent(db).post('/api/auth/login').send(ADMIN);
    expect(res.status).toBe(200);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.user).toMatchObject({ email: ADMIN.email, role: 'admin', name: 'Admin User' });
    expect(res.body.user.password).toBeUndefined();
  });

  it('rejects a wrong password with 401', async () => {
    const res = await makeAgent(db).post('/api/auth/login').send({ email: ADMIN.email, password: 'nope' });
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'Invalid credentials' });
  });

  it('rejects a malformed email with 400 and field details', async () => {
    const res = await makeAgent(db).post('/api/auth/login').send({ email: 'not-an-email', password: 'x' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Validation failed');
    expect(Array.isArray(res.body.details)).toBe(true);
  });
});

describe('POST /api/auth/register', () => {
  it('creates a customer and returns a token', async () => {
    const res = await makeAgent(db)
      .post('/api/auth/register')
      .send({ email: 'new@example.com', password: 'secret1', name: 'New User' });
    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.user).toMatchObject({ email: 'new@example.com', role: 'customer', name: 'New User' });
  });

  it('rejects a duplicate email with 400', async () => {
    const res = await makeAgent(db)
      .post('/api/auth/register')
      .send({ email: ADMIN.email, password: 'secret1', name: 'Dupe' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Email already registered' });
  });

  it('rejects a missing name with 400', async () => {
    const res = await makeAgent(db)
      .post('/api/auth/register')
      .send({ email: 'x@example.com', password: 'secret1' });
    expect(res.status).toBe(400);
  });
});
