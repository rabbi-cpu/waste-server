import type { HydratedDocument } from 'mongoose';
import type { ICollectionRequest } from '../models/CollectionRequest.js';
import { User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { addIdFields } from '../utils/serialize.js';

/** Statuses in which an operator is actively responsible for a request. */
export const ACTIVE_ASSIGNMENT_STATUSES = [
  'APPROVED',
  'SCHEDULED',
  'COLLECTED',
  'AWAITING_PAYMENT',
  'PAID',
] as const;

/** Fields that list endpoints allow in the `sort` query parameter. */
export const REQUEST_SORT_FIELDS = [
  'createdAt',
  'updatedAt',
  'preferredDate',
  'confirmedDate',
  'collectedAt',
  'estimatedFee',
  'finalFee',
  'requestStatus',
  'paymentStatus',
  'requestNumber',
] as const;

export const REQUEST_DETAIL_POPULATE = [
  { path: 'customerId', select: 'name email phone image role isActive' },
  { path: 'operatorId', select: 'name email phone image role isActive' },
  { path: 'areaId', select: 'name city description isActive' },
];

export const REQUEST_LIST_POPULATE = [
  { path: 'customerId', select: 'name email phone' },
  { path: 'operatorId', select: 'name email phone' },
  { path: 'areaId', select: 'name city' },
];

/** Rounds a monetary amount to two decimal places. */
export function roundFee(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Finds an OPERATOR account that can be assigned to a request. Throws 404 if
 * the account does not exist (or is not an operator) and 400 if deactivated.
 */
export async function findAssignableOperator(operatorId: string) {
  const operator = await User.findOne({ _id: operatorId, role: 'OPERATOR' }).lean();

  if (!operator) {
    throw new AppError('Operator not found.', 404);
  }

  if (operator.isActive !== true) {
    throw new AppError('The selected operator is inactive and cannot be assigned.', 400);
  }

  return operator;
}

/** Populates a request document with customer, operator, and area details. */
export async function serializeRequestWithDetails(
  request: HydratedDocument<ICollectionRequest>,
) {
  await request.populate(REQUEST_DETAIL_POPULATE);
  return addIdFields(request.toObject());
}
