import {
  cloudinary,
  ensureCloudinaryConfigured,
  isCloudinaryConfigured,
} from '../config/cloudinary.js';
import { AppError } from './AppError.js';

export interface UploadImageOptions {
  /** Cloudinary folder, e.g. `smart-waste/categories`. Defaults to `smart-waste`. */
  folder?: string;
  /** Optional explicit public id (without folder/extension). */
  publicId?: string;
}

export interface UploadedImage {
  secureUrl: string;
  publicId: string;
  width?: number;
  height?: number;
  format?: string;
  bytes?: number;
}

/**
 * Uploads an in-memory Multer buffer to Cloudinary and resolves with the
 * resulting `secure_url` and `public_id`.
 */
export function uploadToCloudinary(
  buffer: Buffer,
  options: UploadImageOptions = {},
): Promise<UploadedImage> {
  if (!buffer || buffer.length === 0) {
    return Promise.reject(new AppError('Cannot upload an empty image file.', 400));
  }

  ensureCloudinaryConfigured();

  return new Promise<UploadedImage>((resolve, reject) => {
    const uploadOptions: Record<string, unknown> = {
      resource_type: 'image',
      folder: options.folder ?? 'smart-waste',
    };
    if (options.publicId) {
      uploadOptions.public_id = options.publicId;
    }

    const stream = cloudinary.uploader.upload_stream(uploadOptions, (error, result) => {
      if (error || !result) {
        console.error('[cloudinary] Image upload failed:', error?.message ?? error);
        reject(new AppError('Failed to upload image to Cloudinary. Please try again.', 502));
        return;
      }

      resolve({
        secureUrl: result.secure_url,
        publicId: result.public_id,
        width: result.width,
        height: result.height,
        format: result.format,
        bytes: result.bytes,
      });
    });

    stream.on('error', (error: Error) => {
      console.error('[cloudinary] Upload stream error:', error.message);
      reject(new AppError('Failed to upload image to Cloudinary. Please try again.', 502));
    });

    stream.end(buffer);
  });
}

/**
 * Extracts a Cloudinary `public_id` from a delivered `secure_url`, or returns
 * the value unchanged when it is already a public id. Returns null for
 * non-Cloudinary URLs (which must never be deleted from our account).
 */
export function extractCloudinaryPublicId(imageUrlOrPublicId: string): string | null {
  const value = imageUrlOrPublicId.trim();
  if (!value) {
    return null;
  }

  if (!/^https?:\/\//i.test(value)) {
    return value.replace(/^\/+/, '');
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }

  if (url.hostname !== 'res.cloudinary.com') {
    return null;
  }

  const segments = url.pathname.split('/').filter(Boolean);
  // Expected shape: /<cloud_name>/<image|video|raw>/upload/[transforms/][v<version>/]<public_id>.<ext>
  if (segments.length < 4 || segments[2] !== 'upload') {
    return null;
  }

  let rest = segments.slice(3);
  const versionIndex = rest.findIndex((segment) => /^v\d+$/.test(segment));
  if (versionIndex !== -1) {
    rest = rest.slice(versionIndex + 1);
  }

  if (rest.length === 0) {
    return null;
  }

  const joined = rest.join('/');
  // Cloudinary image public ids do not include the delivery extension.
  return joined.replace(/\.[^./]+$/, '');
}

/**
 * Best-effort deletion of a previously uploaded Cloudinary image. Accepts
 * either a Cloudinary URL or a public id; external URLs are ignored. Failures
 * are logged and never thrown so they cannot break the primary request.
 */
export async function deleteCloudinaryImage(
  imageUrlOrPublicId: string | null | undefined,
): Promise<void> {
  if (!imageUrlOrPublicId) {
    return;
  }

  const publicId = extractCloudinaryPublicId(imageUrlOrPublicId);
  if (!publicId || !isCloudinaryConfigured()) {
    return;
  }

  try {
    ensureCloudinaryConfigured();
    const result = await cloudinary.uploader.destroy(publicId, {
      resource_type: 'image',
      invalidate: true,
    });

    if (result.result !== 'ok' && result.result !== 'not found') {
      console.warn(`[cloudinary] Unexpected delete result for "${publicId}":`, result.result);
    }
  } catch (error) {
    console.warn(
      `[cloudinary] Failed to delete image "${publicId}":`,
      error instanceof Error ? error.message : error,
    );
  }
}
