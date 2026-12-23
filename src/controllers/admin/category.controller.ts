import type { QueryFilter } from 'mongoose';
import { CollectionRequest } from '../../models/CollectionRequest.js';
import { WasteCategory, type IWasteCategory } from '../../models/WasteCategory.js';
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
  CategoryListQuery,
  CreateCategoryInput,
  UpdateCategoryInput,
} from '../../validators/category.validators.js';

const CATEGORY_IMAGE_FOLDER = 'smart-waste/categories';
const CATEGORY_SORT_FIELDS = ['createdAt', 'updatedAt', 'name', 'pricePerKg', 'isActive'] as const;

async function ensureUniqueCategoryName(name: string, excludeId?: string): Promise<void> {
  const filter: QueryFilter<IWasteCategory> = {
    name: { $regex: new RegExp(`^${escapeRegex(name)}$`, 'i') },
  };

  if (excludeId) {
    filter._id = { $ne: excludeId };
  }

  const existing = await WasteCategory.findOne(filter).select('_id').lean();

  if (existing) {
    throw new AppError('A waste category with this name already exists.', 409);
  }
}

/**
 * POST /api/admin/categories
 * Creates a waste category. The image can be sent either as an `image` file in
 * multipart/form-data or as an `image` URL in a JSON body.
 */
export const createCategory = asyncHandler(async (req, res) => {
  const body = req.body as CreateCategoryInput;

  if (!req.file && !body.image) {
    throw new AppError(
      'Category image is required. Upload a file in the "image" field or provide an image URL.',
      400,
      [{ field: 'image', message: 'Category image is required' }],
    );
  }

  await ensureUniqueCategoryName(body.name);

  let uploaded: UploadedImage | undefined;
  if (req.file) {
    uploaded = await uploadToCloudinary(req.file.buffer, { folder: CATEGORY_IMAGE_FOLDER });
  }

  const imageUrl = uploaded?.secureUrl ?? body.image;
  if (!imageUrl) {
    throw new AppError('Category image is required.', 400);
  }

  try {
    const created = await WasteCategory.create({
      name: body.name,
      description: body.description,
      image: imageUrl,
      examples: body.examples ?? [],
      pricePerKg: body.pricePerKg,
      ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
    });

    res.status(201).json({
      success: true,
      category: addIdFields(created.toObject()),
    });
  } catch (error) {
    if (uploaded) {
      await deleteCloudinaryImage(uploaded.publicId);
    }
    throw error;
  }
});

/**
 * GET /api/admin/categories
 * Lists all categories (including inactive) with search, isActive filter,
 * sorting, and pagination.
 */
export const listCategories = asyncHandler(async (req, res) => {
  const query = req.query as unknown as CategoryListQuery;
  const filter: QueryFilter<IWasteCategory> = {};

  if (query.isActive !== undefined) {
    filter.isActive = query.isActive;
  }

  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ name: regex }, { description: regex }, { examples: regex }];
  }

  const sort = parseSort(query.sort, CATEGORY_SORT_FIELDS);
  const { page, limit } = query;
  const skip = (page - 1) * limit;

  const [categories, total] = await Promise.all([
    WasteCategory.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    WasteCategory.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    categories: addIdFields(categories),
    pagination: buildPaginationMeta(total, page, limit),
  });
});

/**
 * PATCH /api/admin/categories/:id
 * Updates a category. Supports a new uploaded `image` file (replacing the old
 * Cloudinary image) or an `image` URL in the body.
 */
export const updateCategory = asyncHandler(async (req, res) => {
  const { id } = req.params as { id: string };
  const body = req.body as UpdateCategoryInput;

  const existing = await WasteCategory.findById(id).lean();

  if (!existing) {
    throw new AppError('Waste category not found.', 404);
  }

  const updates: Record<string, unknown> = {};
  if (body.name !== undefined) updates.name = body.name;
  if (body.description !== undefined) updates.description = body.description;
  if (body.examples !== undefined) updates.examples = body.examples;
  if (body.pricePerKg !== undefined) updates.pricePerKg = body.pricePerKg;
  if (body.isActive !== undefined) updates.isActive = body.isActive;
  if (body.image !== undefined) updates.image = body.image;

  if (body.name !== undefined && body.name !== existing.name) {
    await ensureUniqueCategoryName(body.name, id);
  }

  if (!hasDefinedFields(updates) && !req.file) {
    throw new AppError('Provide at least one field to update.', 400);
  }

  let uploaded: UploadedImage | undefined;
  if (req.file) {
    uploaded = await uploadToCloudinary(req.file.buffer, { folder: CATEGORY_IMAGE_FOLDER });
    updates.image = uploaded.secureUrl;
  }

  const previousImage = existing.image;

  try {
    const updated = await WasteCategory.findByIdAndUpdate(
      id,
      { $set: updates },
      { returnDocument: 'after', runValidators: true },
    ).lean();

    if (!updated) {
      throw new AppError('Waste category not found.', 404);
    }

    if (updates.image !== undefined && updates.image !== previousImage) {
      await deleteCloudinaryImage(previousImage);
    }

    res.status(200).json({
      success: true,
      category: addIdFields(updated),
    });
  } catch (error) {
    if (uploaded) {
      await deleteCloudinaryImage(uploaded.publicId);
    }
    throw error;
  }
});

/**
 * DELETE /api/admin/categories/:id
 * Hard-deletes an unreferenced category. If any CollectionRequest references
 * the category, it is soft-deactivated (`isActive: false`) instead so request
 * history stays intact.
 */
export const deleteCategory = asyncHandler(async (req, res) => {
  const { id } = req.params as { id: string };

  const category = await WasteCategory.findById(id).lean();

  if (!category) {
    throw new AppError('Waste category not found.', 404);
  }

  const referenced = await CollectionRequest.exists({ 'items.categoryId': category._id });

  if (referenced) {
    const updated = await WasteCategory.findByIdAndUpdate(
      id,
      { $set: { isActive: false } },
      { returnDocument: 'after', runValidators: true },
    ).lean();

    if (!updated) {
      throw new AppError('Waste category not found.', 404);
    }

    res.status(200).json({
      success: true,
      message:
        'Waste category is referenced by existing collection requests and was deactivated instead of deleted.',
      deactivated: true,
      category: addIdFields(updated),
    });
    return;
  }

  const deleted = await WasteCategory.findByIdAndDelete(id);

  if (deleted) {
    await deleteCloudinaryImage(category.image);
  }

  res.status(200).json({
    success: true,
    message: 'Waste category deleted successfully.',
    deactivated: false,
  });
});
