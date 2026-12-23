import type { RequestHandler } from 'express';
import mongoose from 'mongoose';
import { getAuth } from '../config/auth.js';
import { User } from '../models/User.js';
import { isUserRole, type AuthenticatedUser, type UserRole } from '../types/auth.js';
// Side-effect type import: ensures the Express Request augmentation is loaded
// even when Vercel compiles files in isolation.
import type {} from '../types/express.js';
import { AppError } from '../utils/AppError.js';

const AUTHENTICATION_REQUIRED_MESSAGE = 'Authentication required. Provide a valid Bearer token.';
const INVALID_TOKEN_MESSAGE = 'Invalid or expired token.';

/**
 * Extracts a token from an `Authorization: Bearer <token>` header.
 * Returns null when the header is missing or malformed.
 */
export function extractBearerToken(header: string | undefined): string | null {
  if (!header) {
    return null;
  }

  const parts = header.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0]?.toLowerCase() !== 'bearer') {
    return null;
  }

  return parts[1] || null;
}

/**
 * Verifies a Better Auth JWT using the JWT plugin's local JWKS verification
 * (`auth.api.verifyJWT`). This validates the signature, expiry, issuer, and
 * audience against the key set managed by Better Auth before returning the
 * token subject (the Better Auth user id).
 */
async function getUserIdFromToken(token: string): Promise<string | null> {
  const { payload } = await getAuth().api.verifyJWT({
    body: { token },
  });

  return payload?.sub ?? null;
}

/**
 * Verifies the Bearer JWT, confirms the user still exists and is active in the
 * database, and attaches `{ id, email, name, role }` to `req.user`.
 *
 * Role and active status are read from the database (not trusted from token
 * claims), so role changes and deactivation take effect immediately.
 */
export const verifyToken: RequestHandler = async (req, _res, next) => {
  try {
    const token = extractBearerToken(req.headers.authorization);

    if (!token) {
      throw new AppError(AUTHENTICATION_REQUIRED_MESSAGE, 401);
    }

    const userId = await getUserIdFromToken(token);

    if (!userId) {
      throw new AppError(INVALID_TOKEN_MESSAGE, 401);
    }

    // `.lean()` bypasses Mongoose defaults, so missing role/isActive fields in
    // the database are never silently treated as active or privileged.
    const user = await User.findById(userId).select('email name role isActive').lean();

    if (!user) {
      throw new AppError(INVALID_TOKEN_MESSAGE, 401);
    }

    if (user.isActive !== true) {
      throw new AppError('Your account is inactive. Please contact an administrator.', 401);
    }

    const authenticatedUser: AuthenticatedUser = {
      id: user._id.toString(),
      email: user.email,
      name: user.name,
      // Fail safe to the least-privileged role if the stored value is invalid.
      role: isUserRole(user.role) ? user.role : 'CUSTOMER',
    };

    req.user = authenticatedUser;
    next();
  } catch (error) {
    if (error instanceof AppError) {
      next(error);
      return;
    }

    // Malformed/non-ObjectId `sub` claims are treated as invalid tokens.
    if (error instanceof mongoose.Error.CastError) {
      next(new AppError(INVALID_TOKEN_MESSAGE, 401));
      return;
    }

    next(error);
  }
};

/**
 * Guards a route by role. Must be used after `verifyToken`.
 *
 * Usage: router.get('/admin', verifyToken, requireRole('ADMIN'), controller)
 */
export const requireRole = (...roles: UserRole[]): RequestHandler => {
  if (roles.length === 0) {
    throw new Error('requireRole() must be called with at least one role');
  }

  return (req, _res, next) => {
    if (!req.user) {
      next(new AppError(AUTHENTICATION_REQUIRED_MESSAGE, 401));
      return;
    }

    if (!roles.includes(req.user.role)) {
      next(new AppError('Forbidden: you do not have permission to access this resource.', 403));
      return;
    }

    next();
  };
};
