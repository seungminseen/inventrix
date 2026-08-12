// Order data access. Write operations (insert order, insert items, decrement
// stock) are designed to run inside a single injected transaction (FR-13).
import type { Queryable } from '../db/pool.js';
import { toMoney, toIso, toInt } from '../db/mappers.js';

export interface OrderSummary {
  id: number;
  user_id: number;
  subtotal: string;
  gst: string;
  total: string;
  status: string;
  created_at: string | null;
  user_name?: string;
  user_email?: string;
}

export interface OrderItem {
  id: number;
  order_id: number;
  product_id: number;
  quantity: number;
  price: string;
  product_name?: string;
}

function mapOrder(row: Record<string, unknown>): OrderSummary {
  const order: OrderSummary = {
    id: toInt(row.id),
    user_id: toInt(row.user_id),
    subtotal: toMoney(row.subtotal),
    gst: toMoney(row.gst),
    total: toMoney(row.total),
    status: row.status as string,
    created_at: toIso(row.created_at),
  };
  if (row.user_name !== undefined) order.user_name = row.user_name as string;
  if (row.user_email !== undefined) order.user_email = row.user_email as string;
  return order;
}

function mapItem(row: Record<string, unknown>): OrderItem {
  const item: OrderItem = {
    id: toInt(row.id),
    order_id: toInt(row.order_id),
    product_id: toInt(row.product_id),
    quantity: toInt(row.quantity),
    price: toMoney(row.price),
  };
  if (row.product_name !== undefined) item.product_name = row.product_name as string;
  return item;
}

export interface OrderableProduct {
  id: number;
  price: string;
  stock: number;
}

/** Fetch an active product's price/stock for order computation. */
export async function findOrderableProduct(
  q: Queryable,
  productId: number,
): Promise<OrderableProduct | undefined> {
  const result = await q.query(
    'SELECT id, price, stock FROM products WHERE id = $1 AND deleted_at IS NULL',
    [productId],
  );
  const row = result.rows[0];
  if (!row) return undefined;
  return { id: toInt(row.id), price: toMoney(row.price), stock: toInt(row.stock) };
}

/**
 * Atomically decrement stock (FR-14). Returns true only if a row was updated,
 * i.e. the product exists, is active, and had sufficient stock. A false result
 * signals insufficient stock and must abort the surrounding transaction.
 */
export async function decrementStock(q: Queryable, productId: number, quantity: number): Promise<boolean> {
  // `$1::int` types the parameter explicitly. This is correct in PostgreSQL and
  // also avoids a pg-mem quirk where an untyped param in `stock - $1` reverses
  // the operands.
  const result = await q.query(
    'UPDATE products SET stock = stock - $1::int WHERE id = $2 AND stock >= $1::int AND deleted_at IS NULL',
    [quantity, productId],
  );
  return result.rowCount !== null && result.rowCount > 0;
}

export async function insertOrder(
  q: Queryable,
  input: { userId: number; subtotal: string; gst: string; total: string; status: string },
): Promise<OrderSummary> {
  const result = await q.query(
    `INSERT INTO orders (user_id, subtotal, gst, total, status)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, user_id, subtotal, gst, total, status, created_at`,
    [input.userId, input.subtotal, input.gst, input.total, input.status],
  );
  return mapOrder(result.rows[0]);
}

export async function insertOrderItem(
  q: Queryable,
  input: { orderId: number; productId: number; quantity: number; price: string },
): Promise<void> {
  await q.query(
    'INSERT INTO order_items (order_id, product_id, quantity, price) VALUES ($1, $2, $3, $4)',
    [input.orderId, input.productId, input.quantity, input.price],
  );
}

export async function listByUser(q: Queryable, userId: number): Promise<OrderSummary[]> {
  const result = await q.query(
    `SELECT id, user_id, subtotal, gst, total, status, created_at
     FROM orders WHERE user_id = $1 ORDER BY created_at DESC`,
    [userId],
  );
  return result.rows.map(mapOrder);
}

export async function listAllWithUser(q: Queryable): Promise<OrderSummary[]> {
  const result = await q.query(
    `SELECT o.id, o.user_id, o.subtotal, o.gst, o.total, o.status, o.created_at,
            u.name AS user_name, u.email AS user_email
     FROM orders o JOIN users u ON o.user_id = u.id
     ORDER BY o.created_at DESC`,
  );
  return result.rows.map(mapOrder);
}

export async function findByIdWithUser(q: Queryable, id: number): Promise<OrderSummary | undefined> {
  const result = await q.query(
    `SELECT o.id, o.user_id, o.subtotal, o.gst, o.total, o.status, o.created_at,
            u.name AS user_name, u.email AS user_email
     FROM orders o JOIN users u ON o.user_id = u.id
     WHERE o.id = $1`,
    [id],
  );
  const row = result.rows[0];
  return row ? mapOrder(row) : undefined;
}

export async function listItems(q: Queryable, orderId: number): Promise<OrderItem[]> {
  const result = await q.query(
    `SELECT oi.id, oi.order_id, oi.product_id, oi.quantity, oi.price, p.name AS product_name
     FROM order_items oi JOIN products p ON oi.product_id = p.id
     WHERE oi.order_id = $1`,
    [orderId],
  );
  return result.rows.map(mapItem);
}

export async function updateStatus(q: Queryable, id: number, status: string): Promise<boolean> {
  const result = await q.query('UPDATE orders SET status = $1 WHERE id = $2', [status, id]);
  return result.rowCount !== null && result.rowCount > 0;
}
