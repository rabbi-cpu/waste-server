import { ObjectId } from 'mongodb';
import type { QueryFilter } from 'mongoose';
import { authDb, getAuth } from '../../config/auth.js';
import { CollectionRequest } from '../../models/CollectionRequest.js';
import { User, type IUser } from '../../models/User.js';
import {
  ACTIVE_ASSIGNMENT_STATUSES,
  REQUEST_LIST_POPULATE,
} from '../../services/request.service.js';
import { AppError } from '../../utils/AppError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  deleteCloudinaryImage,
  uploadToCloudinary,
  type UploadedImage,
} from '../../utils/cloudinaryUpload.js';
import { buildPaginationMeta, escapeRegex, parseSort } from '../../utils/query.js';
import { addIdFields, hasDefinedFields } from '../../utils/serialize.js';
import type {
  CreateOperatorInput,
  OperatorListQuery,
  UpdateOperatorInput,
} from '../../validators/operator.validators.js';

const OPERATOR_IMAGE_FOLDER = 'smart-waste/operators';
const OPERATOR_SORT_FIELDS = ['createdAt', 'updatedAt', 'name', 'email', 'isActive'] as const;
const OPERATOR_FIELDS = 'name email emailVerified image phone role isActive createdAt updatedAt';

interface OperatorRequestCountRow {
  _id: ObjectId;
  total: number;
  active: number;
  completed: number;
}

/**
 * Converts errors thrown by Better Auth's server API into AppErrors so they
 * produce clear, consistent responses instead of generic 500s.
 */
function mapSignUpError(error: unknown): AppError {
  if (typeof error === 'object' && error !== null) {
    const err = error as {
      statusCode?: unknown;
      body?: { message?: unknown; code?: unknown };
      message?: unknown;
    };
    const bodyMessage = typeof err.body?.message === 'string' ? err.body.message : undefined;
    const message = bodyMessage ?? (typeof err.message === 'string' ? err.message : undefined);

    if (message && /already exists|already registered/i.test(message)) {
      return new AppError('A user with this email already exists.', 409);
    }

    if (typeof err.statusCode === 'number') {
      if (err.statusCode >= 400 && err.statusCode < 500) {
        return new AppError(message ?? 'Unable to create the operator account.', 400);
      }
      if (err.statusCode >= 500) {
        console.error('[operators] Better Auth sign-up failed:', error);
        return new AppError('Failed to create the operator account.', 502);
      }
    }
  }

  console.error('[operators] Unexpected sign-up error:', error);
  return new AppError('Failed to create the operator account.', 500);
}

/**
 * POST /api/admin/operators
 * Creates an Operator account through Better Auth's sign-up flow, promotes it
 * to the OPERATOR role, stores optional profile fields, and removes the
 * sign-up session.
 */
export const createOperator = asyncHandler(async (req, res) => {
  const body = req.body as CreateOperatorInput;

  const existingUser = await User.findOne({ email: body.email }).select('_id').lean();
  if (existingUser) {
    throw new AppError('A user with this email already exists.', 409);
  }

  let uploaded: UploadedImage | undefined;
  if (req.file) {
    uploaded = await uploadToCloudinary(req.file.buffer, { folder: OPERATOR_IMAGE_FOLDER });
  }
  const imageUrl = uploaded?.secureUrl ?? body.image;

  let userId: string;
  try {
    const signUpResult = await getAuth().api.signUpEmail({
      body: {
        name: body.name,
        email: body.email,
        password: body.password,
      },
    });
    userId = signUpResult.user.id;
  } catch (error) {
    if (uploaded) {
      await deleteCloudinaryImage(uploaded.publicId);
    }
    throw mapSignUpError(error);
  }

  const objectId = new ObjectId(userId);

  try {
    const updated = await User.findOneAndUpdate(
      { _id: objectId },
      {
        $set: {
          role: 'OPERATOR',
          name: body.name,
          ...(body.phone !== undefined ? { phone: body.phone } : {}),
          ...(imageUrl ? { image: imageUrl } : {}),
        },
      },
      { returnDocument: 'after', runValidators: true },
    )
      .select(OPERATOR_FIELDS)
      .lean();

    if (!updated) {
      throw new Error('The operator profile could not be updated after sign-up.');
    }

    // The admin-created account should not have an active login session.
    await authDb.collection('session').deleteMany({ userId: objectId });

    res.status(201).json({
      success: true,
      operator: addIdFields(updated),
    });
  } catch (error) {
    await Promise.allSettled([
      User.deleteOne({ _id: objectId }),
      authDb.collection('session').deleteMany({ userId: objectId }),
      authDb.collection('account').deleteMany({ userId: objectId }),
      ...(uploaded ? [deleteCloudinaryImage(uploaded.publicId)] : []),
    ]);
    throw error;
  }
});

/**
 * GET /api/admin/operators
 * Lists Operator accounts with search, isActive filter, sorting, pagination,
 * and assigned request counts.
 */
export const listOperators = asyncHandler(async (req, res) => {
  const query = req.query as unknown as OperatorListQuery;
  const filter: QueryFilter<IUser> = { role: 'OPERATOR' };

  if (query.isActive !== undefined) {
    filter.isActive = query.isActive;
  }

  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ name: regex }, { email: regex }, { phone: regex }];
  }

  const sort = parseSort(query.sort, OPERATOR_SORT_FIELDS);
  const { page, limit } = query;
  const skip = (page - 1) * limit;

  const [operators, total] = await Promise.all([
    User.find(filter).select(OPERATOR_FIELDS).sort(sort).skip(skip).limit(limit).lean(),
    User.countDocuments(filter),
  ]);

  const operatorIds = operators.map((operator) => operator._id);
  const countRows =
    operatorIds.length > 0
      ? await CollectionRequest.aggregate<OperatorRequestCountRow>([
          { $match: { operatorId: { $in: operatorIds } } },
          {
            $group: {
              _id: '$operatorId',
              total: { $sum: 1 },
              active: {
                $sum: {
                  $cond: [
                    { $in: ['$requestStatus', [...ACTIVE_ASSIGNMENT_STATUSES]] },
                    1,
                    0,
                  ],
                },
              },
              completed: {
                $sum: { $cond: [{ $eq: ['$requestStatus', 'COMPLETED'] }, 1, 0] },
              },
            },
          },
        ])
      : [];

  const countsByOperatorId = new Map(
    countRows.map((row) => [row._id.toString(), row] as const),
  );

  const operatorsWithCounts = operators.map((operator) => {
    const counts = countsByOperatorId.get(operator._id.toString());
    return {
      ...operator,
      assignedRequestsCount: counts?.total ?? 0,
      activeRequestsCount: counts?.active ?? 0,
      completedRequestsCount: counts?.completed ?? 0,
    };
  });

  res.status(200).json({
    success: true,
    operators: addIdFields(operatorsWithCounts),
    pagination: buildPaginationMeta(total, page, limit),
  });
});

/**
 * GET /api/admin/operators/:id
 * Returns operator details together with all assigned collection requests.
 */
export const getOperator = asyncHandler(async (req, res) => {
  const { id } = req.params as { id: string };

  const operator = await User.findOne({ _id: id, role: 'OPERATOR' })
    .select(OPERATOR_FIELDS)
    .lean();

  if (!operator) {
    throw new AppError('Operator not found.', 404);
  }

  const assignedRequests = await CollectionRequest.find({ operatorId: operator._id })
    .sort({ createdAt: -1 })
    .populate(REQUEST_LIST_POPULATE)
    .lean();

  const activeStatuses: readonly string[] = ACTIVE_ASSIGNMENT_STATUSES;

  res.status(200).json({
    success: true,
    operator: addIdFields({
      ...operator,
      assignedRequestsCount: assignedRequests.length,
      activeRequestsCount: assignedRequests.filter((request) =>
        activeStatuses.includes(request.requestStatus),
      ).length,
      completedRequestsCount: assignedRequests.filter(
        (request) => request.requestStatus === 'COMPLETED',
      ).length,
    }),
    assignedRequests: addIdFields(assignedRequests),
  });
});

/**
 * PATCH /api/admin/operators/:id
 * Updates name, phone, image, or isActive. Email and role cannot be changed.
 */
export const updateOperator = asyncHandler(async (req, res) => {
  const { id } = req.params as { id: string };
  const body = req.body as UpdateOperatorInput;

  const existing = await User.findOne({ _id: id, role: 'OPERATOR' })
    .select(OPERATOR_FIELDS)
    .lean();

  if (!existing) {
    throw new AppError('Operator not found.', 404);
  }

  const updates: Record<string, unknown> = {};
  if (body.name !== undefined) updates.name = body.name;
  if (body.phone !== undefined) updates.phone = body.phone;
  if (body.image !== undefined) updates.image = body.image;
  if (body.isActive !== undefined) updates.isActive = body.isActive;

  if (!hasDefinedFields(updates) && !req.file) {
    throw new AppError('Provide at least one of name, phone, image, or isActive to update.', 400);
  }

  let uploaded: UploadedImage | undefined;
  if (req.file) {
    uploaded = await uploadToCloudinary(req.file.buffer, { folder: OPERATOR_IMAGE_FOLDER });
    updates.image = uploaded.secureUrl;
  }

  try {
    const updated = await User.findOneAndUpdate(
      { _id: id, role: 'OPERATOR' },
      { $set: updates },
      { returnDocument: 'after', runValidators: true },
    )
      .select(OPERATOR_FIELDS)
      .lean();

    if (!updated) {
      throw new AppError('Operator not found.', 404);
    }

    if (updates.image !== undefined && updates.image !== existing.image) {
      await deleteCloudinaryImage(existing.image);
    }

    res.status(200).json({
      success: true,
      operator: addIdFields(updated),
    });
  } catch (error) {
    if (uploaded) {
      await deleteCloudinaryImage(uploaded.publicId);
    }
    throw error;
  }
});

/**
 * DELETE /api/admin/operators/:id
 * Deactivates an operator who has existing collection requests; otherwise
 * permanently deletes the operator (including Better Auth account/session
 * records).
 */
export const deleteOperator = asyncHandler(async (req, res) => {
  const { id } = req.params as { id: string };

  const operator = await User.findOne({ _id: id, role: 'OPERATOR' }).select('_id').lean();

  if (!operator) {
    throw new AppError('Operator not found.', 404);
  }

  const referenced = await CollectionRequest.exists({ operatorId: operator._id });

  if (referenced) {
    const updated = await User.findOneAndUpdate(
      { _id: id, role: 'OPERATOR' },
      { $set: { isActive: false } },
      { returnDocument: 'after', runValidators: true },
    )
      .select(OPERATOR_FIELDS)
      .lean();

    if (!updated) {
      throw new AppError('Operator not found.', 404);
    }

    res.status(200).json({
      success: true,
      message:
        'Operator has existing collection requests and was deactivated instead of deleted.',
      deactivated: true,
      operator: addIdFields(updated),
    });
    return;
  }

  const objectId = new ObjectId(id);

  await Promise.all([
    User.deleteOne({ _id: objectId, role: 'OPERATOR' }),
    authDb.collection('account').deleteMany({ userId: objectId }),
    authDb.collection('session').deleteMany({ userId: objectId }),
  ]);

  res.status(200).json({
    success: true,
    message: 'Operator deleted successfully.',
    deactivated: false,
  });
});
