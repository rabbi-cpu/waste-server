import type { QueryFilter } from 'mongoose';
import { CollectionRequest } from '../../models/CollectionRequest.js';
import { ServiceArea, type IServiceArea } from '../../models/ServiceArea.js';
import { AppError } from '../../utils/AppError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { buildPaginationMeta, escapeRegex, parseSort } from '../../utils/query.js';
import { addIdFields, hasDefinedFields } from '../../utils/serialize.js';
import type {
  AreaListQuery,
  CreateAreaInput,
  UpdateAreaInput,
} from '../../validators/area.validators.js';

const AREA_SORT_FIELDS = ['createdAt', 'updatedAt', 'name', 'city', 'isActive'] as const;

/**
 * POST /api/admin/areas
 */
export const createArea = asyncHandler(async (req, res) => {
  const body = req.body as CreateAreaInput;

  const created = await ServiceArea.create({
    name: body.name,
    city: body.city,
    description: body.description,
    ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
  });

  res.status(201).json({
    success: true,
    area: addIdFields(created.toObject()),
  });
});

/**
 * GET /api/admin/areas
 * Lists all service areas (including inactive) with search, isActive filter,
 * sorting, and pagination.
 */
export const listAreas = asyncHandler(async (req, res) => {
  const query = req.query as unknown as AreaListQuery;
  const filter: QueryFilter<IServiceArea> = {};

  if (query.isActive !== undefined) {
    filter.isActive = query.isActive;
  }

  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ name: regex }, { city: regex }, { description: regex }];
  }

  const sort = parseSort(query.sort, AREA_SORT_FIELDS);
  const { page, limit } = query;
  const skip = (page - 1) * limit;

  const [areas, total] = await Promise.all([
    ServiceArea.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    ServiceArea.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    areas: addIdFields(areas),
    pagination: buildPaginationMeta(total, page, limit),
  });
});

/**
 * PATCH /api/admin/areas/:id
 */
export const updateArea = asyncHandler(async (req, res) => {
  const { id } = req.params as { id: string };
  const body = req.body as UpdateAreaInput;

  const updates: Record<string, unknown> = {};
  if (body.name !== undefined) updates.name = body.name;
  if (body.city !== undefined) updates.city = body.city;
  if (body.description !== undefined) updates.description = body.description;
  if (body.isActive !== undefined) updates.isActive = body.isActive;

  if (!hasDefinedFields(updates)) {
    throw new AppError('Provide at least one field to update.', 400);
  }

  const updated = await ServiceArea.findByIdAndUpdate(
    id,
    { $set: updates },
    { returnDocument: 'after', runValidators: true },
  ).lean();

  if (!updated) {
    throw new AppError('Service area not found.', 404);
  }

  res.status(200).json({
    success: true,
    area: addIdFields(updated),
  });
});

/**
 * DELETE /api/admin/areas/:id
 * Hard-deletes an area that has never been used in a request. If a
 * CollectionRequest references the area, it is deactivated instead.
 */
export const deleteArea = asyncHandler(async (req, res) => {
  const { id } = req.params as { id: string };

  const area = await ServiceArea.findById(id).lean();

  if (!area) {
    throw new AppError('Service area not found.', 404);
  }

  const referenced = await CollectionRequest.exists({ areaId: area._id });

  if (referenced) {
    const updated = await ServiceArea.findByIdAndUpdate(
      id,
      { $set: { isActive: false } },
      { returnDocument: 'after', runValidators: true },
    ).lean();

    if (!updated) {
      throw new AppError('Service area not found.', 404);
    }

    res.status(200).json({
      success: true,
      message:
        'Service area is used by existing collection requests and was deactivated instead of deleted.',
      deactivated: true,
      area: addIdFields(updated),
    });
    return;
  }

  await ServiceArea.findByIdAndDelete(id);

  res.status(200).json({
    success: true,
    message: 'Service area deleted successfully.',
    deactivated: false,
  });
});
