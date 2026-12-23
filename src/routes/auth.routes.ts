import { Router } from 'express';
import { getCurrentUser } from '../controllers/auth.controller.js';
import { verifyToken } from '../middlewares/auth.js';

/**
 * Express-owned auth routes. Mounted at `/api/auth` BEFORE Better Auth's
 * catch-all handler so `/api/auth/me` is not swallowed by Better Auth.
 */
export const authTestRouter = Router();

authTestRouter.get('/me', verifyToken, getCurrentUser);

export default authTestRouter;
