import type { RequestHandler } from 'express';

/**
 * GET /api/auth/me
 * Returns the authenticated user's profile and role. Protected by `verifyToken`,
 * which populates `req.user`.
 */
export const getCurrentUser: RequestHandler = (req, res) => {
  if (!req.user) {
    res.status(401).json({
      success: false,
      message: 'Authentication required. Provide a valid Bearer token.',
    });
    return;
  }

  res.status(200).json({
    success: true,
    user: req.user,
  });
};
