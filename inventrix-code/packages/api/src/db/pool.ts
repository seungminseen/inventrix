// Database access abstraction over node-postgres.
//
// The rest of the app depends only on the `Db` interface, so tests can inject an
// alternative pool (pg-mem) without touching production code (NFR-TEST-2).
import pg from 'pg';
import type { AppConfig } from '../config.js';

const { Pool } = pg;

export interface Queryable {
  query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<pg.QueryResult<T>>;
}

export interface Db extends Queryable {
  /** Run `fn` inside a single transaction; commit on success, rollback on error. */
  withTransaction<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/**
 * Wrap any node-postgres-compatible Pool (real `pg.Pool` or pg-mem's adapter)
 * in the `Db` interface.
 */
export function createDbFromPool(pool: pg.Pool): Db {
  return {
    query: (text, params) => pool.query(text, params as unknown[]),
    async withTransaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn({
          query: (text, params) => client.query(text, params as unknown[]),
        });
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

/** Create a Db backed by a real PostgreSQL connection pool from config (FR-5, FR-7). */
export function createPgDb(config: AppConfig): Db {
  const pool = new Pool({
    host: config.database.host,
    port: config.database.port,
    database: config.database.name,
    user: config.database.user,
    password: config.database.password,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });
  return createDbFromPool(pool);
}
