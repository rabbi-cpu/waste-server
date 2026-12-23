import { z } from 'zod';

export const emptyToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

export const emptyToNull = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? null : value;

/** Mongo ObjectId as a 24-character hex string. */
export const objectIdSchema = z
  .string()
  .trim()
  .regex(/^[0-9a-fA-F]{24}$/, 'Invalid id');

export const idParamsSchema = z.object({ id: objectIdSchema });

/**
 * Accepts real booleans (JSON) and string/number equivalents (multipart and
 * query-string values such as "true", "false", "1", "0").
 */
export const booleanInputSchema = z.preprocess((value) => {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    if (value === 1) return true;
    if (value === 0) return false;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
    if (['false', '0', 'no', 'off'].includes(normalized)) return false;
  }
  return value;
}, z.boolean({ message: 'Must be a boolean value (true or false)' }));

export const optionalBooleanInput = z.preprocess(emptyToUndefined, booleanInputSchema.optional());

export const nameSchema = z
  .string()
  .trim()
  .min(2, 'Name must be at least 2 characters long')
  .max(100, 'Name cannot exceed 100 characters');

export const phoneSchema = z
  .string()
  .trim()
  .regex(/^[+]?[\d\s\-()]{7,20}$/, 'Invalid phone number');

/** Optional phone for create payloads; blank multipart values are ignored. */
export const optionalPhoneInput = z.preprocess(emptyToUndefined, phoneSchema.optional());

/** Optional phone for update payloads; null or blank clears the value. */
export const nullablePhoneInput = z.preprocess(emptyToNull, phoneSchema.nullable().optional());

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ message: 'A valid email address is required' }));

/** Optional URL field; blank multipart values are ignored. */
export const optionalUrlSchema = z.preprocess(
  emptyToUndefined,
  z.url({ message: 'Must be a valid URL' }).optional(),
);

/** Optional URL field for updates; null or blank clears the value. */
export const nullableUrlSchema = z.preprocess(
  emptyToNull,
  z.url({ message: 'Must be a valid URL' }).nullable().optional(),
);

/** Parses a JSON-encoded array/object sent through multipart/form-data. */
export function parseJsonString(value: unknown): unknown {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) {
      return undefined;
    }
    try {
      return JSON.parse(trimmed) as unknown;
    } catch {
      return value;
    }
  }
  return value;
}

/**
 * Accepts either a real array (JSON or repeated multipart fields), a JSON array
 * string, or a comma-separated string.
 */
export function parseStringArray(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return [];
  }
  if (trimmed.startsWith('[')) {
    try {
      return JSON.parse(trimmed) as unknown;
    } catch {
      return value;
    }
  }
  return trimmed
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export const paginationQuerySchema = z.object({
  page: z.coerce
    .number({ message: 'page must be a number' })
    .int('page must be an integer')
    .min(1, 'page must be at least 1')
    .default(1),
  limit: z.coerce
    .number({ message: 'limit must be a number' })
    .int('limit must be an integer')
    .min(1, 'limit must be at least 1')
    .max(100, 'limit cannot exceed 100')
    .default(10),
});

export const listQueryBaseSchema = paginationQuerySchema.extend({
  search: z.preprocess(emptyToUndefined, z.string().trim().max(100).optional()),
  sort: z.preprocess(emptyToUndefined, z.string().trim().max(200).optional()),
});

export const descriptionSchema = z.string().trim().max(1000, 'Description cannot exceed 1000 characters');
