// Analytics read models (dashboard + inventory). Soft-deleted products are
// excluded from product counts and inventory (D-5). Money fields normalized to
// strings, counts to numbers, timestamps to ISO 8601.
import type { Queryable } from '../db/pool.js';
import { toMoney, toIso, toInt } from '../db/mappers.js';

export interface DashboardData {
  summary: {
    totalRevenue: string;
    totalOrders: number;
    totalProducts: number;
    lowStockItems: number;
  };
  recentOrders: Array<{
    id: number;
    total: string;
    status: string;
    created_at: string | null;
    user_name: string;
  }>;
  topProducts: Array<{ name: string; total_sold: number; revenue: string }>;
  ordersByStatus: Array<{ status: string; count: number }>;
}

export async function getDashboard(q: Queryable): Promise<DashboardData> {
  const revenue = await q.query(
    "SELECT COALESCE(SUM(total), 0) AS revenue FROM orders WHERE status != 'cancelled'",
  );
  const orders = await q.query('SELECT COUNT(*)::int AS count FROM orders');
  const products = await q.query('SELECT COUNT(*)::int AS count FROM products WHERE deleted_at IS NULL');
  const lowStock = await q.query(
    'SELECT COUNT(*)::int AS count FROM products WHERE stock < 10 AND deleted_at IS NULL',
  );

  const recentOrders = await q.query(
    `SELECT o.id, o.total, o.status, o.created_at, u.name AS user_name
     FROM orders o JOIN users u ON o.user_id = u.id
     ORDER BY o.created_at DESC LIMIT 10`,
  );

  const topProducts = await q.query(
    `SELECT p.name, SUM(oi.quantity) AS total_sold, SUM(oi.quantity * oi.price) AS revenue
     FROM order_items oi JOIN products p ON oi.product_id = p.id
     GROUP BY p.id, p.name
     ORDER BY total_sold DESC LIMIT 5`,
  );

  const ordersByStatus = await q.query(
    'SELECT status, COUNT(*)::int AS count FROM orders GROUP BY status',
  );

  return {
    summary: {
      totalRevenue: toMoney(revenue.rows[0]?.revenue),
      totalOrders: toInt(orders.rows[0]?.count ?? 0),
      totalProducts: toInt(products.rows[0]?.count ?? 0),
      lowStockItems: toInt(lowStock.rows[0]?.count ?? 0),
    },
    recentOrders: recentOrders.rows.map((r) => ({
      id: toInt(r.id),
      total: toMoney(r.total),
      status: r.status as string,
      created_at: toIso(r.created_at),
      user_name: r.user_name as string,
    })),
    topProducts: topProducts.rows.map((r) => ({
      name: r.name as string,
      total_sold: toInt(r.total_sold ?? 0),
      revenue: toMoney(r.revenue),
    })),
    ordersByStatus: ordersByStatus.rows.map((r) => ({
      status: r.status as string,
      count: toInt(r.count ?? 0),
    })),
  };
}

export interface InventoryRow {
  id: number;
  name: string;
  stock: number;
  price: string;
  status: 'out_of_stock' | 'low_stock' | 'in_stock';
}

export async function getInventory(q: Queryable): Promise<InventoryRow[]> {
  const result = await q.query(
    `SELECT id, name, stock, price,
            CASE WHEN stock = 0 THEN 'out_of_stock'
                 WHEN stock < 10 THEN 'low_stock'
                 ELSE 'in_stock' END AS status
     FROM products WHERE deleted_at IS NULL ORDER BY stock ASC`,
  );
  return result.rows.map((r) => ({
    id: toInt(r.id),
    name: r.name as string,
    stock: toInt(r.stock),
    price: toMoney(r.price),
    status: r.status as InventoryRow['status'],
  }));
}
