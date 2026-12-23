import { ServiceArea } from '../models/ServiceArea.js';
import { WasteCategory } from '../models/WasteCategory.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { addIdFields } from '../utils/serialize.js';

/**
 * GET /api/public/categories
 * Returns only active waste categories.
 */
export const listPublicCategories = asyncHandler(async (_req, res) => {
  const categories = await WasteCategory.find({ isActive: true }).sort({ name: 1 }).lean();

  res.status(200).json({
    success: true,
    categories: addIdFields(categories),
  });
});

/**
 * GET /api/public/categories/:id
 * Returns a single active waste category. Inactive categories are hidden.
 */
export const getPublicCategory = asyncHandler(async (req, res) => {
  const { id } = req.params as { id: string };

  const category = await WasteCategory.findOne({ _id: id, isActive: true }).lean();

  if (!category) {
    throw new AppError('Waste category not found.', 404);
  }

  res.status(200).json({
    success: true,
    category: addIdFields(category),
  });
});

/**
 * GET /api/public/areas
 * Returns only active service areas.
 */
export const listPublicAreas = asyncHandler(async (_req, res) => {
  const areas = await ServiceArea.find({ isActive: true }).sort({ city: 1, name: 1 }).lean();

  res.status(200).json({
    success: true,
    areas: addIdFields(areas),
  });
});
