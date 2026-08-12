import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers/testDb.js';
import { makeAgent, login, ADMIN, CUSTOMER } from './helpers/testApp.js';
import type { Db } from '../src/db/pool.js';

let db: Db;
beforeEach(async () => {
  db = (await createTestDb()).db;
});

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('GET /api/products', () => {
  it('lists 24 seeded products with string money and ISO created_at', async () => {
    const res = await makeAgent(db).get('/api/products');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(24);
    const p = res.body[0];
    expect(typeof p.price).toBe('string');
    expect(p.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('returns a single product, 400 for a bad id, 404 for a missing id', async () => {
    const ok = await makeAgent(db).get('/api/products/2');
    expect(ok.status).toBe(200);
    expect(ok.body.id).toBe(2);

    const bad = await makeAgent(db).get('/api/products/abc');
    expect(bad.status).toBe(400);

    const missing = await makeAgent(db).get('/api/products/9999');
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ error: 'Product not found' });
  });
});

describe('write access control', () => {
  it('requires a token (401) and admin role (403)', async () => {
    const anon = await makeAgent(db).post('/api/products').send({ name: 'X', price: 1 });
    expect(anon.status).toBe(401);

    const customerToken = await login(db, CUSTOMER.email, CUSTOMER.password);
    const forbidden = await makeAgent(db)
      .post('/api/products')
      .set(bearer(customerToken))
      .send({ name: 'X', price: 1, stock: 1 });
    expect(forbidden.status).toBe(403);
  });
});

describe('admin product lifecycle', () => {
  it('creates, updates, and soft-deletes a product', async () => {
    const token = await login(db, ADMIN.email, ADMIN.password);

    const created = await makeAgent(db)
      .post('/api/products')
      .set(bearer(token))
      .send({ name: 'Gadget', description: 'A gadget', price: 12.5, stock: 7, image_url: '/images/g.png' });
    expect(created.status).toBe(201);
    expect(created.body.price).toBe('12.50');
    const id = created.body.id;

    const updated = await makeAgent(db)
      .put(`/api/products/${id}`)
      .set(bearer(token))
      .send({ name: 'Gadget v2', description: 'better', price: 20, stock: 3, image_url: '/images/g.png' });
    expect(updated.status).toBe(200);
    expect(updated.body.name).toBe('Gadget v2');
    expect(updated.body.price).toBe('20.00');

    const del = await makeAgent(db).delete(`/api/products/${id}`).set(bearer(token));
    expect(del.status).toBe(204);

    // Soft-deleted: excluded from catalog and 404 on direct fetch.
    const list = await makeAgent(db).get('/api/products');
    expect(list.body.find((p: { id: number }) => p.id === id)).toBeUndefined();
    const fetch = await makeAgent(db).get(`/api/products/${id}`);
    expect(fetch.status).toBe(404);

    // Deleting again is a 404.
    const delAgain = await makeAgent(db).delete(`/api/products/${id}`).set(bearer(token));
    expect(delAgain.status).toBe(404);
  });

  it('rejects invalid product input with 400', async () => {
    const token = await login(db, ADMIN.email, ADMIN.password);
    const res = await makeAgent(db)
      .post('/api/products')
      .set(bearer(token))
      .send({ description: 'no name', price: -5 });
    expect(res.status).toBe(400);
  });
});

describe('POST /api/products/generate-image', () => {
  it('returns the generated image url (stubbed generator)', async () => {
    const token = await login(db, ADMIN.email, ADMIN.password);
    const agent = makeAgent(db, {
      imageGenerator: { generate: async () => '/images/123-widget.png' },
    });
    const res = await agent
      .post('/api/products/generate-image')
      .set(bearer(token))
      .send({ productName: 'Widget', description: 'shiny' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ imageUrl: '/images/123-widget.png' });
  });
});
