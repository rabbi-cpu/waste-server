import { getOperatorAnalytics as getOperatorAnalyticsData } from '../../services/analytics.service.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { getAuthUser } from '../../utils/authUser.js';

/**
 * GET /api/operator/analytics
 * Summary cards and chart datasets scoped strictly to the authenticated
 * operator's assigned requests.
 */
export const getOperatorAnalytics = asyncHandler(async (req, res) => {
  const authUser = getAuthUser(req);
  const analytics = await getOperatorAnalyticsData(authUser.id);

  res.status(200).json({
    success: true,
    summary: analytics.summary,
    charts: analytics.charts,
  });
});
