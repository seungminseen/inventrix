import { Router } from 'express';
import type { RouterDeps } from '../deps.js';
import * as orderService from '../services/orderService.js';
import type { OrderLineInput } from '../services/orderService.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { validateBody, validateParams } from '../middleware/validate.js';
import { protectedRouteRateLimit } from '../middleware/rateLimit.js';
import { orderCreateSchema, orderStatusSchema, idParamSchema } from '../validation/schemas.js';

export function createOrdersRouter(deps: RouterDeps): Router {
  const { db, auth } = deps;
  const router = Router();

  router.get(
    '/',
    protectedRouteRateLimit,
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const orders = await orderService.listForUser(db, req.user!);
      res.json(orders);
    }),
  );

  router.get(
    '/:id',
    protectedRouteRateLimit,
    auth.authenticate,
    validateParams(idParamSchema),
    asyncHandler(async (req, res) => {
      const { id } = res.locals.params as { id: number };
      const order = await orderService.getOrder(db, req.user!, id);
      res.json(order);
    }),
  );

  router.post(
    '/',
    protectedRouteRateLimit,
    auth.authenticate,
    validateBody(orderCreateSchema),
    asyncHandler(async (req, res) => {
      const { items } = req.body as { items: OrderLineInput[] };
      const order = await orderService.createOrder(db, req.user!.id, items);
      res.status(201).json(order);
    }),
  );

  router.patch(
    '/:id/status',
    protectedRouteRateLimit,
    auth.authenticate,
    auth.requireAdmin,
    validateParams(idParamSchema),
    validateBody(orderStatusSchema),
    asyncHandler(async (req, res) => {
      const { id } = res.locals.params as { id: number };
      const { status } = req.body as { status: string };
      const result = await orderService.updateStatus(db, id, status);
      res.json(result);
    }),
  );

  return router;
}
