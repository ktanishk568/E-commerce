import { Router } from 'express';
import bcrypt from 'bcrypt';
import { metric } from '@vercel/functions';
import { z } from 'zod';
import { getConfig } from '../config/env.js';
import type { Database } from '../db/types.js';
import { authenticate, sanitizeUser, signToken } from '../middleware/auth.js';
import { parseBody } from '../middleware/validate.js';
import { AppError } from '../utils/errors.js';

const BCRYPT_SALT_ROUNDS = 10;

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  email: z.string().trim().email('Valid email is required').max(255),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
  role: z.enum(['customer', 'admin']).optional().default('customer'),
  adminSecret: z.string().optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
});

export function createAuthRouter(db: Database): Router {
  const router = Router();

  router.post('/register', async (req, res, next) => {
    const startedAt = performance.now();
    try {
      const body = parseBody(registerSchema, req.body);

      if (body.role === 'admin') {
        const { adminRegisterSecret } = getConfig();
        if (!adminRegisterSecret || body.adminSecret !== adminRegisterSecret) {
          metric('auth.register', 1, { outcome: 'forbidden_admin' });
          throw new AppError(
            403,
            'Admin registration requires a valid adminSecret',
            'ADMIN_REGISTRATION_FORBIDDEN',
          );
        }
      }

      const existing = await db.findUserByEmail(body.email);
      if (existing) {
        metric('auth.register', 1, { outcome: 'conflict' });
        throw new AppError(409, 'A user with this email already exists', 'EMAIL_TAKEN');
      }

      const passwordHash = await bcrypt.hash(body.password, BCRYPT_SALT_ROUNDS);
      const user = await db.createUser({
        name: body.name,
        email: body.email.toLowerCase(),
        passwordHash,
        role: body.role,
      });

      const token = signToken(user);
      metric('auth.register', 1, { outcome: 'success', role: user.role });

      res.status(201).json({
        message: 'User registered successfully',
        user: sanitizeUser(user),
        token,
      });
    } catch (err) {
      next(err);
    } finally {
      metric('auth.register.duration_ms', performance.now() - startedAt);
    }
  });

  router.post('/login', async (req, res, next) => {
    const startedAt = performance.now();
    try {
      const body = parseBody(loginSchema, req.body);
      const user = await db.findUserByEmail(body.email);

      if (!user) {
        metric('auth.login', 1, { outcome: 'invalid_credentials' });
        throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
      }

      const isValid = await bcrypt.compare(body.password, user.passwordHash);
      if (!isValid) {
        metric('auth.login', 1, { outcome: 'invalid_credentials' });
        throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
      }

      const token = signToken(user);
      metric('auth.login', 1, { outcome: 'success', role: user.role });

      res.json({
        message: 'Login successful',
        user: sanitizeUser(user),
        token,
      });
    } catch (err) {
      next(err);
    } finally {
      metric('auth.login.duration_ms', performance.now() - startedAt);
    }
  });

  router.get('/me', authenticate, async (req, res, next) => {
    try {
      const user = await db.findUserById(req.user!.sub);
      if (!user) {
        throw new AppError(404, 'User not found', 'USER_NOT_FOUND');
      }
      res.json({ user: sanitizeUser(user) });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
