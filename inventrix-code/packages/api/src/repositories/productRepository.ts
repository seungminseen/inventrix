// Product data access. Soft-deleted rows (deleted_at IS NOT NULL) are excluded
// from all catalog reads (FR-2c, D-5). Money fields are normalized to strings
// and timestamps to ISO 8601 (FR-2a/2b) via mappers.
import type { Queryable } from '../db/pool.js';
import { toMoney, toIso, toInt } from '../db/mappers.js';

export interface Product {
  id: number;
  name: string;
  description: string | null;
  price: string;
  stock: number;
  image_url: string | null;
  created_at: string | null;
}

interface ProductDbRow {
  id: number | string;
  name: string;
  description: string | null;
  price: unknown;
  stock: unknown;
  image_url: string | null;
  created_at: unknown;
}

function mapProduct(row: ProductDbRow): Product {
  return {
    id: toInt(row.id),
    name: row.name,
    description: row.description,
    price: toMoney(row.price),
    stock: toInt(row.stock),
    image_url: row.image_url,
    created_at: toIso(row.created_at),
  };
}

const SELECT_COLS = 'id, name, description, price, stock, image_url, created_at';

export async function listActive(q: Queryable): Promise<Product[]> {
  const result = await q.query<ProductDbRow>(
    `SELECT ${SELECT_COLS} FROM products WHERE deleted_at IS NULL ORDER BY created_at DESC`,
  );
  return result.rows.map(mapProduct);
}

export async function findActiveById(q: Queryable, id: number): Promise<Product | undefined> {
  const result = await q.query<ProductDbRow>(
    `SELECT ${SELECT_COLS} FROM products WHERE id = $1 AND deleted_at IS NULL`,
    [id],
  );
  const row = result.rows[0];
  return row ? mapProduct(row) : undefined;
}

export async function createProduct(
  q: Queryable,
  input: { name: string; description: string | null; price: number; stock: number; image_url: string | null },
): Promise<Product> {
  const result = await q.query<ProductDbRow>(
    `INSERT INTO products (name, description, price, stock, image_url)
     VALUES ($1, $2, $3, $4, $5) RETURNING ${SELECT_COLS}`,
    [input.name, input.description, input.price, input.stock, input.image_url],
  );
  return mapProduct(result.rows[0]);
}

export async function updateProduct(
  q: Queryable,
  id: number,
  input: { name: string; description: string | null; price: number; stock: number; image_url: string | null },
): Promise<Product | undefined> {
  const result = await q.query<ProductDbRow>(
    `UPDATE products SET name = $1, description = $2, price = $3, stock = $4, image_url = $5
     WHERE id = $6 AND deleted_at IS NULL RETURNING ${SELECT_COLS}`,
    [input.name, input.description, input.price, input.stock, input.image_url, id],
  );
  const row = result.rows[0];
  return row ? mapProduct(row) : undefined;
}

/** Soft delete (FR-2c). Returns true if an active product was marked deleted. */
export async function softDeleteProduct(q: Queryable, id: number): Promise<boolean> {
  const result = await q.query(
    'UPDATE products SET deleted_at = now() WHERE id = $1 AND deleted_at IS NULL',
    [id],
  );
  return result.rowCount !== null && result.rowCount > 0;
}
