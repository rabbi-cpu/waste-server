import { Router } from 'express';
import {
  createArea,
  deleteArea,
  listAreas,
  updateArea,
} from '../controllers/admin/area.controller.js';
import { getAdminAnalytics } from '../controllers/admin/analytics.controller.js';
import {
  createCategory,
  deleteCategory,
  listCategories,
  updateCategory,
} from '../controllers/admin/category.controller.js';
import {
  createOperator,
  deleteOperator,
  getOperator,
  listOperators,
  updateOperator,
} from '../controllers/admin/operator.controller.js';
import {
  approveRequest,
  getRequest,
  listRequests,
  reassignRequest,
  rejectRequest,
} from '../controllers/admin/request.controller.js';
import { requireRole, verifyToken } from '../middlewares/auth.js';
import { upload } from '../middlewares/upload.js';
import { validate } from '../middlewares/validate.js';
import { idParamsSchema } from '../validators/common.js';
import {
  areaListQuerySchema,
  createAreaSchema,
  updateAreaSchema,
} from '../validators/area.validators.js';
import {
  categoryListQuerySchema,
  createCategorySchema,
  updateCategorySchema,
} from '../validators/category.validators.js';
import {
  createOperatorSchema,
  operatorListQuerySchema,
  updateOperatorSchema,
} from '../validators/operator.validators.js';
import {
  adminRequestListQuerySchema,
  assignOperatorSchema,
  rejectRequestSchema,
} from '../validators/request.validators.js';

const adminRouter = Router();

// Every admin route requires a valid JWT and the ADMIN role.
adminRouter.use(verifyToken, requireRole('ADMIN'));

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------
adminRouter.get('/analytics', getAdminAnalytics);

// ---------------------------------------------------------------------------
// Waste categories
// ---------------------------------------------------------------------------
adminRouter
  .route('/categories')
  .post(
    upload.single('image'),
    validate({ body: createCategorySchema }),
    createCategory,
  )
  .get(validate({ query: categoryListQuerySchema }), listCategories);

adminRouter
  .route('/categories/:id')
  .patch(
    upload.single('image'),
    validate({ params: idParamsSchema, body: updateCategorySchema }),
    updateCategory,
  )
  .delete(validate({ params: idParamsSchema }), deleteCategory);

// ---------------------------------------------------------------------------
// Service areas
// ---------------------------------------------------------------------------
adminRouter
  .route('/areas')
  .post(validate({ body: createAreaSchema }), createArea)
  .get(validate({ query: areaListQuerySchema }), listAreas);

adminRouter
  .route('/areas/:id')
  .patch(validate({ params: idParamsSchema, body: updateAreaSchema }), updateArea)
  .delete(validate({ params: idParamsSchema }), deleteArea);

// ---------------------------------------------------------------------------
// Operators
// ---------------------------------------------------------------------------
adminRouter
  .route('/operators')
  .post(
    upload.single('image'),
    validate({ body: createOperatorSchema }),
    createOperator,
  )
  .get(validate({ query: operatorListQuerySchema }), listOperators);

adminRouter
  .route('/operators/:id')
  .get(validate({ params: idParamsSchema }), getOperator)
  .patch(
    upload.single('image'),
    validate({ params: idParamsSchema, body: updateOperatorSchema }),
    updateOperator,
  )
  .delete(validate({ params: idParamsSchema }), deleteOperator);

// ---------------------------------------------------------------------------
// Collection requests
// ---------------------------------------------------------------------------
adminRouter.get(
  '/requests',
  validate({ query: adminRequestListQuerySchema }),
  listRequests,
);
adminRouter.get('/requests/:id', validate({ params: idParamsSchema }), getRequest);
adminRouter.patch(
  '/requests/:id/approve',
  validate({ params: idParamsSchema, body: assignOperatorSchema }),
  approveRequest,
);
adminRouter.patch(
  '/requests/:id/reassign',
  validate({ params: idParamsSchema, body: assignOperatorSchema }),
  reassignRequest,
);
adminRouter.patch(
  '/requests/:id/reject',
  validate({ params: idParamsSchema, body: rejectRequestSchema }),
  rejectRequest,
);

export default adminRouter;
