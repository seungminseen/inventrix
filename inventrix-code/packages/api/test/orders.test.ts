import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers/testDb.js';
import { makeAgent, login, ADMIN, CUSTOMER } from './helpers/testApp.js';
import type { Db } from '../src/db/pool.js';

let db: Db;
beforeEach(async () => {
  db = (await createTestDb()).db;
});

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

async function adminToken() {
  return login(db, ADMIN.email, ADMIN.password);
}
async function customerToken() {
  return login(db, CUSTOMER.email, CUSTOMER.password);
}

describe('POST /api/orders', () => {
  it('creates an order with string money and 10% GST, and decrements stock', async () => {
    const token = await customerToken();
    // product id 2 = Wireless Mouse @ 29.99, stock 150
    const res = await makeAgent(db)
      .post('/api/orders')
      .set(bearer(token))
      .send({ items: [{ product_id: 2, quantity: 2 }] });

    expect(res.status).toBe(201);
    expect(res.body.subtotal).toBe('59.98');
    expect(res.body.gst).toBe('6.00');
    expect(res.body.total).toBe('65.98');
    expect(res.body.status).toBe('pending');

    const product = await makeAgent(db).get('/api/products/2');
    expect(product.body.stock).toBe(148);
  });

  it('rejects an order exceeding available stock with 400', async () => {
    const token = await customerToken();
    const res = await makeAgent(db)
      .post('/api/orders')
      .set(bearer(token))
      .send({ items: [{ product_id: 2, quantity: 1000000 }] });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Insufficient stock/);
  });

  it('rejects an empty or invalid items array with 400', async () => {
    const token = await customerToken();
    const empty = await makeAgent(db).post('/api/orders').set(bearer(token)).send({ items: [] });
    expect(empty.status).toBe(400);

    const badQty = await makeAgent(db)
      .post('/api/orders')
      .set(bearer(token))
      .send({ items: [{ product_id: 2, quantity: 0 }] });
    expect(badQty.status).toBe(400);
  });

  it('rolls back the whole order atomically when a later line fails (FR-13/FR-14)', async () => {
    // Admin creates a product with exactly 5 in stock.
    const admin = await adminToken();
    const created = await makeAgent(db)
      .post('/api/products')
      .set(bearer(admin))
      .send({ name: 'Limited', description: null, price: 10, stock: 5, image_url: null });
    const pid = created.body.id;

    // Order the same product twice, each for the full stock. Both pass the initial
    // read-only price check (they see stock 5), but the second atomic decrement in
    // the transaction fails, so the entire order must roll back.
    const token = await customerToken();
    const res = await makeAgent(db)
      .post('/api/orders')
      .set(bearer(token))
      .send({
        items: [
          { product_id: pid, quantity: 5 },
          { product_id: pid, quantity: 5 },
        ],
      });
    expect(res.status).toBe(400);

    // Stock is unchanged (rolled back) and no order was persisted for the customer.
    const product = await makeAgent(db).get(`/api/products/${pid}`);
    expect(product.body.stock).toBe(5);

    const orders = await makeAgent(db).get('/api/orders').set(bearer(token));
    expect(orders.body).toHaveLength(0);
  });
});

describe('GET /api/orders and /api/orders/:id', () => {
  it('scopes listing to the caller, but admins see all with user info', async () => {
    const custToken = await customerToken();
    await makeAgent(db).post('/api/orders').set(bearer(custToken)).send({ items: [{ product_id: 2, quantity: 1 }] });

    const mine = await makeAgent(db).get('/api/orders').set(bearer(custToken));
    expect(mine.status).toBe(200);
    expect(mine.body).toHaveLength(1);

    const adminList = await makeAgent(db).get('/api/orders').set(bearer(await adminToken()));
    expect(adminList.status).toBe(200);
    expect(adminList.body.length).toBeGreaterThanOrEqual(1);
    expect(adminList.body[0].user_name).toBeDefined();
  });

  it('enforces ownership on GET /:id and 404s unknown orders', async () => {
    const custToken = await customerToken();
    const created = await makeAgent(db)
      .post('/api/orders')
      .set(bearer(custToken))
      .send({ items: [{ product_id: 2, quantity: 1 }] });
    const orderId = created.body.id;

    const owner = await makeAgent(db).get(`/api/orders/${orderId}`).set(bearer(custToken));
    expect(owner.status).toBe(200);
    expect(Array.isArray(owner.body.items)).toBe(true);
    expect(owner.body.items[0].product_name).toBeDefined();

    // A different customer cannot read it.
    await makeAgent(db)
      .post('/api/auth/register')
      .send({ email: 'other@example.com', password: 'secret1', name: 'Other' });
    const otherToken = await login(db, 'other@example.com', 'secret1');
    const forbidden = await makeAgent(db).get(`/api/orders/${orderId}`).set(bearer(otherToken));
    expect(forbidden.status).toBe(403);

    const missing = await makeAgent(db).get('/api/orders/9999').set(bearer(custToken));
    expect(missing.status).toBe(404);
  });
});

describe('PATCH /api/orders/:id/status', () => {
  it('lets an admin set a valid status, rejects invalid values and non-admins', async () => {
    const custToken = await customerToken();
    const created = await makeAgent(db)
      .post('/api/orders')
      .set(bearer(custToken))
      .send({ items: [{ product_id: 2, quantity: 1 }] });
    const orderId = created.body.id;
    const admin = await adminToken();

    const ok = await makeAgent(db)
      .patch(`/api/orders/${orderId}/status`)
      .set(bearer(admin))
      .send({ status: 'shipped' });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ id: orderId, status: 'shipped' });

    const invalid = await makeAgent(db)
      .patch(`/api/orders/${orderId}/status`)
      .set(bearer(admin))
      .send({ status: 'flying' });
    expect(invalid.status).toBe(400);

    const asCustomer = await makeAgent(db)
      .patch(`/api/orders/${orderId}/status`)
      .set(bearer(custToken))
      .send({ status: 'delivered' });
    expect(asCustomer.status).toBe(403);
  });
});
