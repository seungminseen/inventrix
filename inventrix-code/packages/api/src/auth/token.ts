// JWT token service. The signing secret is injected from validated config
// (FR-30/FR-32) — there is no hardcoded fallback (NFR-SEC-1, C-2).
import jwt from 'jsonwebtoken';

export interface TokenPayload {
  id: number;
  email: string;
  role: string;
}

export interface TokenService {
  sign(payload: TokenPayload): string;
  verify(token: string): TokenPayload;
}

export function createTokenService(secret: string, expiresIn: string = '7d'): TokenService {
  return {
    sign(payload) {
      return jwt.sign(payload, secret, { expiresIn } as jwt.SignOptions);
    },
    verify(token) {
      const decoded = jwt.verify(token, secret) as jwt.JwtPayload & TokenPayload;
      return { id: decoded.id, email: decoded.email, role: decoded.role };
    },
  };
}
