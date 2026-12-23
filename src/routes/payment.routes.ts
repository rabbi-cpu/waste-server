import { Router } from 'express';
import {
  createCheckoutSessionHandler,
  getMyPayment,
  listMyPayments,
  verifyCheckoutSession,
} from '../controllers/payment.controller.js';
import { requireRole, verifyToken } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { idParamsSchema } from '../validators/common.js';
import {
  createCheckoutSessionSchema,
  paymentListQuerySchema,
  verifyCheckoutSessionSchema,
} from '../validators/payment.validators.js';

/**
 * Customer payment routes mounted at `/api/payments`.
 *
 * Note: `POST /api/payments/webhook` is registered directly in `src/app.ts`
 * before `express.json()` so Stripe signature verification receives the raw
 * request body.
 */
const paymentRouter = Router();

paymentRouter.use(verifyToken, requireRole('CUSTOMER'));

paymentRouter.post(
  '/create-checkout-session',
  validate({ body: createCheckoutSessionSchema }),
  createCheckoutSessionHandler,
);
paymentRouter.post(
  '/verify-session',
  validate({ body: verifyCheckoutSessionSchema }),
  verifyCheckoutSession,
);
paymentRouter.get('/my', validate({ query: paymentListQuerySchema }), listMyPayments);
paymentRouter.get('/:id', validate({ params: idParamsSchema }), getMyPayment);

export default paymentRouter;
