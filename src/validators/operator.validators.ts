import { z } from 'zod';
import {
  emailSchema,
  listQueryBaseSchema,
  nameSchema,
  nullablePhoneInput,
  nullableUrlSchema,
  optionalBooleanInput,
  optionalPhoneInput,
  optionalUrlSchema,
} from './common.js';

export const createOperatorSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long')
    .max(128, 'Password cannot exceed 128 characters'),
  phone: optionalPhoneInput,
  image: optionalUrlSchema,
});

/** Email cannot be changed through this endpoint. */
export const updateOperatorSchema = z.object({
  name: nameSchema.optional(),
  phone: nullablePhoneInput,
  image: nullableUrlSchema,
  isActive: optionalBooleanInput,
});

export const operatorListQuerySchema = listQueryBaseSchema.extend({
  isActive: optionalBooleanInput,
});

export type CreateOperatorInput = z.infer<typeof createOperatorSchema>;
export type UpdateOperatorInput = z.infer<typeof updateOperatorSchema>;
export type OperatorListQuery = z.infer<typeof operatorListQuerySchema>;
