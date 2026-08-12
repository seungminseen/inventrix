// Assigns a correlation id to every request and emits a structured access log
// on completion (FR-52). The request id is echoed in the X-Request-Id header.
import { randomUUID } from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import type { Logger } from '../logger.js';

export function createRequestContext(logger: Logger) {
  return (req: Request, res: Response, next: NextFunction): void => {
    req.id = (req.headers['x-request-id'] as string) || randomUUID();
    res.setHeader('X-Request-Id', req.id);
    const start = process.hrtime.bigint();

    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - start) / 1_000_000;
      logger.info('request', {
        requestId: req.id,
        method: req.method,
        path: req.originalUrl,
        statusCode: res.statusCode,
        durationMs: Math.round(durationMs * 100) / 100,
      });
    });

    next();
  };
}
