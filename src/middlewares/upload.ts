import type { Request } from 'express';
import multer from 'multer';
import { AppError } from '../utils/AppError.js';

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
] as const;

export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB per file
export const MAX_IMAGE_COUNT = 5;

const allowedImageMimeTypes: ReadonlySet<string> = new Set(ALLOWED_IMAGE_MIME_TYPES);

const storage = multer.memoryStorage();

const imageFileFilter = (
  _req: Request,
  file: Express.Multer.File,
  callback: multer.FileFilterCallback,
): void => {
  if (allowedImageMimeTypes.has(file.mimetype)) {
    callback(null, true);
    return;
  }

  callback(
    new AppError(
      `Unsupported file type "${file.mimetype}". Only JPEG, PNG, WebP, and GIF images are allowed.`,
      400,
    ),
  );
};

/**
 * Multer instance configured for in-memory image uploads. Files are held in a
 * buffer so they can be streamed to Cloudinary (see config/cloudinary.ts).
 *
 * Usage: router.post('/', upload.single('image'), controller)
 */
export const upload = multer({
  storage,
  limits: {
    fileSize: MAX_IMAGE_SIZE_BYTES,
    files: MAX_IMAGE_COUNT,
    fields: 20,
  },
  fileFilter: imageFileFilter,
});

export default upload;
