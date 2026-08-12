import { Router } from 'express';
import type { RouterDeps } from '../deps.js';
import * as authService from '../services/authService.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { validateBody } from '../middleware/validate.js';
import { authRateLimit } from '../middleware/rateLimit.js';
import { loginSchema, registerSchema } from '../validation/schemas.js';

export function createAuthRouter(deps: RouterDeps): Router {
  const router = Router();

  router.post(
    '/login',
    authRateLimit,
    validateBody(loginSchema),
    asyncHandler(async (req, res) => {
      const { email, password } = req.body as { email: string; password: string };
      const result = await authService.login(deps.db, deps.tokens, email, password);
      res.json(result);
    }),
  );

  router.post(
    '/register',
    authRateLimit,
    validateBody(registerSchema),
    asyncHandler(async (req, res) => {
      const { email, password, name } = req.body as { email: string; password: string; name: string };
      const result = await authService.register(deps.db, deps.tokens, { email, password, name });
      res.status(201).json(result);
    }),
  );

  return router;
}
