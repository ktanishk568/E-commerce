import { z } from 'zod';
import { AppError } from '../utils/errors.js';

const uuidSchema = z.string().uuid('Invalid resource ID format (expected UUID)');

export function parseBody<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new AppError(400, 'Validation failed', 'VALIDATION_ERROR', parsed.error.flatten());
  }
  return parsed.data;
}

export function parseQuery<T extends z.ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new AppError(400, 'Invalid query parameters', 'VALIDATION_ERROR', parsed.error.flatten());
  }
  return parsed.data;
}

export function parseUuid(value: unknown, fieldName = 'id'): string {
  const parsed = uuidSchema.safeParse(value);
  if (!parsed.success) {
    throw new AppError(400, `Invalid ${fieldName} (expected a valid UUID)`, 'INVALID_ID');
  }
  return parsed.data;
}
