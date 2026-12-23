import { v2 as cloudinary } from 'cloudinary';
import { AppError } from '../utils/AppError.js';
import { env } from './env.js';

let configured = false;

/** Whether all required Cloudinary credentials are configured. */
export function isCloudinaryConfigured(): boolean {
  return Boolean(
    env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET,
  );
}

/**
 * Lazily configures the Cloudinary SDK so the server can boot (and every other
 * route can work) even when image-hosting credentials are not set. Throws a
 * clean 503 AppError when uploads are requested without configuration.
 */
export function ensureCloudinaryConfigured(): void {
  if (!isCloudinaryConfigured()) {
    throw new AppError(
      'Image uploads are not configured on this server. Please try again later.',
      503,
    );
  }

  if (!configured) {
    cloudinary.config({
      cloud_name: env.CLOUDINARY_CLOUD_NAME,
      api_key: env.CLOUDINARY_API_KEY,
      api_secret: env.CLOUDINARY_API_SECRET,
      secure: true,
    });
    configured = true;
  }
}

export { cloudinary };
export default cloudinary;
