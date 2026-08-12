import { Router } from 'express';
import type { RouterDeps } from '../deps.js';
import * as productService from '../services/productService.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { protectedRouteRateLimit } from '../middleware/rateLimit.js';
import { productSchema, generateImageSchema, idParamSchema } from '../validation/schemas.js';
import { logger } from '../logger.js';

export function createProductsRouter(deps: RouterDeps): Router {
  const { db, auth, imageGenerator } = deps;
  const router = Router();

  router.get(
    '/',
    asyncHandler(async (_req, res) => {
      res.json(await productService.list(db));
    }),
  );

  router.get(
    '/:id',
    validateParams(idParamSchema),
    asyncHandler(async (_req, res) => {
      const { id } = res.locals.params as { id: number };
      res.json(await productService.get(db, id));
    }),
  );

  router.post(
    '/',
    protectedRouteRateLimit,
    auth.authenticate,
    auth.requireAdmin,
    validateBody(productSchema),
    asyncHandler(async (req, res) => {
      const product = await productService.create(db, req.body as productService.ProductInput);
      res.status(201).json(product);
    }),
  );

  router.put(
    '/:id',
    protectedRouteRateLimit,
    auth.authenticate,
    auth.requireAdmin,
    validateParams(idParamSchema),
    validateBody(productSchema),
    asyncHandler(async (req, res) => {
      const { id } = res.locals.params as { id: number };
      const product = await productService.update(db, id, req.body as productService.ProductInput);
      res.json(product);
    }),
  );

  router.delete(
    '/:id',
    protectedRouteRateLimit,
    auth.authenticate,
    auth.requireAdmin,
    validateParams(idParamSchema),
    asyncHandler(async (_req, res) => {
      const { id } = res.locals.params as { id: number };
      await productService.remove(db, id);
      res.status(204).send();
    }),
  );

  router.post(
    '/generate-image',
    protectedRouteRateLimit,
    auth.authenticate,
    auth.requireAdmin,
    validateBody(generateImageSchema),
    asyncHandler(async (req, res) => {
      const { productName, description } = req.body as { productName: string; description: string };
      try {
        const imageUrl = await imageGenerator.generate(productName, description);
        res.json({ imageUrl });
      } catch (err) {
        // Keep a generic client message (do not leak provider/storage internals).
        logger.error('image generation failed', {
          requestId: req.id,
          error: err instanceof Error ? err.message : String(err),
        });
        res.status(500).json({ error: 'Image generation failed' });
      }
    }),
  );

  return router;
}
