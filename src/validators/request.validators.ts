import { z } from 'zod';
import { PAYMENT_STATUSES, REQUEST_STATUSES } from '../models/CollectionRequest.js';
import {
  descriptionSchema,
  emptyToUndefined,
  listQueryBaseSchema,
  objectIdSchema,
  optionalUrlSchema,
  parseJsonString,
} from './common.js';

// ---------------------------------------------------------------------------
// Customer: create request
// ---------------------------------------------------------------------------

const positiveNumber = (message: string) =>
  z.preprocess(
    emptyToUndefined,
    z.coerce.number({ message }).finite(message).positive(message),
  );

const createRequestItemSchema = z.object({
  categoryId: objectIdSchema,
  estimatedWeight: positiveNumber('Estimated weight must be greater than 0'),
  description: descriptionSchema.optional(),
  wasteImage: optionalUrlSchema,
});

export const createCollectionRequestSchema = z.object({
  items: z.preprocess(
    parseJsonString,
    z
      .array(createRequestItemSchema)
      .min(1, 'At least one waste item is required')
      .max(50, 'A request cannot contain more than 50 items'),
  ),
  pickupAddress: z
    .string()
    .trim()
    .min(5, 'Pickup address must be at least 5 characters long')
    .max(500, 'Pickup address cannot exceed 500 characters'),
  areaId: objectIdSchema,
  preferredDate: z.coerce.date({ message: 'Preferred date must be a valid date' }),
  preferredTimeSlot: z
    .string()
    .trim()
    .min(1, 'Preferred time slot is required')
    .max(100, 'Preferred time slot cannot exceed 100 characters'),
  instructions: z
    .string()
    .trim()
    .max(1000, 'Instructions cannot exceed 1000 characters')
    .optional(),
});

// ---------------------------------------------------------------------------
// List queries
// ---------------------------------------------------------------------------

const requestStatusFilter = z.preprocess(
  emptyToUndefined,
  z.enum(REQUEST_STATUSES, { message: 'Invalid request status' }).optional(),
);

const paymentStatusFilter = z.preprocess(
  emptyToUndefined,
  z.enum(PAYMENT_STATUSES, { message: 'Invalid payment status' }).optional(),
);

export const requestListQuerySchema = listQueryBaseSchema.extend({
  requestStatus: requestStatusFilter,
});

export const adminRequestListQuerySchema = requestListQuerySchema.extend({
  paymentStatus: paymentStatusFilter,
});

// ---------------------------------------------------------------------------
// Admin transitions
// ---------------------------------------------------------------------------

export const assignOperatorSchema = z.object({
  operatorId: objectIdSchema,
});

export const rejectRequestSchema = z.object({
  rejectionReason: z
    .string()
    .trim()
    .min(1, 'Rejection reason is required')
    .max(1000, 'Rejection reason cannot exceed 1000 characters'),
});

// ---------------------------------------------------------------------------
// Operator transitions
// ---------------------------------------------------------------------------

export const scheduleRequestSchema = z.object({
  confirmedDate: z.coerce.date({ message: 'Confirmed date must be a valid date' }),
  confirmedTimeSlot: z
    .string()
    .trim()
    .min(1, 'Confirmed time slot is required')
    .max(100, 'Confirmed time slot cannot exceed 100 characters'),
});

const collectItemSchema = z.object({
  categoryId: objectIdSchema,
  actualWeight: positiveNumber('Actual weight must be greater than 0'),
});

export const collectRequestSchema = z.object({
  items: z.preprocess(
    parseJsonString,
    z.array(collectItemSchema).min(1, 'At least one item is required'),
  ),
  collectionProofImage: optionalUrlSchema,
  collectionNotes: z
    .string()
    .trim()
    .max(2000, 'Collection notes cannot exceed 2000 characters')
    .optional(),
});

const nonNegativeNumber = (message: string) =>
  z.preprocess(
    emptyToUndefined,
    z.coerce.number({ message }).finite(message).min(0, message),
  );

const recyclingItemSchema = z.object({
  categoryId: objectIdSchema,
  recyclableWeight: nonNegativeNumber('Recyclable weight cannot be negative'),
  nonRecyclableWeight: nonNegativeNumber('Non-recyclable weight cannot be negative'),
  recyclingCenter: z
    .string()
    .trim()
    .max(200, 'Recycling center cannot exceed 200 characters')
    .optional(),
  processingNotes: z
    .string()
    .trim()
    .max(2000, 'Processing notes cannot exceed 2000 characters')
    .optional(),
});

export const recyclingRequestSchema = z.object({
  items: z.preprocess(
    parseJsonString,
    z.array(recyclingItemSchema).min(1, 'At least one item is required'),
  ),
});

export type CreateCollectionRequestInput = z.infer<typeof createCollectionRequestSchema>;
export type RequestListQuery = z.infer<typeof requestListQuerySchema>;
export type AdminRequestListQuery = z.infer<typeof adminRequestListQuerySchema>;
export type AssignOperatorInput = z.infer<typeof assignOperatorSchema>;
export type RejectRequestInput = z.infer<typeof rejectRequestSchema>;
export type ScheduleRequestInput = z.infer<typeof scheduleRequestSchema>;
export type CollectRequestInput = z.infer<typeof collectRequestSchema>;
export type RecyclingRequestInput = z.infer<typeof recyclingRequestSchema>;
