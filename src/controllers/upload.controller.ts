import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { getAuthUser } from '../utils/authUser.js';
import { uploadToCloudinary } from '../utils/cloudinaryUpload.js';

/**
 * POST /api/uploads/image
 * Accepts a multipart/form-data upload in the `image` field, uploads the buffer
 * to Cloudinary, and returns the secure URL and public id.
 */
export const uploadImage = asyncHandler(async (req, res) => {
  getAuthUser(req);

  if (!req.file) {
    throw new AppError('Image file is required in the "image" form field.', 400, [
      { field: 'image', message: 'Image file is required' },
    ]);
  }

  const uploaded = await uploadToCloudinary(req.file.buffer, {
    folder: 'smart-waste/uploads',
  });

  res.status(200).json({
    success: true,
    url: uploaded.secureUrl,
    publicId: uploaded.publicId,
    width: uploaded.width,
    height: uploaded.height,
    format: uploaded.format,
    bytes: uploaded.bytes,
  });
});
