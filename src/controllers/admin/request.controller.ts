import type { QueryFilter } from 'mongoose';
import {
  CollectionRequest,
  type ICollectionRequest,
} from '../../models/CollectionRequest.js';
import { User } from '../../models/User.js';
import { createNotification } from '../../services/notification.service.js';
import {
  findAssignableOperator,
  REQUEST_DETAIL_POPULATE,
  REQUEST_LIST_POPULATE,
  REQUEST_SORT_FIELDS,
  serializeRequestWithDetails,
} from '../../services/request.service.js';
import { AppError } from '../../utils/AppError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { buildPaginationMeta, escapeRegex, parseSort } from '../../utils/query.js';
import { addIdFields } from '../../utils/serialize.js';
import type {
  AdminRequestListQuery,
  AssignOperatorInput,
  RejectRequestInput,
} from '../../validators/request.validators.js';

const REJECTABLE_STATUSES: readonly string[] = ['REQUESTED', 'APPROVED', 'SCHEDULED'];
const REASSIGNABLE_STATUSES: readonly string[] = ['APPROVED', 'SCHEDULED'];

/**
 * GET /api/admin/requests
 * Lists all collection requests with search (request number, customer name,
 * pickup address), status filters, sorting, and pagination.
 */
export const listRequests = asyncHandler(async (req, res) => {
  const query = req.query as unknown as AdminRequestListQuery;
  const filter: QueryFilter<ICollectionRequest> = {};

  if (query.requestStatus) {
    filter.requestStatus = query.requestStatus;
  }

  if (query.paymentStatus) {
    filter.paymentStatus = query.paymentStatus;
  }

  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    const matchingCustomers = await User.find({ role: 'CUSTOMER', name: regex })
      .select('_id')
      .lean();

    filter.$or = [
      { requestNumber: regex },
      { pickupAddress: regex },
      { customerId: { $in: matchingCustomers.map((customer) => customer._id) } },
    ];
  }

  const sort = parseSort(query.sort, REQUEST_SORT_FIELDS, '-createdAt');
  const { page, limit } = query;
  const skip = (page - 1) * limit;

  const [requests, total] = await Promise.all([
    CollectionRequest.find(filter)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .populate(REQUEST_LIST_POPULATE)
      .lean(),
    CollectionRequest.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    requests: addIdFields(requests),
    pagination: buildPaginationMeta(total, page, limit),
  });
});

/**
 * GET /api/admin/requests/:id
 * Full request details with populated customer, operator, and service area.
 */
export const getRequest = asyncHandler(async (req, res) => {
  const { id } = req.params as { id: string };

  const request = await CollectionRequest.findById(id)
    .populate(REQUEST_DETAIL_POPULATE)
    .lean();

  if (!request) {
    throw new AppError('Collection request not found.', 404);
  }

  res.status(200).json({
    success: true,
    request: addIdFields(request),
  });
});

/**
 * PATCH /api/admin/requests/:id/approve
 * Approves a REQUESTED request and assigns an active operator. Notifies both
 * the customer and the assigned operator.
 */
export const approveRequest = asyncHandler(async (req, res) => {
  const { id } = req.params as { id: string };
  const body = req.body as AssignOperatorInput;

  const request = await CollectionRequest.findById(id);

  if (!request) {
    throw new AppError('Collection request not found.', 404);
  }

  if (request.requestStatus !== 'REQUESTED') {
    throw new AppError(
      `Only requests with status REQUESTED can be approved. Current status: ${request.requestStatus}.`,
      409,
    );
  }

  const operator = await findAssignableOperator(body.operatorId);
  const customer = await User.findById(request.customerId).select('name').lean();
  const customerName = customer?.name ?? 'the customer';

  request.operatorId = operator._id;
  request.requestStatus = 'APPROVED';
  await request.save();

  await createNotification({
    userId: request.customerId,
    title: 'Request Approved',
    message: `Your collection request ${request.requestNumber} has been approved and assigned to ${operator.name}.`,
    type: 'REQUEST_APPROVED',
    relatedRequestId: request._id,
  });

  await createNotification({
    userId: operator._id,
    title: 'New Collection Assignment',
    message: `You have been assigned collection request ${request.requestNumber} for customer ${customerName}. Pickup address: ${request.pickupAddress}.`,
    type: 'REQUEST_ASSIGNED',
    relatedRequestId: request._id,
  });

  const populated = await serializeRequestWithDetails(request);

  res.status(200).json({
    success: true,
    message: 'Collection request approved and operator assigned.',
    request: populated,
  });
});

/**
 * PATCH /api/admin/requests/:id/reassign
 * Reassigns an active operator while the request is APPROVED or SCHEDULED.
 * Notifies the old operator, the new operator, and the customer.
 */
export const reassignRequest = asyncHandler(async (req, res) => {
  const { id } = req.params as { id: string };
  const body = req.body as AssignOperatorInput;

  const request = await CollectionRequest.findById(id);

  if (!request) {
    throw new AppError('Collection request not found.', 404);
  }

  if (!REASSIGNABLE_STATUSES.includes(request.requestStatus)) {
    throw new AppError(
      `Operators can only be reassigned while the request is APPROVED or SCHEDULED. Current status: ${request.requestStatus}.`,
      409,
    );
  }

  if (!request.operatorId) {
    throw new AppError('This request does not have an assigned operator to reassign.', 409);
  }

  if (request.operatorId.toString() === body.operatorId) {
    throw new AppError('This operator is already assigned to the request.', 400);
  }

  const newOperator = await findAssignableOperator(body.operatorId);
  const previousOperatorId = request.operatorId;

  request.operatorId = newOperator._id;
  await request.save();

  await createNotification({
    userId: previousOperatorId,
    title: 'Request Reassigned',
    message: `Collection request ${request.requestNumber} has been reassigned to another operator.`,
    type: 'REQUEST_UNASSIGNED',
    relatedRequestId: request._id,
  });

  await createNotification({
    userId: newOperator._id,
    title: 'New Collection Assignment',
    message: `You have been assigned collection request ${request.requestNumber}. Pickup address: ${request.pickupAddress}.`,
    type: 'REQUEST_ASSIGNED',
    relatedRequestId: request._id,
  });

  await createNotification({
    userId: request.customerId,
    title: 'Request Reassigned',
    message: `Your collection request ${request.requestNumber} has been assigned to a new operator (${newOperator.name}).`,
    type: 'REQUEST_REASSIGNED',
    relatedRequestId: request._id,
  });

  const populated = await serializeRequestWithDetails(request);

  res.status(200).json({
    success: true,
    message: 'Collection request reassigned successfully.',
    request: populated,
  });
});

/**
 * PATCH /api/admin/requests/:id/reject
 * Rejects a request that has not started collection yet (REQUESTED, APPROVED,
 * or SCHEDULED) and notifies the customer with the reason.
 */
export const rejectRequest = asyncHandler(async (req, res) => {
  const { id } = req.params as { id: string };
  const body = req.body as RejectRequestInput;

  const request = await CollectionRequest.findById(id);

  if (!request) {
    throw new AppError('Collection request not found.', 404);
  }

  if (!REJECTABLE_STATUSES.includes(request.requestStatus)) {
    throw new AppError(
      `Only requests that have not started collection can be rejected (REQUESTED, APPROVED, or SCHEDULED). Current status: ${request.requestStatus}.`,
      409,
    );
  }

  request.requestStatus = 'REJECTED';
  request.rejectionReason = body.rejectionReason;
  await request.save();

  await createNotification({
    userId: request.customerId,
    title: 'Request Rejected',
    message: `Your collection request ${request.requestNumber} was rejected. Reason: ${body.rejectionReason}`,
    type: 'REQUEST_REJECTED',
    relatedRequestId: request._id,
  });

  const populated = await serializeRequestWithDetails(request);

  res.status(200).json({
    success: true,
    message: 'Collection request rejected.',
    request: populated,
  });
});
