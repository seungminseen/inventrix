// Order domain logic, extracted from the route handler for testability (FR-12).
//
// Order creation runs entirely inside one transaction (FR-13): the order row, all
// line items, and all stock decrements commit together or not at all. Stock is
// decremented atomically with a conditional UPDATE (FR-14), so correctness holds
// under concurrency regardless of how many app instances are running (NFR-REL-2).
import type { Db } from '../db/pool.js';
import * as orderRepository from '../repositories/orderRepository.js';
import type { OrderSummary, OrderItem } from '../repositories/orderRepository.js';
import { badRequest, forbidden, notFound } from '../errors.js';

const GST_RATE = 0.1;

export interface OrderLineInput {
  product_id: number;
  quantity: number;
}

export interface CreatedOrder {
  id: number;
  subtotal: string;
  gst: string;
  total: string;
  status: string;
}

interface AuthUser {
  id: number;
  role: string;
}

/** Convert a money string (e.g. "1299.99") to integer cents for exact arithmetic. */
function toCents(money: string): number {
  return Math.round(Number(money) * 100);
}

function centsToMoney(cents: number): string {
  return (cents / 100).toFixed(2);
}

export async function createOrder(
  db: Db,
  userId: number,
  items: OrderLineInput[],
): Promise<CreatedOrder> {
  // Price the order up front (reads only). Stock is authoritatively enforced
  // inside the transaction below via the atomic decrement.
  let subtotalCents = 0;
  const lines: Array<{ productId: number; quantity: number; priceCents: number; price: string }> = [];

  for (const item of items) {
    const product = await orderRepository.findOrderableProduct(db, item.product_id);
    if (!product || product.stock < item.quantity) {
      throw badRequest(`Insufficient stock for product ${item.product_id}`);
    }
    const priceCents = toCents(product.price);
    subtotalCents += priceCents * item.quantity;
    lines.push({
      productId: item.product_id,
      quantity: item.quantity,
      priceCents,
      price: product.price,
    });
  }

  const gstCents = Math.round(subtotalCents * GST_RATE);
  const totalCents = subtotalCents + gstCents;

  const order = await db.withTransaction(async (tx) => {
    const created = await orderRepository.insertOrder(tx, {
      userId,
      subtotal: centsToMoney(subtotalCents),
      gst: centsToMoney(gstCents),
      total: centsToMoney(totalCents),
      status: 'pending',
    });

    for (const line of lines) {
      const ok = await orderRepository.decrementStock(tx, line.productId, line.quantity);
      if (!ok) {
        // Lost the race (or product went away): abort the whole order.
        throw badRequest(`Insufficient stock for product ${line.productId}`);
      }
      await orderRepository.insertOrderItem(tx, {
        orderId: created.id,
        productId: line.productId,
        quantity: line.quantity,
        price: line.price,
      });
    }

    return created;
  });

  return {
    id: order.id,
    subtotal: order.subtotal,
    gst: order.gst,
    total: order.total,
    status: order.status,
  };
}

export async function listForUser(db: Db, user: AuthUser): Promise<OrderSummary[]> {
  if (user.role === 'admin') {
    return orderRepository.listAllWithUser(db);
  }
  return orderRepository.listByUser(db, user.id);
}

export async function getOrder(
  db: Db,
  user: AuthUser,
  orderId: number,
): Promise<OrderSummary & { items: OrderItem[] }> {
  const order = await orderRepository.findByIdWithUser(db, orderId);
  if (!order) {
    throw notFound('Order not found');
  }
  if (user.role !== 'admin' && order.user_id !== user.id) {
    throw forbidden('Access denied');
  }
  const items = await orderRepository.listItems(db, orderId);
  return { ...order, items };
}

export async function updateStatus(
  db: Db,
  orderId: number,
  status: string,
): Promise<{ id: number; status: string }> {
  const updated = await orderRepository.updateStatus(db, orderId, status);
  if (!updated) {
    throw notFound('Order not found');
  }
  return { id: orderId, status };
}
