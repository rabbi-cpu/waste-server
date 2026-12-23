import { fromNodeHeaders } from 'better-auth/node';
import type { Request, RequestHandler } from 'express';
import mongoose from 'mongoose';
import { ObjectId } from 'mongodb';
import { authDb, getAuth } from '../config/auth.js';
import { User } from '../models/User.js';
import { isUserRole, type AuthenticatedUser, type UserRole } from '../types/auth.js';
// Side-effect type import: ensures the Express Request augmentation is loaded
// even when Vercel compiles files in isolation.
import type {} from '../types/express.js';
import { AppError } from '../utils/AppError.js';

const AUTHENTICATION_REQUIRED_MESSAGE = 'Authentication required. Provide a valid Bearer token.';
const INVALID_TOKEN_MESSAGE = 'Invalid or expired token.';
const USER_SELECT = 'email name role isActive';

interface AuthIdentity {
  userId: string;
  email?: string;
  name?: string;
  image?: string | null;
  role?: unknown;
  phone?: unknown;
  isActive?: unknown;
  emailVerified?: boolean;
}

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

function defaultRole(value: unknown): UserRole {
  return isUserRole(value) ? value : 'CUSTOMER';
}

function stringField(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === 'string' && value.trim() ? value : undefined;
}

/**
 * Verifies a Better Auth JWT using the JWT plugin's local JWKS verification
 * (`auth.api.verifyJWT`). This validates the signature, expiry, issuer, and
 * audience against the key set managed by Better Auth before returning the
 * token subject (the Better Auth user id) and any profile claims.
 */
async function getIdentityFromBearerToken(req: Request): Promise<AuthIdentity | null> {
  const token = extractBearerToken(req.headers.authorization);

  if (!token) {
    return null;
  }

  const { payload } = await getAuth().api.verifyJWT({
    body: { token },
  });

  if (!payload?.sub) {
    return null;
  }

  const claims = payload as unknown as Record<string, unknown>;

  return {
    userId: String(payload.sub),
    email: stringField(claims, 'email'),
    name: stringField(claims, 'name'),
    image: stringField(claims, 'image') ?? null,
    role: claims.role,
    phone: claims.phone,
    isActive: claims.isActive,
    emailVerified: typeof claims.emailVerified === 'boolean' ? claims.emailVerified : undefined,
  };
}

/**
 * Resolves the Better Auth session from the incoming request headers/cookies
 * (including cross-domain cookies forwarded by Vercel).
 */
async function getIdentityFromSession(req: Request): Promise<AuthIdentity | null> {
  try {
    const session = await getAuth().api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!session?.user?.id) {
      return null;
    }

    const user = session.user as unknown as Record<string, unknown>;

    return {
      userId: String(session.user.id),
      email: stringField(user, 'email'),
      name: stringField(user, 'name'),
      image: stringField(user, 'image') ?? null,
      role: user.role,
      phone: user.phone,
      isActive: user.isActive,
      emailVerified: typeof user.emailVerified === 'boolean' ? user.emailVerified : undefined,
    };
  } catch (error) {
    console.warn(
      '[auth] Failed to resolve Better Auth session from request headers:',
      error instanceof Error ? error.message : error,
    );
    return null;
  }
}

/**
 * Loads the Mongoose user for an authenticated Better Auth identity, creating
 * or syncing the record when a newly registered/OAuth user is missing required
 * application fields (`role`, `isActive`).
 */
async function resolveAuthenticatedUser(identity: AuthIdentity): Promise<AuthenticatedUser> {
  let user = await User.findById(identity.userId).select(USER_SELECT).lean();

  if (!user) {
    let email = identity.email?.trim().toLowerCase() ?? '';
    let name = identity.name?.trim() ?? '';
    let image = identity.image ?? undefined;
    let phone = typeof identity.phone === 'string' ? identity.phone.trim() : '';

    // Fallback to Better Auth's stored user document when the JWT/session
    // payload did not include all profile fields.
    if ((!email || !name) && ObjectId.isValid(identity.userId)) {
      try {
        const authUser = await authDb
          .collection('user')
          .findOne({ _id: new ObjectId(identity.userId) });

        if (authUser) {
          if (!email && typeof authUser.email === 'string') {
            email = authUser.email.trim().toLowerCase();
          }
          if (!name && typeof authUser.name === 'string') {
            name = authUser.name.trim();
          }
          if (!image && typeof authUser.image === 'string') {
            image = authUser.image;
          }
          if (!phone && typeof authUser.phone === 'string') {
            phone = authUser.phone.trim();
          }
        }
      } catch (error) {
        console.warn(
          '[auth] Failed to load Better Auth user document for syncing:',
          error instanceof Error ? error.message : error,
        );
      }
    }

    if (!email) {
      throw new AppError(INVALID_TOKEN_MESSAGE, 401);
    }

    if (!name) {
      name = email.split('@')[0] || 'User';
    }

    user = await User.findOneAndUpdate(
      { _id: identity.userId },
      {
        $setOnInsert: {
          name,
          email,
          emailVerified: identity.emailVerified ?? false,
          ...(image ? { image } : {}),
          role: defaultRole(identity.role),
          ...(phone ? { phone } : {}),
          isActive: typeof identity.isActive === 'boolean' ? identity.isActive : true,
        },
      },
      {
        upsert: true,
        returnDocument: 'after',
        runValidators: true,
        setDefaultsOnInsert: true,
      },
    )
      .select(USER_SELECT)
      .lean();

    if (!user) {
      throw new AppError(INVALID_TOKEN_MESSAGE, 401);
    }
  }

  // Heal records created before the application fields existed (or by an older
  // Better Auth schema) so role/isActive are always defined.
  const updates: Record<string, unknown> = {};
  if (!isUserRole(user.role)) {
    updates.role = defaultRole(identity.role);
  }
  if (typeof user.isActive !== 'boolean') {
    updates.isActive = typeof identity.isActive === 'boolean' ? identity.isActive : true;
  }

  if (Object.keys(updates).length > 0) {
    const synced = await User.findByIdAndUpdate(
      identity.userId,
      { $set: updates },
      { returnDocument: 'after', runValidators: true },
    )
      .select(USER_SELECT)
      .lean();

    if (synced) {
      user = synced;
    }
  }

  if (user.isActive !== true) {
    throw new AppError('Your account is inactive. Please contact an administrator.', 401);
  }

  return {
    id: user._id.toString(),
    email: user.email,
    name: user.name,
    // Fail safe to the least-privileged role if the stored value is invalid.
    role: isUserRole(user.role) ? user.role : 'CUSTOMER',
  };
}

/**
 * Authenticates a request using either a Better Auth JWT Bearer token or the
 * Better Auth session cookie (resolved via `fromNodeHeaders`), then attaches
 * `{ id, email, name, role }` to `req.user`.
 *
 * Role and active status are read from the database (not trusted from token
 * claims), so role changes and deactivation take effect immediately.
 */
export const verifyToken: RequestHandler = async (req, _res, next) => {
  try {
    const hasBearerToken = Boolean(extractBearerToken(req.headers.authorization));
    let identity: AuthIdentity | null = null;

    if (hasBearerToken) {
      try {
        identity = await getIdentityFromBearerToken(req);
      } catch (error) {
        console.warn(
          '[auth] Bearer token verification failed:',
          error instanceof Error ? error.message : error,
        );
      }
    }

    // Fall back to the Better Auth session cookie (e.g. cross-domain deployments
    // where the browser sends cookies but the JWT endpoint was not called).
    if (!identity) {
      identity = await getIdentityFromSession(req);
    }

    if (!identity) {
      throw new AppError(
        hasBearerToken ? INVALID_TOKEN_MESSAGE : AUTHENTICATION_REQUIRED_MESSAGE,
        401,
      );
    }

    req.user = await resolveAuthenticatedUser(identity);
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
