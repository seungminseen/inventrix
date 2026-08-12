// Liveness and readiness endpoints.
// - GET /health (FR-3): liveness. Always 200 if the process is up; never touches
//   the database. Wired to the ALB health check.
// - GET /ready (FR-4): readiness. Checks DB connectivity for operational
//   monitoring; NOT wired to the ALB (avoids RDS-failure cascades, NFR-REL-3).
import { Router } from 'express';
import type { Db } from '../db/pool.js';
import { asyncHandler } from '../middleware/errorHandler.js';

export function createHealthRouter(db: Db): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.status(200).json({ status: 'ok' });
  });

  router.get(
    '/ready',
    asyncHandler(async (_req, res) => {
      try {
        await db.query('SELECT 1');
        res.status(200).json({ status: 'healthy', db: 'connected' });
      } catch {
        res.status(503).json({ status: 'unhealthy', db: 'disconnected' });
      }
    }),
  );

  return router;
}
