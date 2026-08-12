// User data access. Returns raw rows for internal auth use (includes password
// hash); callers must not leak the password field in responses.
import type { Queryable } from '../db/pool.js';

export interface UserRow {
  id: number;
  email: string;
  password: string;
  name: string;
  role: string;
  created_at: unknown;
}

export async function findByEmail(q: Queryable, email: string): Promise<UserRow | undefined> {
  const result = await q.query<UserRow>(
    'SELECT id, email, password, name, role, created_at FROM users WHERE email = $1',
    [email],
  );
  return result.rows[0];
}

export async function existsByEmail(q: Queryable, email: string): Promise<boolean> {
  const result = await q.query('SELECT 1 FROM users WHERE email = $1', [email]);
  return result.rowCount !== null && result.rowCount > 0;
}

export async function createUser(
  q: Queryable,
  input: { email: string; password: string; name: string; role: string },
): Promise<{ id: number }> {
  const result = await q.query<{ id: number }>(
    'INSERT INTO users (email, password, name, role) VALUES ($1, $2, $3, $4) RETURNING id',
    [input.email, input.password, input.name, input.role],
  );
  return { id: Number(result.rows[0].id) };
}
