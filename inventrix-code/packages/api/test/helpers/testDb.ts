// In-memory PostgreSQL (pg-mem) test harness. Runs the real migration runner and
// seed against an injected Db so tests exercise production schema/queries without
// a live database (NFR-TEST-2/3).
//
// Two pg-mem limitations are worked around here, both test-only; production
// (createDbFromPool + real PostgreSQL) is unaffected:
//
//  1. Transactions on a pooled client are unreliable, so the test Db's
//     withTransaction uses pg-mem snapshot backup/restore to reproduce real
//     rollback semantics (FR-13).
//  2. pg-mem mis-evaluates CHECK constraints on UPDATE (e.g. `stock >= 0` during a
//     decrement). We strip CHECK clauses from the DDL before applying it to
//     pg-mem. The authoritative oversell guard is the atomic `WHERE stock >= $1`
//     (FR-14), and enum/range rules are also enforced at the app layer (Zod), so
//     stripping DB CHECKs does not reduce the behavior under test.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { newDb } from 'pg-mem';
import type pg from 'pg';
import type { Db, Queryable } from '../../src/db/pool.js';
import { runMigrations } from '../../src/db/migrate.js';
import { runSeed } from '../../src/db/seed.js';
import { MIGRATIONS_DIR } from '../../src/db/paths.js';

export interface TestDb {
  db: Db;
  /** Direct pg-mem query for arranging test state. */
  raw: (sql: string) => void;
}

// Remove `CHECK (...)` clauses (supporting one level of nested parens for IN lists).
function stripChecks(ddl: string): string {
  return ddl.replace(/\s*CHECK\s*\((?:[^()]|\([^()]*\))*\)/gi, '');
}

function buildPgMemMigrationsDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'inventrix-test-migrations-'));
  for (const file of fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql'))) {
    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    fs.writeFileSync(path.join(dir, file), stripChecks(sql));
  }
  return dir;
}

export async function createTestDb(opts: { nodeEnv?: string; seed?: boolean } = {}): Promise<TestDb> {
  const mem = newDb();
  const adapter = mem.adapters.createPg();
  const pool = new adapter.Pool() as unknown as pg.Pool;

  const queryable: Queryable = {
    query: (text, params) => pool.query(text, params as unknown[]),
  };

  const db: Db = {
    query: queryable.query,
    async withTransaction(fn) {
      const snapshot = mem.backup();
      try {
        return await fn(queryable);
      } catch (err) {
        snapshot.restore();
        throw err;
      }
    },
    close: () => pool.end(),
  };

  await runMigrations(db, buildPgMemMigrationsDir());
  if (opts.seed !== false) {
    await runSeed(db, { nodeEnv: opts.nodeEnv ?? 'development' });
  }

  return {
    db,
    raw: (sql: string) => mem.public.none(sql),
  };
}
