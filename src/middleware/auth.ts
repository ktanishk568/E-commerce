import type { NextFunction, Request, Response } from 'express';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { getConfig } from '../config/env.js';
import type { PublicUser, UserRecord, UserRole } from '../db/types.js';
import { AppError } from '../utils/errors.js';

export interface AuthPayload {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthPayload;
    }
  }
}

export function sanitizeUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

export function signToken(user: Pick<UserRecord, 'id' | 'email' | 'name' | 'role'>): string {
  const { jwtSecret, jwtExpiresIn } = getConfig();
  const payload: AuthPayload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };
  return jwt.sign(payload, jwtSecret, {
    expiresIn: jwtExpiresIn as SignOptions['expiresIn'],
  });
}

export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    next(new AppError(401, 'Authentication token is required', 'UNAUTHORIZED'));
    return;
  }

  const token = header.slice(7).trim();
  if (!token) {
    next(new AppError(401, 'Authentication token is required', 'UNAUTHORIZED'));
    return;
  }

  try {
    const { jwtSecret } = getConfig();
    const decoded = jwt.verify(token, jwtSecret) as jwt.JwtPayload & AuthPayload;
    if (!decoded.sub || !decoded.role) {
      next(new AppError(401, 'Invalid authentication token', 'INVALID_TOKEN'));
      return;
    }
    req.user = {
      sub: decoded.sub,
      email: decoded.email,
      name: decoded.name,
      role: decoded.role,
    };
    next();
  } catch {
    next(new AppError(401, 'Invalid or expired authentication token', 'INVALID_TOKEN'));
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, 'Authentication required', 'UNAUTHORIZED'));
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(
        new AppError(
          403,
          `Access denied. Required role: ${roles.join(' or ')}`,
          'FORBIDDEN',
        ),
      );
      return;
    }
    next();
  };
}
