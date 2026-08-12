// Idempotent data seeding (FR-9).
// - Product catalog (seed.sql): applied in every environment when products is empty.
// - Dev user accounts (seed.dev.sql): applied only outside production, and only
//   when users is empty (NFR-SEC-4, C-3 — no well-known credentials in production).
import fs from 'fs';
import type { Db } from './pool.js';
import { SEED_SQL, SEED_DEV_SQL } from './paths.js';
import { logger } from '../logger.js';

interface SeedOptions {
  nodeEnv: string;
  seedSqlPath?: string;
  seedDevSqlPath?: string;
}

async function count(db: Db, table: 'products' | 'users'): Promise<number> {
  const result = await db.query<{ count: number | string }>(`SELECT COUNT(*)::int AS count FROM ${table}`);
  return Number(result.rows[0]?.count ?? 0);
}

export async function runSeed(db: Db, options: SeedOptions): Promise<void> {
  const seedSqlPath = options.seedSqlPath ?? SEED_SQL;
  const seedDevSqlPath = options.seedDevSqlPath ?? SEED_DEV_SQL;

  if ((await count(db, 'products')) === 0) {
    await db.query(fs.readFileSync(seedSqlPath, 'utf8'));
    logger.info('seeded product catalog');
  }

  if (options.nodeEnv !== 'production' && (await count(db, 'users')) === 0) {
    await db.query(fs.readFileSync(seedDevSqlPath, 'utf8'));
    logger.info('seeded development user accounts', { nodeEnv: options.nodeEnv });
  }
}
