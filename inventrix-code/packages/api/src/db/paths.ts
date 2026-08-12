// Resolves the package root at runtime so migration/seed SQL files (which live at
// the package root, not compiled into dist/) are found from both the compiled
// build (dist/db/) and the test run (src/db/).
import { fileURLToPath } from 'url';
import path from 'path';

const here = path.dirname(fileURLToPath(import.meta.url));
// here is <pkg>/dist/db or <pkg>/src/db → package root is two levels up.
export const PACKAGE_ROOT = path.resolve(here, '..', '..');
export const MIGRATIONS_DIR = path.join(PACKAGE_ROOT, 'migrations');
export const SEED_SQL = path.join(PACKAGE_ROOT, 'seed.sql');
export const SEED_DEV_SQL = path.join(PACKAGE_ROOT, 'seed.dev.sql');
