import { getCustomerAnalytics as getCustomerAnalyticsData } from '../../services/analytics.service.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { getAuthUser } from '../../utils/authUser.js';

/**
 * GET /api/customer/analytics
 * Summary cards, status overview, and recent requests scoped strictly to the
 * authenticated customer.
 */
export const getCustomerAnalytics = asyncHandler(async (req, res) => {
  const authUser = getAuthUser(req);
  const analytics = await getCustomerAnalyticsData(authUser.id);

  res.status(200).json({
    success: true,
    summary: analytics.summary,
    statusOverview: analytics.statusOverview,
    recentRequests: analytics.recentRequests,
  });
});
