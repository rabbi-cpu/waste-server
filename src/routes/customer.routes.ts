import { Router } from 'express';
import { getCustomerAnalytics } from '../controllers/customer/analytics.controller.js';
import {
  cancelMyRequest,
  createRequest,
  getMyRequest,
  listMyRequests,
} from '../controllers/customer/request.controller.js';
import { requireRole, verifyToken } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { idParamsSchema } from '../validators/common.js';
import {
  createCollectionRequestSchema,
  requestListQuerySchema,
} from '../validators/request.validators.js';

const customerRouter = Router();

customerRouter.use(verifyToken, requireRole('CUSTOMER'));

customerRouter.get('/analytics', getCustomerAnalytics);
customerRouter.post(
  '/requests',
  validate({ body: createCollectionRequestSchema }),
  createRequest,
);
customerRouter.get(
  '/requests',
  validate({ query: requestListQuerySchema }),
  listMyRequests,
);
customerRouter.get('/requests/:id', validate({ params: idParamsSchema }), getMyRequest);
customerRouter.patch(
  '/requests/:id/cancel',
  validate({ params: idParamsSchema }),
  cancelMyRequest,
);

export default customerRouter;
