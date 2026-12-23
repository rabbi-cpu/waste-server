import type { Request } from 'express';
import type { AuthenticatedUser } from '../types/auth.js';
import { AppError } from './AppError.js';

const AUTHENTICATION_REQUIRED_MESSAGE = 'Authentication required. Provide a valid Bearer token.';

/**
 * Returns the authenticated user attached by `verifyToken`, throwing a 401 if
 * the route was somehow reached without authentication.
 */
export function getAuthUser(req: Request): AuthenticatedUser {
  if (!req.user) {
    throw new AppError(AUTHENTICATION_REQUIRED_MESSAGE, 401);
  }

  return req.user;
}
