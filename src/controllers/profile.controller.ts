import { User } from '../models/User.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { getAuthUser } from '../utils/authUser.js';
import { addIdFields, hasDefinedFields } from '../utils/serialize.js';
import type { UpdateProfileInput } from '../validators/profile.validators.js';

const PROFILE_FIELDS =
  'name email emailVerified image phone role isActive createdAt updatedAt';

/**
 * GET /api/profile
 * Returns the authenticated user's full profile.
 */
export const getProfile = asyncHandler(async (req, res) => {
  const authUser = getAuthUser(req);

  const user = await User.findById(authUser.id).select(PROFILE_FIELDS).lean();

  if (!user) {
    throw new AppError('User not found.', 404);
  }

  res.status(200).json({
    success: true,
    user: addIdFields(user),
  });
});

/**
 * PATCH /api/profile
 * Updates only name, phone, and image. email, role, and isActive are stripped
 * by the Zod schema and can never be modified here.
 */
export const updateProfile = asyncHandler(async (req, res) => {
  const authUser = getAuthUser(req);
  const body = req.body as UpdateProfileInput;

  const updates: Record<string, unknown> = {};
  if (body.name !== undefined) updates.name = body.name;
  if (body.phone !== undefined) updates.phone = body.phone;
  if (body.image !== undefined) updates.image = body.image;

  if (!hasDefinedFields(updates)) {
    throw new AppError('Provide at least one of name, phone, or image to update.', 400);
  }

  const user = await User.findByIdAndUpdate(
    authUser.id,
    { $set: updates },
    { returnDocument: 'after', runValidators: true },
  )
    .select(PROFILE_FIELDS)
    .lean();

  if (!user) {
    throw new AppError('User not found.', 404);
  }

  res.status(200).json({
    success: true,
    user: addIdFields(user),
  });
});
