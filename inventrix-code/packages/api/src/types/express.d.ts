// Augment Express's Request with fields set by our middleware:
// - id: per-request correlation id (requestContext middleware, FR-52)
// - user: decoded JWT claims (auth middleware)
declare namespace Express {
  interface Request {
    id: string;
    user?: { id: number; email: string; role: string };
  }
}
