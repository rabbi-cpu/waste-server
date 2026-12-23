import { z } from 'zod';
import {
  descriptionSchema,
  emptyToUndefined,
  listQueryBaseSchema,
  nameSchema,
  optionalBooleanInput,
  optionalUrlSchema,
  parseStringArray,
} from './common.js';

const examplesSchema = z.preprocess(
  parseStringArray,
  z
    .array(z.string().trim().min(1, 'Example cannot be empty').max(100, 'Example cannot exceed 100 characters'))
    .max(50, 'A category cannot have more than 50 examples')
    .optional(),
);

const pricePerKgSchema = z.preprocess(
  emptyToUndefined,
  z.coerce
    .number({ message: 'Price per kg must be a number' })
    .finite('Price per kg must be a finite number')
    .min(0, 'Price per kg cannot be negative')
    .max(1_000_000, 'Price per kg is too large'),
);

/**
 * Accepts JSON or multipart/form-data bodies. In multipart requests the image
 * itself is sent as the `image` file field; in JSON requests `image` is a URL.
 */
export const createCategorySchema = z.object({
  name: nameSchema,
  description: descriptionSchema.optional(),
  image: optionalUrlSchema,
  examples: examplesSchema,
  pricePerKg: pricePerKgSchema,
  isActive: optionalBooleanInput,
});

export const updateCategorySchema = z.object({
  name: nameSchema.optional(),
  description: descriptionSchema.optional(),
  image: optionalUrlSchema,
  examples: examplesSchema,
  pricePerKg: pricePerKgSchema.optional(),
  isActive: optionalBooleanInput,
});

export const categoryListQuerySchema = listQueryBaseSchema.extend({
  isActive: optionalBooleanInput,
});

export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type CategoryListQuery = z.infer<typeof categoryListQuerySchema>;
