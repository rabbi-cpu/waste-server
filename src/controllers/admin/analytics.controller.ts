import { getAdminAnalytics as getAdminAnalyticsData } from '../../services/analytics.service.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

/**
 * GET /api/admin/analytics
 * Platform-wide summary metrics and chart datasets computed with MongoDB
 * aggregation pipelines.
 */
export const getAdminAnalytics = asyncHandler(async (_req, res) => {
  const analytics = await getAdminAnalyticsData();

  res.status(200).json({
    success: true,
    summary: analytics.summary,
    charts: analytics.charts,
  });
});
