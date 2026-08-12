// Shared dependency bundle injected into route factories (DI). Enables tests to
// wire an in-memory DB and stub services (NFR-TEST-2).
import type { Db } from './db/pool.js';
import type { AppConfig } from './config.js';
import type { TokenService } from './auth/token.js';
import type { AuthMiddleware } from './middleware/auth.js';
import type { ImageGenerator } from './services/imageGenerator.js';

export interface RouterDeps {
  db: Db;
  config: AppConfig;
  tokens: TokenService;
  auth: AuthMiddleware;
  imageGenerator: ImageGenerator;
}
