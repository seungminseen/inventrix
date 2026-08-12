import { Router } from 'express';
import type { RouterDeps } from '../deps.js';
import * as analyticsRepository from '../repositories/analyticsRepository.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { protectedRouteRateLimit } from '../middleware/rateLimit.js';

export function createAnalyticsRouter(deps: RouterDeps): Router {
  const { db, auth } = deps;
  const router = Router();

  router.get(
    '/dashboard',
    protectedRouteRateLimit,
    auth.authenticate,
    auth.requireAdmin,
    asyncHandler(async (_req, res) => {
      res.json(await analyticsRepository.getDashboard(db));
    }),
  );

  router.get(
    '/inventory',
    protectedRouteRateLimit,
    auth.authenticate,
    auth.requireAdmin,
    asyncHandler(async (_req, res) => {
      res.json(await analyticsRepository.getInventory(db));
    }),
  );

  return router;
}
