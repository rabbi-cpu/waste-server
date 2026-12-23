import { z } from 'zod';
import {
  descriptionSchema,
  listQueryBaseSchema,
  nameSchema,
  optionalBooleanInput,
} from './common.js';

const citySchema = z
  .string()
  .trim()
  .min(2, 'City must be at least 2 characters long')
  .max(100, 'City cannot exceed 100 characters');

export const createAreaSchema = z.object({
  name: nameSchema,
  city: citySchema,
  description: descriptionSchema.optional(),
  isActive: optionalBooleanInput,
});

export const updateAreaSchema = z.object({
  name: nameSchema.optional(),
  city: citySchema.optional(),
  description: descriptionSchema.optional(),
  isActive: optionalBooleanInput,
});

export const areaListQuerySchema = listQueryBaseSchema.extend({
  isActive: optionalBooleanInput,
});

export type CreateAreaInput = z.infer<typeof createAreaSchema>;
export type UpdateAreaInput = z.infer<typeof updateAreaSchema>;
export type AreaListQuery = z.infer<typeof areaListQuerySchema>;
