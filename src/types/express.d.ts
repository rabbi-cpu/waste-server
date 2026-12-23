import type { AuthenticatedUser } from './auth.js';

declare global {
  namespace Express {
    interface Request {
      /**
       * Authenticated user attached by the `verifyToken` middleware.
       * Populated from the verified JWT subject and the current database record.
       */
      user?: AuthenticatedUser;
    }
  }
}

export {};
