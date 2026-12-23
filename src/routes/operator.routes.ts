import { Router } from 'express';
import { getOperatorAnalytics } from '../controllers/operator/analytics.controller.js';
import {
  collectRequest,
  completeRequest,
  getAssignedRequest,
  listAssignedRequests,
  processRecycling,
  scheduleRequest,
} from '../controllers/operator/request.controller.js';
import { requireRole, verifyToken } from '../middlewares/auth.js';
import { upload } from '../middlewares/upload.js';
import { validate } from '../middlewares/validate.js';
import { idParamsSchema } from '../validators/common.js';
import {
  collectRequestSchema,
  recyclingRequestSchema,
  requestListQuerySchema,
  scheduleRequestSchema,
} from '../validators/request.validators.js';

const operatorRouter = Router();

operatorRouter.use(verifyToken, requireRole('OPERATOR'));

operatorRouter.get('/analytics', getOperatorAnalytics);
operatorRouter.get(
  '/requests',
  validate({ query: requestListQuerySchema }),
  listAssignedRequests,
);
operatorRouter.get('/requests/:id', validate({ params: idParamsSchema }), getAssignedRequest);
operatorRouter.patch(
  '/requests/:id/schedule',
  validate({ params: idParamsSchema, body: scheduleRequestSchema }),
  scheduleRequest,
);
operatorRouter.patch(
  '/requests/:id/collect',
  upload.single('collectionProofImage'),
  validate({ params: idParamsSchema, body: collectRequestSchema }),
  collectRequest,
);
operatorRouter.patch(
  '/requests/:id/recycling',
  validate({ params: idParamsSchema, body: recyclingRequestSchema }),
  processRecycling,
);
operatorRouter.patch(
  '/requests/:id/complete',
  validate({ params: idParamsSchema }),
  completeRequest,
);

export default operatorRouter;
