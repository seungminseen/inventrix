// Async error plumbing (FR-6) and the global error handler (FR-19, TD-9).
import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { AppError, notFound } from '../errors.js';
import type { Logger } from '../logger.js';

/**
 * Wrap an async route handler so any rejected promise is forwarded to Express's
 * error pipeline instead of crashing the process or hanging the request.
 */
export function asyncHandler(handler: RequestHandler): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

/** 404 handler for unmatched routes. */
export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
  next(notFound(`Route not found: ${req.method} ${req.path}`));
}

/**
 * Global error handler. Emits a consistent `{ error }` JSON body, includes
 * validation `details` when present, and never leaks stack traces to clients.
 */
export function createErrorHandler(logger: Logger) {
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    const isAppError = err instanceof AppError;
    const statusCode = isAppError ? err.statusCode : 500;
    const message = isAppError ? err.message : 'Internal server error';

    if (statusCode >= 500) {
      logger.error('unhandled request error', {
        requestId: req.id,
        method: req.method,
        path: req.path,
        error: err instanceof Error ? err.message : String(err),
        stack: err instanceof Error ? err.stack : undefined,
      });
    } else {
      logger.warn('request rejected', {
        requestId: req.id,
        method: req.method,
        path: req.path,
        statusCode,
        error: message,
      });
    }

    const body: { error: string; details?: unknown } = { error: message };
    if (isAppError && err.details !== undefined) {
      body.details = err.details;
    }
    res.status(statusCode).json(body);
  };
}
