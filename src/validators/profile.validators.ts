import { z } from 'zod';
import { nameSchema, nullablePhoneInput, nullableUrlSchema } from './common.js';

/**
 * Only `name`, `phone`, and `image` are accepted. Any other field (including
 * `email`, `role`, and `isActive`) is stripped by Zod and never reaches the
 * update query.
 */
export const updateProfileSchema = z.object({
  name: nameSchema.optional(),
  phone: nullablePhoneInput,
  image: nullableUrlSchema,
});

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
