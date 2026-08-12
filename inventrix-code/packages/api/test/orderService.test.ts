// Unit tests for the order domain logic and the atomic stock guarantee (FR-14),
// exercised directly against the injected DB without HTTP.
import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb } from './helpers/testDb.js';
import * as orderRepository from '../src/repositories/orderRepository.js';
import * as productRepository from '../src/repositories/productRepository.js';
import * as orderService from '../src/services/orderService.js';
import { AppError } from '../src/errors.js';
import type { Db } from '../src/db/pool.js';

let db: Db;
beforeEach(async () => {
  db = (await createTestDb()).db;
});

describe('atomic stock decrement (FR-14)', () => {
  it('only succeeds when sufficient stock exists and never goes negative', async () => {
    // product 2 seeded with stock 150
    expect(await orderRepository.decrementStock(db, 2, 100)).toBe(true);
    expect((await productRepository.findActiveById(db, 2))!.stock).toBe(50);

    // second decrement of 100 must fail (50 < 100) and leave stock unchanged
    expect(await orderRepository.decrementStock(db, 2, 100)).toBe(false);
    expect((await productRepository.findActiveById(db, 2))!.stock).toBe(50);

    expect(await orderRepository.decrementStock(db, 2, 50)).toBe(true);
    expect((await productRepository.findActiveById(db, 2))!.stock).toBe(0);

    expect(await orderRepository.decrementStock(db, 2, 1)).toBe(false);
  });
});

describe('orderService.createOrder', () => {
  it('computes money with exact 2-decimal NUMERIC semantics', async () => {
    const order = await orderService.createOrder(db, 1, [{ product_id: 2, quantity: 2 }]);
    expect(order).toMatchObject({ subtotal: '59.98', gst: '6.00', total: '65.98', status: 'pending' });
    expect((await productRepository.findActiveById(db, 2))!.stock).toBe(148);
  });

  it('throws a 400 AppError and rolls back when a line cannot be fulfilled', async () => {
    // Same product twice, each for the full stock, forces a mid-transaction failure.
    const created = await productRepository.createProduct(db, {
      name: 'Limited',
      description: null,
      price: 10,
      stock: 5,
      image_url: null,
    });

    await expect(
      orderService.createOrder(db, 1, [
        { product_id: created.id, quantity: 5 },
        { product_id: created.id, quantity: 5 },
      ]),
    ).rejects.toBeInstanceOf(AppError);

    // Rolled back: stock intact.
    expect((await productRepository.findActiveById(db, created.id))!.stock).toBe(5);
  });
});
