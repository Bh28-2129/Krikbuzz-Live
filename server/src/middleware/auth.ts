import type { NextFunction, Request, Response } from 'express';
import type { AuthUser } from '@krikbuzz/shared';
import type { AuthService } from '../services/auth-service.js';
import { AppError } from '../utils/errors.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const parts = header.split(' ');
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer') return null;
  return parts[1].trim() || null;
}

export function createAuthMiddleware(authService: AuthService) {
  const requireAuth = (req: Request, _res: Response, next: NextFunction) => {
    const token = extractBearerToken(req);
    if (!token) {
      return next(new AppError(401, 'Authentication required.', 'UNAUTHORIZED'));
    }
    try {
      req.user = authService.verifyToken(token);
      next();
    } catch (err) {
      next(err);
    }
  };

  const optionalAuth = (req: Request, _res: Response, next: NextFunction) => {
    const token = extractBearerToken(req);
    if (!token) return next();
    try {
      req.user = authService.verifyToken(token);
    } catch {
      // ignore invalid optional token
    }
    next();
  };

  const requireAdmin = (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new AppError(401, 'Authentication required.', 'UNAUTHORIZED'));
    }
    if (req.user.role !== 'admin') {
      return next(
        new AppError(403, 'Admin privileges are required for this action.', 'FORBIDDEN'),
      );
    }
    next();
  };

  return { requireAuth, optionalAuth, requireAdmin };
}
