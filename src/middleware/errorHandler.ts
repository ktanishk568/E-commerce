import type { NextFunction, Request, Response } from 'express';
import { isAppError } from '../utils/errors.js';

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({
    error: 'Route not found',
    code: 'NOT_FOUND',
    path: req.originalUrl,
  });
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (isAppError(err)) {
    res.status(err.statusCode).json({
      error: err.message,
      code: err.code,
      ...(err.details !== undefined ? { details: err.details } : {}),
    });
    return;
  }

  const pgErr = err as { code?: string; type?: string; status?: number; message?: string };

  if (pgErr?.type === 'entity.parse.failed') {
    res.status(400).json({
      error: 'Malformed JSON request body',
      code: 'INVALID_JSON',
    });
    return;
  }

  if (pgErr?.code === '22P02') {
    res.status(400).json({
      error: 'Invalid identifier format',
      code: 'INVALID_ID',
    });
    return;
  }

  if (pgErr?.code === '23505') {
    res.status(409).json({
      error: 'Resource already exists',
      code: 'CONFLICT',
    });
    return;
  }

  console.error('Unhandled API error:', err);
  res.status(500).json({
    error: 'Internal server error',
    code: 'INTERNAL_SERVER_ERROR',
  });
}
