import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers/testDb.js';
import { makeAgent, login, ADMIN, CUSTOMER } from './helpers/testApp.js';
import type { Db } from '../src/db/pool.js';

let db: Db;
beforeEach(async () => {
  db = (await createTestDb()).db;
});

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('GET /api/analytics/dashboard', () => {
  it('is admin-only', async () => {
    const custToken = await login(db, CUSTOMER.email, CUSTOMER.password);
    const res = await makeAgent(db).get('/api/analytics/dashboard').set(bearer(custToken));
    expect(res.status).toBe(403);
  });

  it('reports summary, revenue (string) and top products after an order', async () => {
    const custToken = await login(db, CUSTOMER.email, CUSTOMER.password);
    await makeAgent(db).post('/api/orders').set(bearer(custToken)).send({ items: [{ product_id: 2, quantity: 2 }] });

    const adminToken = await login(db, ADMIN.email, ADMIN.password);
    const res = await makeAgent(db).get('/api/analytics/dashboard').set(bearer(adminToken));
    expect(res.status).toBe(200);
    expect(typeof res.body.summary.totalRevenue).toBe('string');
    expect(res.body.summary.totalRevenue).toBe('65.98');
    expect(res.body.summary.totalOrders).toBe(1);
    expect(res.body.summary.totalProducts).toBe(24);
    expect(res.body.recentOrders).toHaveLength(1);
    expect(res.body.topProducts[0]).toMatchObject({ total_sold: 2 });
    expect(typeof res.body.topProducts[0].revenue).toBe('string');
  });
});

describe('GET /api/analytics/inventory', () => {
  it('returns stock status and string price, admin-only', async () => {
    const adminToken = await login(db, ADMIN.email, ADMIN.password);
    const res = await makeAgent(db).get('/api/analytics/inventory').set(bearer(adminToken));
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(24);
    const row = res.body[0];
    expect(typeof row.price).toBe('string');
    expect(['in_stock', 'low_stock', 'out_of_stock']).toContain(row.status);
  });
});
