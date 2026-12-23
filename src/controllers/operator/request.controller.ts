import type { QueryFilter } from 'mongoose';
import { ObjectId } from 'mongodb';
import { CollectionRequest, type ICollectionRequest } from '../../models/CollectionRequest.js';
import { User } from '../../models/User.js';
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
import {
  deleteCloudinaryImage,
  uploadToCloudinary,
  type UploadedImage,
} from '../../utils/cloudinaryUpload.js';
import { buildPaginationMeta, escapeRegex, parseSort } from '../../utils/query.js';
import { addIdFields } from '../../utils/serialize.js';
import type {
  CollectRequestInput,
  RecyclingRequestInput,
  RequestListQuery,
  ScheduleRequestInput,
} from '../../validators/request.validators.js';

const COLLECTION_PROOF_FOLDER = 'smart-waste/collection-proofs';
const WEIGHT_TOLERANCE = 0.001;

/**
 * Loads a collection request and enforces that it is assigned to the given
 * operator. Returns 404 when missing and 403 when assigned elsewhere or not
 * yet assigned.
 */
async function findAssignedRequest(id: string, operatorId: string) {
  const request = await CollectionRequest.findById(id);

  if (!request) {
    throw new AppError('Collection request not found.', 404);
  }

  if (!request.operatorId || request.operatorId.toString() !== operatorId) {
    throw new AppError('You do not have permission to access this request.', 403);
  }

  return request;
}

function assertNoDuplicateCategories(items: readonly { categoryId: string }[]): void {
  const seen = new Set<string>();

  for (const item of items) {
    const key = item.categoryId.toLowerCase();
    if (seen.has(key)) {
      throw new AppError(
        'Duplicate categories are not allowed in the items list.',
        400,
        [{ field: 'items', message: 'Duplicate categoryId in items' }],
      );
    }
    seen.add(key);
  }
}

/**
 * GET /api/operator/requests
 * Lists only requests assigned to the authenticated operator, with search,
 * status filter, sorting, and pagination.
 */
export const listAssignedRequests = asyncHandler(async (req, res) => {
  const authUser = getAuthUser(req);
  const query = req.query as unknown as RequestListQuery;

  const filter: QueryFilter<ICollectionRequest> = {
    operatorId: new ObjectId(authUser.id),
  };

  if (query.requestStatus) {
    filter.requestStatus = query.requestStatus;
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
 * GET /api/operator/requests/:id
 * Returns a single request after verifying it is assigned to this operator.
 */
export const getAssignedRequest = asyncHandler(async (req, res) => {
  const authUser = getAuthUser(req);
  const { id } = req.params as { id: string };

  const request = await findAssignedRequest(id, authUser.id);
  await request.populate(REQUEST_DETAIL_POPULATE);

  res.status(200).json({
    success: true,
    request: addIdFields(request.toObject()),
  });
});

/**
 * PATCH /api/operator/requests/:id/schedule
 * Schedules an APPROVED request and notifies the customer.
 */
export const scheduleRequest = asyncHandler(async (req, res) => {
  const authUser = getAuthUser(req);
  const { id } = req.params as { id: string };
  const body = req.body as ScheduleRequestInput;

  const request = await findAssignedRequest(id, authUser.id);

  if (request.requestStatus !== 'APPROVED') {
    throw new AppError(
      `Only requests with status APPROVED can be scheduled. Current status: ${request.requestStatus}.`,
      409,
    );
  }

  request.confirmedDate = body.confirmedDate;
  request.confirmedTimeSlot = body.confirmedTimeSlot;
  request.requestStatus = 'SCHEDULED';
  await request.save();

  const dateLabel = body.confirmedDate.toISOString().slice(0, 10);

  await createNotification({
    userId: request.customerId,
    title: 'Pickup Scheduled',
    message: `Your collection request ${request.requestNumber} is scheduled for ${dateLabel} (${body.confirmedTimeSlot}).`,
    type: 'REQUEST_SCHEDULED',
    relatedRequestId: request._id,
  });

  const populated = await serializeRequestWithDetails(request);

  res.status(200).json({
    success: true,
    message: 'Collection request scheduled successfully.',
    request: populated,
  });
});

/**
 * PATCH /api/operator/requests/:id/collect
 * Records actual weights for a SCHEDULED request, computes the final fee from
 * the request's saved unit prices on the backend, and moves the request to
 * AWAITING_PAYMENT.
 */
export const collectRequest = asyncHandler(async (req, res) => {
  const authUser = getAuthUser(req);
  const { id } = req.params as { id: string };
  const body = req.body as CollectRequestInput;

  const request = await findAssignedRequest(id, authUser.id);

  if (request.requestStatus !== 'SCHEDULED') {
    throw new AppError(
      `Only requests with status SCHEDULED can be collected. Current status: ${request.requestStatus}.`,
      409,
    );
  }

  assertNoDuplicateCategories(body.items);

  const submittedWeights = new Map(
    body.items.map((item) => [item.categoryId.toLowerCase(), item.actualWeight] as const),
  );
  const requestCategoryIds = new Set(
    request.items.map((item) => item.categoryId.toString().toLowerCase()),
  );

  const unknownCategoryIds = [...submittedWeights.keys()].filter(
    (categoryId) => !requestCategoryIds.has(categoryId),
  );
  if (unknownCategoryIds.length > 0) {
    throw new AppError('One or more submitted categories are not part of this request.', 400, [
      ...unknownCategoryIds.map((categoryId) => ({
        field: 'items',
        message: `Category ${categoryId} is not part of this request`,
      })),
    ]);
  }

  const missingCategoryIds = [...requestCategoryIds].filter(
    (categoryId) => !submittedWeights.has(categoryId),
  );
  if (missingCategoryIds.length > 0) {
    throw new AppError('Actual weight is required for every item in the request.', 400, [
      ...missingCategoryIds.map((categoryId) => ({
        field: 'items',
        message: `Missing actualWeight for category ${categoryId}`,
      })),
    ]);
  }

  let finalFee = 0;

  for (const item of request.items) {
    const actualWeight = submittedWeights.get(item.categoryId.toString().toLowerCase());

    if (actualWeight === undefined || !(actualWeight > 0)) {
      throw new AppError('Actual weight must be greater than 0 for every item.', 400, [
        { field: 'items', message: `Invalid actualWeight for category ${item.categoryName}` },
      ]);
    }

    // Price comes strictly from the snapshot saved when the request was
    // created; any client-sent price or fee is never used.
    item.actualWeight = actualWeight;
    finalFee += actualWeight * item.unitPrice;
  }

  finalFee = roundFee(finalFee);

  let uploaded: UploadedImage | undefined;
  if (req.file) {
    uploaded = await uploadToCloudinary(req.file.buffer, { folder: COLLECTION_PROOF_FOLDER });
  }

  const proofImage = uploaded?.secureUrl ?? body.collectionProofImage;
  if (proofImage) {
    request.collectionProofImage = proofImage;
  }
  if (body.collectionNotes !== undefined) {
    request.collectionNotes = body.collectionNotes;
  }

  request.collectedAt = new Date();
  request.finalFee = finalFee;
  request.requestStatus = 'AWAITING_PAYMENT';

  try {
    await request.save();
  } catch (error) {
    if (uploaded) {
      await deleteCloudinaryImage(uploaded.publicId);
    }
    throw error;
  }

  await createNotification({
    userId: request.customerId,
    title: 'Waste Collected',
    message: `Your waste for request ${request.requestNumber} has been collected. Final fee: ${finalFee}.`,
    type: 'REQUEST_COLLECTED',
    relatedRequestId: request._id,
  });

  const populated = await serializeRequestWithDetails(request);

  res.status(200).json({
    success: true,
    message: 'Waste collected successfully. The request is now awaiting payment.',
    request: populated,
  });
});

/**
 * PATCH /api/operator/requests/:id/recycling
 * Records recycling / non-recycling weights for a PAID request. For every
 * item, recyclableWeight + nonRecyclableWeight must equal the recorded
 * actualWeight within 0.001 kg. Marks each submitted item PROCESSED.
 */
export const processRecycling = asyncHandler(async (req, res) => {
  const authUser = getAuthUser(req);
  const { id } = req.params as { id: string };
  const body = req.body as RecyclingRequestInput;

  const request = await findAssignedRequest(id, authUser.id);

  if (request.requestStatus !== 'PAID' || request.paymentStatus !== 'PAID') {
    throw new AppError(
      `Recycling details can only be recorded when the request status and payment status are both PAID. Current status: ${request.requestStatus}, payment status: ${request.paymentStatus}.`,
      409,
    );
  }

  assertNoDuplicateCategories(body.items);

  const itemsByCategoryId = new Map(
    request.items.map((item) => [item.categoryId.toString().toLowerCase(), item] as const),
  );

  // Validate all submitted items before mutating the document.
  const validatedEntries: {
    item: (typeof request.items)[number];
    input: (typeof body.items)[number];
  }[] = [];

  for (const input of body.items) {
    const item = itemsByCategoryId.get(input.categoryId.toLowerCase());

    if (!item) {
      throw new AppError(
        `Category ${input.categoryId} is not part of this collection request.`,
        400,
        [{ field: 'items', message: `Category ${input.categoryId} is not part of this request` }],
      );
    }

    if (item.actualWeight === undefined || item.actualWeight === null) {
      throw new AppError(
        `Actual weight has not been recorded for category "${item.categoryName}".`,
        400,
        [{ field: 'items', message: `Missing actualWeight for category ${item.categoryName}` }],
      );
    }

    const totalWeight = input.recyclableWeight + input.nonRecyclableWeight;

    if (Math.abs(totalWeight - item.actualWeight) >= WEIGHT_TOLERANCE) {
      const message = `For category "${item.categoryName}", recyclableWeight + nonRecyclableWeight (${totalWeight}) must equal actualWeight (${item.actualWeight}) within ${WEIGHT_TOLERANCE}.`;
      throw new AppError(message, 400, [
        { field: 'items', message },
      ]);
    }

    validatedEntries.push({ item, input });
  }

  for (const { item, input } of validatedEntries) {
    item.recyclableWeight = input.recyclableWeight;
    item.nonRecyclableWeight = input.nonRecyclableWeight;
    if (input.recyclingCenter !== undefined) {
      item.recyclingCenter = input.recyclingCenter;
    }
    if (input.processingNotes !== undefined) {
      item.processingNotes = input.processingNotes;
    }
    item.processingStatus = 'PROCESSED';
  }

  await request.save();

  const populated = await serializeRequestWithDetails(request);

  res.status(200).json({
    success: true,
    message: 'Recycling details saved successfully.',
    request: populated,
  });
});

/**
 * PATCH /api/operator/requests/:id/complete
 * Completes a PAID request only when every item has been PROCESSED. Notifies
 * the customer and all active admins.
 */
export const completeRequest = asyncHandler(async (req, res) => {
  const authUser = getAuthUser(req);
  const { id } = req.params as { id: string };

  const request = await findAssignedRequest(id, authUser.id);

  if (request.requestStatus !== 'PAID') {
    throw new AppError(
      `Only requests with status PAID can be completed. Current status: ${request.requestStatus}.`,
      409,
    );
  }

  const unprocessedItems = request.items.filter((item) => item.processingStatus !== 'PROCESSED');

  if (request.items.length === 0 || unprocessedItems.length > 0) {
    const errors =
      unprocessedItems.length > 0
        ? unprocessedItems.map((item) => ({
            field: 'items',
            message: `Item "${item.categoryName}" has not been processed`,
          }))
        : undefined;

    throw new AppError(
      'All waste items must be processed (processingStatus PROCESSED) before the request can be completed.',
      409,
      errors,
    );
  }

  request.requestStatus = 'COMPLETED';
  await request.save();

  await createNotification({
    userId: request.customerId,
    title: 'Request Completed',
    message: `Your collection request ${request.requestNumber} has been completed.`,
    type: 'REQUEST_COMPLETED',
    relatedRequestId: request._id,
  });

  await notifyAdmins({
    title: 'Request Completed',
    message: `Collection request ${request.requestNumber} has been completed by operator ${authUser.name}.`,
    type: 'REQUEST_COMPLETED',
    relatedRequestId: request._id,
  });

  const populated = await serializeRequestWithDetails(request);

  res.status(200).json({
    success: true,
    message: 'Collection request completed successfully.',
    request: populated,
  });
});
