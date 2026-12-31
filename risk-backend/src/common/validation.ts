import { z } from 'zod';
import { ValidationError } from './errors';

export const uuidSchema = z.string().uuid();

export const positiveNumberSchema = z.number().finite().positive();

export const decimalStringOrNumber = z
  .union([z.number().finite(), z.string().trim().regex(/^-?\d+(?:\.\d+)?$/)])
  .transform((v) => String(v));

export function parseWithSchema<T extends z.ZodType>(
  schema: T,
  input: unknown,
  label = 'Request validation failed',
): z.infer<T> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues.map((i) => ({
        field: i.path.length > 0 ? i.path.join('.') : undefined,
        message: i.message,
      })),
      label,
    );
  }
  return parsed.data;
}

export function parseUuidParam(value: unknown, field = 'id'): string {
  const parsed = uuidSchema.safeParse(value);
  if (!parsed.success) {
    throw new ValidationError([{ field, message: 'Must be a valid UUID' }]);
  }
  return parsed.data;
}
