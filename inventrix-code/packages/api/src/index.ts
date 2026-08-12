// Application entry point. Startup order (FR-30~33, FR-19):
//   1. Load .env for local dev, validate config (fail fast on missing secrets).
//   2. Connect to PostgreSQL, run migrations, seed data.
//   3. Build the app and start listening, with graceful shutdown.
import 'dotenv/config';
import { loadConfig, type AppConfig } from './config.js';
import { createPgDb } from './db/pool.js';
import { runMigrations } from './db/migrate.js';
import { runSeed } from './db/seed.js';
import { createApp } from './app.js';
import { logger } from './logger.js';

function loadConfigOrExit(): AppConfig {
  try {
    return loadConfig();
  } catch (err) {
    logger.error('configuration error', { error: err instanceof Error ? err.message : String(err) });
    process.exit(1);
  }
}

async function main(): Promise<void> {
  const config = loadConfigOrExit();
  const db = createPgDb(config);

  await runMigrations(db);
  await runSeed(db, { nodeEnv: config.nodeEnv });

  const app = createApp(db, config);
  const server = app.listen(config.port, () => {
    logger.info('server started', { port: config.port, environment: config.nodeEnv });
  });

  const shutdown = (signal: string): void => {
    logger.info('shutting down', { signal });
    server.close(() => {
      void db.close().finally(() => process.exit(0));
    });
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  logger.error('fatal startup error', {
    error: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? err.stack : undefined,
  });
  process.exit(1);
});
