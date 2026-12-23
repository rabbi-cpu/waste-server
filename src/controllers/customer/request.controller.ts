import { randomInt } from 'node:crypto';
import type { QueryFilter } from 'mongoose';
import { ObjectId } from 'mongodb';
import {
  CollectionRequest,
  type ICollectionRequest,
  type ICollectionRequestItem,
} from '../../models/CollectionRequest.js';
import { ServiceArea } from '../../models/ServiceArea.js';
import { WasteCategory } from '../../models/WasteCategory.js';
import { createNotification, notifyAdmins } from '../../services/notification.service.js';
import {
  REQUEST_DETAIL_POPULATE,
  REQUEST_LIST_POPULATE,
  REQUEST_SORT_FIELDS,
  roundFee,
  serializeRequestWithDetails,
} from '../../services/request.service.js';
import { AppError } from '../../utils/AppError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { getAuthUser } from '../../utils/authUser.js';
import { buildPaginationMeta, escapeRegex, parseSort } from '../../utils/query.js';
import { addIdFields } from '../../utils/serialize.js';
import type {
  CreateCollectionRequestInput,
  RequestListQuery,
} from '../../validators/request.validators.js';

const CANCELLABLE_STATUSES: readonly string[] = ['REQUESTED', 'APPROVED', 'SCHEDULED'];
const REQUEST_NUMBER_ATTEMPTS = 10;

/** Generates a request number of the form `REQ-YYYYMMDD-XXXX` (UTC date). */
function generateRequestNumber(now: Date): string {
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const suffix = randomInt(0, 10_000).toString().padStart(4, '0');
  return `REQ-${yyyy}${mm}${dd}-${suffix}`;
}

function isDuplicateRequestNumberError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return false;
  }

  const duplicate = error as {
    code?: unknown;
    keyPattern?: Record<string, unknown>;
    keyValue?: Record<string, unknown>;
  };

  return (
    duplicate.code === 11000 &&
    Boolean(duplicate.keyPattern?.requestNumber || duplicate.keyValue?.requestNumber)
  );
}

/**
 * POST /api/customer/requests
 * Creates a collection request for the authenticated customer. Validates that
 * the service area and every category are active, snapshots category names and
 * prices, computes the estimated fee, and notifies admins.
 */
export const createRequest = asyncHandler(async (req, res) => {
  const authUser = getAuthUser(req);
  const body = req.body as CreateCollectionRequestInput;

  // Category ids are matched against request items during collection, so each
  // category may only appear once per request.
  const seenCategoryIds = new Set<string>();
  for (const item of body.items) {
    const key = item.categoryId.toLowerCase();
    if (seenCategoryIds.has(key)) {
      throw new AppError(
        'Duplicate categories are not allowed in a single request. Combine the weights for the same category into one item.',
        400,
        [{ field: 'items', message: 'Duplicate categoryId in items' }],
      );
    }
    seenCategoryIds.add(key);
  }

  const area = await ServiceArea.findById(body.areaId).lean();

  if (!area) {
    throw new AppError('Selected service area does not exist.', 400, [
      { field: 'areaId', message: 'Service area not found' },
    ]);
  }

  if (area.isActive !== true) {
    throw new AppError('Selected service area is not active.', 400, [
      { field: 'areaId', message: 'Service area is inactive' },
    ]);
  }

  const categories = await WasteCategory.find({
    _id: { $in: body.items.map((item) => item.categoryId) },
  }).lean();
  const categoriesById = new Map(
    categories.map((category) => [category._id.toString(), category] as const),
  );

  const items: ICollectionRequestItem[] = [];
  let estimatedFee = 0;

  for (const inputItem of body.items) {
    const category = categoriesById.get(inputItem.categoryId.toLowerCase());

    if (!category) {
      throw new AppError(`Waste category "${inputItem.categoryId}" does not exist.`, 400, [
        { field: 'items', message: `Unknown categoryId: ${inputItem.categoryId}` },
      ]);
    }

    if (category.isActive !== true) {
      throw new AppError(`Waste category "${category.name}" is not active.`, 400, [
        { field: 'items', message: `Category "${category.name}" is inactive` },
      ]);
    }

    // Snapshot the category name and price at request time.
    estimatedFee += inputItem.estimatedWeight * category.pricePerKg;

    items.push({
      categoryId: category._id,
      categoryName: category.name,
      unitPrice: category.pricePerKg,
      estimatedWeight: inputItem.estimatedWeight,
      ...(inputItem.description !== undefined ? { description: inputItem.description } : {}),
      ...(inputItem.wasteImage !== undefined ? { wasteImage: inputItem.wasteImage } : {}),
      processingStatus: 'PENDING',
    });
  }

  estimatedFee = roundFee(estimatedFee);

  const now = new Date();
  let created: InstanceType<typeof CollectionRequest> | null = null;

  for (let attempt = 0; attempt < REQUEST_NUMBER_ATTEMPTS; attempt += 1) {
    const requestNumber = generateRequestNumber(now);

    try {
      const requestDoc = new CollectionRequest({
        requestNumber,
        customerId: new ObjectId(authUser.id),
        items,
        pickupAddress: body.pickupAddress,
        areaId: area._id,
        preferredDate: body.preferredDate,
        preferredTimeSlot: body.preferredTimeSlot,
        ...(body.instructions !== undefined ? { instructions: body.instructions } : {}),
        estimatedFee,
        requestStatus: 'REQUESTED',
        paymentStatus: 'UNPAID',
      });

      created = await requestDoc.save();
      break;
    } catch (error) {
      if (isDuplicateRequestNumberError(error) && attempt < REQUEST_NUMBER_ATTEMPTS - 1) {
        continue;
      }
      throw error;
    }
  }

  if (!created) {
    throw new AppError('Could not generate a unique request number. Please try again.', 500);
  }

  await notifyAdmins({
    title: 'New Collection Request',
    message: `New collection request ${created.requestNumber} was submitted by ${authUser.name}.`,
    type: 'REQUEST_CREATED',
    relatedRequestId: created._id,
  });

  const populated = await serializeRequestWithDetails(created);

  res.status(201).json({
    success: true,
    message: 'Collection request created successfully.',
    request: populated,
  });
});

/**
 * GET /api/customer/requests
 * Lists only the authenticated customer's requests with search, status filter,
 * sorting, and pagination.
 */
export const listMyRequests = asyncHandler(async (req, res) => {
  const authUser = getAuthUser(req);
  const query = req.query as unknown as RequestListQuery;

  const filter: QueryFilter<ICollectionRequest> = {
    customerId: new ObjectId(authUser.id),
  };

  if (query.requestStatus) {
    filter.requestStatus = query.requestStatus;
  }

  if (query.search) {
    filter.requestNumber = { $regex: new RegExp(escapeRegex(query.search), 'i') };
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
 * GET /api/customer/requests/:id
 * Returns a single request after verifying it belongs to the customer.
 */
export const getMyRequest = asyncHandler(async (req, res) => {
  const authUser = getAuthUser(req);
  const { id } = req.params as { id: string };

  const request = await CollectionRequest.findById(id);

  if (!request) {
    throw new AppError('Collection request not found.', 404);
  }

  if (request.customerId.toString() !== authUser.id) {
    throw new AppError('You do not have permission to access this request.', 403);
  }

  await request.populate(REQUEST_DETAIL_POPULATE);

  res.status(200).json({
    success: true,
    request: addIdFields(request.toObject()),
  });
});

/**
 * PATCH /api/customer/requests/:id/cancel
 * Cancels the customer's request while it is REQUESTED, APPROVED, or
 * SCHEDULED and notifies admins (plus the assigned operator, if any).
 */
export const cancelMyRequest = asyncHandler(async (req, res) => {
  const authUser = getAuthUser(req);
  const { id } = req.params as { id: string };

  const request = await CollectionRequest.findById(id);

  if (!request) {
    throw new AppError('Collection request not found.', 404);
  }

  if (request.customerId.toString() !== authUser.id) {
    throw new AppError('You do not have permission to cancel this request.', 403);
  }

  if (!CANCELLABLE_STATUSES.includes(request.requestStatus)) {
    throw new AppError(
      `Only requests that have not started collection can be cancelled (REQUESTED, APPROVED, or SCHEDULED). Current status: ${request.requestStatus}.`,
      409,
    );
  }

  request.requestStatus = 'CANCELLED';
  await request.save();

  await notifyAdmins({
    title: 'Request Cancelled',
    message: `Collection request ${request.requestNumber} was cancelled by customer ${authUser.name}.`,
    type: 'REQUEST_CANCELLED',
    relatedRequestId: request._id,
  });

  if (request.operatorId) {
    await createNotification({
      userId: request.operatorId,
      title: 'Request Cancelled',
      message: `Collection request ${request.requestNumber} has been cancelled by the customer.`,
      type: 'REQUEST_CANCELLED',
      relatedRequestId: request._id,
    });
  }

  const populated = await serializeRequestWithDetails(request);

  res.status(200).json({
    success: true,
    message: 'Collection request cancelled successfully.',
    request: populated,
  });
});
