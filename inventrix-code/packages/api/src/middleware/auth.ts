// Authentication/authorization middleware. The JWT secret is provided by the
// injected TokenService (from validated config) — there is no insecure fallback
// secret (C-2, NFR-SEC-1).
import type { Request, Response, NextFunction, RequestHandler } from 'express';
import type { TokenService } from '../auth/token.js';
import { unauthorized, forbidden } from '../errors.js';

export interface AuthMiddleware {
  authenticate: RequestHandler;
  requireAdmin: RequestHandler;
}

export function createAuthMiddleware(tokens: TokenService): AuthMiddleware {
  return {
    authenticate(req: Request, _res: Response, next: NextFunction) {
      const token = req.headers.authorization?.replace('Bearer ', '');
      if (!token) {
        return next(unauthorized('Authentication required'));
      }
      try {
        req.user = tokens.verify(token);
        next();
      } catch {
        next(unauthorized('Invalid token'));
      }
    },
    requireAdmin(req: Request, _res: Response, next: NextFunction) {
      if (req.user?.role !== 'admin') {
        return next(forbidden('Admin access required'));
      }
      next();
    },
  };
}
