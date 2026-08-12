// Per-instance rate-limit backstop (FR-47). Primary rate limiting is enforced at
// the edge by AWS WAF (D-6, NFR-SEC-7); these limits are a loose in-process
// safety net only. `trust proxy` is configured in app.ts so the limiter sees the
// real client IP behind the ALB/CloudFront (M-8).
import rateLimit from 'express-rate-limit';

// Disable the in-process limiter under test so shared limiter state across the
// suite does not produce spurious 429s. Edge (WAF) limiting is unaffected.
const skipInTest = (): boolean => process.env.NODE_ENV === 'test';

export const authRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 50,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: skipInTest,
  message: { error: 'Too many authentication attempts, please try again later' },
});

export const protectedRouteRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  skip: skipInTest,
  message: { error: 'Too many requests, please try again later' },
});
