import { z } from 'zod';
import { objectIdSchema, paginationQuerySchema } from './common.js';

export const createCheckoutSessionSchema = z.object({
  requestId: objectIdSchema,
});

export const verifyCheckoutSessionSchema = z.object({
  sessionId: z
    .string()
    .trim()
    .min(1, 'sessionId is required')
    .max(255, 'sessionId cannot exceed 255 characters'),
});

/** Pagination for `GET /api/payments/my`. */
export const paymentListQuerySchema = paginationQuerySchema;

export type CreateCheckoutSessionInput = z.infer<typeof createCheckoutSessionSchema>;
export type VerifyCheckoutSessionInput = z.infer<typeof verifyCheckoutSessionSchema>;
export type PaymentListQuery = z.infer<typeof paymentListQuerySchema>;
