// Zod-based validation middleware (FR-16). On failure it raises a 400 AppError
// with field-level details; the global error handler renders the response.
import type { Request, Response, NextFunction, RequestHandler } from 'express';
import type { ZodSchema } from 'zod';
import { badRequest } from '../errors.js';

function formatIssues(error: import('zod').ZodError): Array<{ field: string; message: string }> {
  return error.issues.map((i) => ({
    field: i.path.join('.') || '(root)',
    message: i.message,
  }));
}

/** Validate and normalize `req.body`, replacing it with the parsed value. */
export function validateBody(schema: ZodSchema): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      return next(badRequest('Validation failed', formatIssues(result.error)));
    }
    req.body = result.data;
    next();
  };
}

/** Validate `req.params`; the parsed value is stored on `res.locals.params`. */
export function validateParams(schema: ZodSchema): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const result = schema.safeParse(req.params);
    if (!result.success) {
      return next(badRequest('Validation failed', formatIssues(result.error)));
    }
    res.locals.params = result.data;
    next();
  };
}
