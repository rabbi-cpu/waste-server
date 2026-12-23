import type { RequestHandler } from 'express';
import { ObjectId } from 'mongodb';
import type Stripe from 'stripe';
import { env } from '../config/env.js';
import { getStripe } from '../config/stripe.js';
import { Payment } from '../models/Payment.js';
import {
  createCheckoutSession,
  handleStripeWebhookEvent,
  markPaymentPaid,
  normalizeStripeError,
  PAYMENT_POPULATE,
  serializeLeanPayment,
  serializePayment,
} from '../services/payment.service.js';
import { serializeRequestWithDetails } from '../services/request.service.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { getAuthUser } from '../utils/authUser.js';
import { buildPaginationMeta } from '../utils/query.js';
import type {
  CreateCheckoutSessionInput,
  PaymentListQuery,
  VerifyCheckoutSessionInput,
} from '../validators/payment.validators.js';

/**
 * POST /api/payments/create-checkout-session
 * Creates a Stripe Checkout Session for an AWAITING_PAYMENT request owned by
 * the authenticated customer and stores a PENDING Payment record.
 */
export const createCheckoutSessionHandler = asyncHandler(async (req, res) => {
  const authUser = getAuthUser(req);
  const { requestId } = req.body as CreateCheckoutSessionInput;

  const { sessionId, url } = await createCheckoutSession(authUser, requestId);

  res.status(200).json({
    success: true,
    message: 'Checkout session created successfully.',
    sessionId,
    url,
  });
});

/**
 * POST /api/payments/webhook
 * Verifies the Stripe signature against the raw request body and processes
 * checkout/payment events. Mounted before `express.json()` in `app.ts`.
 */
export const handleStripeWebhook: RequestHandler = async (req, res, next) => {
  try {
    const signatureHeader = req.headers['stripe-signature'];

    if (!signatureHeader || typeof signatureHeader !== 'string') {
      throw new AppError('Missing Stripe signature header.', 400);
    }

    const rawBody: unknown = req.body;

    if (!Buffer.isBuffer(rawBody)) {
      throw new AppError('Invalid webhook payload: expected a raw JSON body.', 400);
    }

    let event: Stripe.Event;

    const webhookSecret = env.STRIPE_WEBHOOK_SECRET;

    if (!webhookSecret) {
      throw new AppError('Stripe webhooks are not configured on this server.', 503);
    }

    try {
      event = getStripe().webhooks.constructEvent(rawBody, signatureHeader, webhookSecret);
    } catch (error) {
      console.warn(
        '[stripe] Webhook signature verification failed:',
        error instanceof Error ? error.message : error,
      );
      throw new AppError('Invalid Stripe webhook signature.', 400);
    }

    const result = await handleStripeWebhookEvent(event);

    res.status(200).json({
      success: true,
      received: true,
      eventId: event.id,
      type: event.type,
      handled: result.handled,
      ...(result.action ? { action: result.action } : {}),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/payments/verify-session
 * Verifies a checkout session directly with Stripe (never trusting the
 * frontend) and idempotently marks the payment and request PAID.
 */
export const verifyCheckoutSession = asyncHandler(async (req, res) => {
  const authUser = getAuthUser(req);
  const { sessionId } = req.body as VerifyCheckoutSessionInput;

  let session: Stripe.Checkout.Session;

  try {
    session = await getStripe().checkout.sessions.retrieve(sessionId);
  } catch (error) {
    throw normalizeStripeError(
      error,
      'Unable to verify the checkout session with Stripe. Please try again.',
    );
  }

  const payment = await Payment.findOne({ transactionId: sessionId });

  if (!payment) {
    throw new AppError('Payment record not found for this checkout session.', 404);
  }

  if (payment.customerId.toString() !== authUser.id) {
    throw new AppError('You do not have permission to verify this payment.', 403);
  }

  if (session.metadata?.customerId !== authUser.id) {
    throw new AppError('This checkout session does not belong to you.', 403);
  }

  if (session.metadata?.requestId && payment.requestId.toString() !== session.metadata.requestId) {
    throw new AppError('Checkout session metadata does not match the payment record.', 400);
  }

  if (session.payment_status !== 'paid') {
    throw new AppError(
      'Payment has not been completed yet. Please finish checkout before verifying.',
      400,
    );
  }

  const result = await markPaymentPaid({
    sessionId,
    requestId: session.metadata?.requestId,
    customerId: authUser.id,
    gatewayResponse: {
      source: 'verify-session',
      verifiedAt: new Date().toISOString(),
      sessionId: session.id,
      paymentStatus: session.payment_status,
      paymentIntent:
        typeof session.payment_intent === 'string'
          ? session.payment_intent
          : (session.payment_intent?.id ?? null),
      amountTotal: session.amount_total,
      currency: session.currency,
    },
  });

  const [serializedPayment, serializedRequest] = await Promise.all([
    serializePayment(result.payment),
    serializeRequestWithDetails(result.request),
  ]);

  res.status(200).json({
    success: true,
    message: 'Payment verified successfully.',
    payment: serializedPayment,
    request: serializedRequest,
  });
});

/**
 * GET /api/payments/my
 * Lists the authenticated customer's payment records, newest first, with the
 * related request populated and pagination metadata.
 */
export const listMyPayments = asyncHandler(async (req, res) => {
  const authUser = getAuthUser(req);
  const { page, limit } = req.query as unknown as PaymentListQuery;
  const skip = (page - 1) * limit;
  const filter = { customerId: new ObjectId(authUser.id) };

  const [payments, total] = await Promise.all([
    Payment.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate(PAYMENT_POPULATE)
      .lean(),
    Payment.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    payments: payments.map((payment) =>
      serializeLeanPayment(payment as unknown as Record<string, unknown>),
    ),
    pagination: buildPaginationMeta(total, page, limit),
  });
});

/**
 * GET /api/payments/:id
 * Returns a single payment record after verifying ownership.
 */
export const getMyPayment = asyncHandler(async (req, res) => {
  const authUser = getAuthUser(req);
  const { id } = req.params as { id: string };

  const payment = await Payment.findById(id);

  if (!payment) {
    throw new AppError('Payment record not found.', 404);
  }

  if (payment.customerId.toString() !== authUser.id) {
    throw new AppError('You do not have permission to access this payment.', 403);
  }

  const serialized = await serializePayment(payment);

  res.status(200).json({
    success: true,
    payment: serialized,
  });
});
