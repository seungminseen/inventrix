// Express application factory. Takes an injected Db and validated config so the
// same app can run against real PostgreSQL (index.ts) or an in-memory pool in
// tests (NFR-TEST-2). No module-level side effects.
import express, { type Express } from 'express';
import cors from 'cors';
import type { Db } from './db/pool.js';
import type { AppConfig } from './config.js';
import type { RouterDeps } from './deps.js';
import { createTokenService } from './auth/token.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createImageStorage } from './services/imageStorage.js';
import { createImageGenerator, type ImageGenerator } from './services/imageGenerator.js';
import { createRequestContext } from './middleware/requestContext.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { logger } from './logger.js';
import { createHealthRouter } from './routes/health.js';
import { createAuthRouter } from './routes/auth.js';
import { createProductsRouter } from './routes/products.js';
import { createOrdersRouter } from './routes/orders.js';
import { createAnalyticsRouter } from './routes/analytics.js';

export interface AppOverrides {
  /** Override the image generator (e.g. a stub in tests). */
  imageGenerator?: ImageGenerator;
}

export function createApp(db: Db, config: AppConfig, overrides: AppOverrides = {}): Express {
  const app = express();

  // Behind ALB/CloudFront: trust the proxy so client IPs and protocol are correct
  // for the per-instance rate-limit backstop (FR-47, M-8).
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));
  // Restrict CORS to configured origins (FR-33, NFR-SEC-8). No wildcard.
  app.use(cors({ origin: config.allowedOrigins, credentials: true }));
  app.use(createRequestContext(logger));

  const tokens = createTokenService(config.jwtSecret);
  const auth = createAuthMiddleware(tokens);
  const imageStorage = createImageStorage(config);
  const imageGenerator = overrides.imageGenerator ?? createImageGenerator(config, imageStorage);

  const deps: RouterDeps = { db, config, tokens, auth, imageGenerator };

  // Liveness/readiness at the root (FR-3, FR-4). Not under /api.
  app.use(createHealthRouter(db));
  app.use('/api/auth', createAuthRouter(deps));
  app.use('/api/products', createProductsRouter(deps));
  app.use('/api/orders', createOrdersRouter(deps));
  app.use('/api/analytics', createAnalyticsRouter(deps));

  // Unmatched routes and the global error handler go last (FR-19).
  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
