// Versioned migration runner (FR-11, NFR-MAINT-2). Applies pending *.sql files
// from the migrations directory in lexical order, each inside its own
// transaction, and records applied versions in schema_migrations.
import fs from 'fs';
import path from 'path';
import type { Db } from './pool.js';
import { MIGRATIONS_DIR } from './paths.js';
import { logger } from '../logger.js';

export async function runMigrations(db: Db, migrationsDir: string = MIGRATIONS_DIR): Promise<void> {
  await db.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       version    TEXT PRIMARY KEY,
       applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
     )`,
  );

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const appliedResult = await db.query<{ version: string }>('SELECT version FROM schema_migrations');
  const applied = new Set(appliedResult.rows.map((r) => r.version));

  for (const file of files) {
    if (applied.has(file)) {
      continue;
    }
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    await db.withTransaction(async (tx) => {
      await tx.query(sql);
      await tx.query('INSERT INTO schema_migrations (version) VALUES ($1)', [file]);
    });
    logger.info('migration applied', { migration: file });
  }
}
