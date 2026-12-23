import type { HydratedDocument } from 'mongoose';
import { ObjectId } from 'mongodb';
import type Stripe from 'stripe';
import { env } from '../config/env.js';
import { getStripe } from '../config/stripe.js';
import {
  CollectionRequest,
  Payment,
  type ICollectionRequest,
  type IPayment,
} from '../models/index.js';
import type { AuthenticatedUser } from '../types/auth.js';
import { AppError } from '../utils/AppError.js';
import { addIdFields } from '../utils/serialize.js';
import { createNotification } from './notification.service.js';

/** Currency used for Stripe Checkout line items. */
const CHECKOUT_CURRENCY = 'usd';

/** Select fields used whenever a payment's request is populated. */
const PAYMENT_REQUEST_SELECT =
  'requestNumber requestStatus paymentStatus estimatedFee finalFee preferredDate pickupAddress';

export interface CreateCheckoutSessionResult {
  sessionId: string;
  url: string;
}

export interface MarkPaymentPaidOptions {
  sessionId: string;
  requestId?: string;
  customerId?: string;
  gatewayResponse?: Record<string, unknown>;
}

export interface MarkPaymentPaidResult {
  payment: HydratedDocument<IPayment>;
  request: HydratedDocument<ICollectionRequest>;
  /** True only for the single call that moved the request to PAID. */
  transitioned: boolean;
}

export interface MarkPaymentFailedOptions {
  transactionId?: string;
  requestId?: string;
  gatewayResponse?: Record<string, unknown>;
}

interface StripeStyleErrorInfo {
  code?: string;
  statusCode?: number;
}

function getStripeErrorInfo(error: unknown): StripeStyleErrorInfo | null {
  if (typeof error !== 'object' || error === null) {
    return null;
  }

  const candidate = error as {
    type?: unknown;
    code?: unknown;
    statusCode?: unknown;
    status?: unknown;
  };

  const isStripeError =
    typeof candidate.type === 'string' && candidate.type.startsWith('Stripe');

  if (!isStripeError && typeof candidate.statusCode !== 'number') {
    return null;
  }

  return {
    code: typeof candidate.code === 'string' ? candidate.code : undefined,
    statusCode:
      typeof candidate.statusCode === 'number'
        ? candidate.statusCode
        : typeof candidate.status === 'number'
          ? candidate.status
          : undefined,
  };
}

/**
 * Converts a Stripe SDK error into a clean operational AppError. Unknown
 * errors are returned unchanged so Express's error handler can deal with them.
 */
export function normalizeStripeError(error: unknown, fallbackMessage: string): unknown {
  if (error instanceof AppError) {
    return error;
  }

  const info = getStripeErrorInfo(error);

  if (!info) {
    return error;
  }

  console.error('[stripe]', error);

  if (info.code === 'resource_missing' || info.statusCode === 404) {
    return new AppError('Checkout session not found.', 404);
  }

  if (info.statusCode === 429) {
    return new AppError('The payment service is busy right now. Please try again shortly.', 503);
  }

  return new AppError(fallbackMessage, 502);
}

function normalizeClientUrl(): string {
  return env.CLIENT_URL.replace(/\/+$/, '');
}

function extractPaymentIntentId(
  paymentIntent: string | Stripe.PaymentIntent | null | undefined,
): string | null {
  if (!paymentIntent) {
    return null;
  }
  return typeof paymentIntent === 'string' ? paymentIntent : paymentIntent.id;
}

/**
 * Creates a Stripe Checkout Session for an AWAITING_PAYMENT request owned by
 * the authenticated customer and stores a PENDING Payment record.
 */
export async function createCheckoutSession(
  authUser: AuthenticatedUser,
  requestId: string,
): Promise<CreateCheckoutSessionResult> {
  const request = await CollectionRequest.findById(requestId);

  if (!request) {
    throw new AppError('Collection request not found.', 404);
  }

  if (request.customerId.toString() !== authUser.id) {
    throw new AppError('You do not have permission to pay for this request.', 403);
  }

  if (request.requestStatus !== 'AWAITING_PAYMENT') {
    throw new AppError(
      `Only requests with status AWAITING_PAYMENT can be paid. Current status: ${request.requestStatus}.`,
      409,
    );
  }

  if (request.paymentStatus === 'PAID') {
    throw new AppError('This request has already been paid.', 409);
  }

  const finalFee = request.finalFee;

  if (typeof finalFee !== 'number' || !Number.isFinite(finalFee) || finalFee <= 0) {
    throw new AppError('This request does not have a valid final fee to pay.', 400);
  }

  // Prevent duplicate successful payments even if the request flags are stale.
  const existingPaidPayment = await Payment.exists({
    requestId: request._id,
    status: 'PAID',
  });

  if (existingPaidPayment) {
    throw new AppError('A successful payment already exists for this request.', 409);
  }

  const amountInCents = Math.round(finalFee * 100);

  if (amountInCents <= 0) {
    throw new AppError('The final fee for this request is too small to process.', 400);
  }

  const requestIdString = request._id.toString();
  const metadata = {
    requestId: requestIdString,
    customerId: authUser.id,
  };
  const baseUrl = normalizeClientUrl();

  let session: Stripe.Checkout.Session;

  const stripe = getStripe();

  try {
    session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: CHECKOUT_CURRENCY,
            unit_amount: amountInCents,
            product_data: {
              name: `Waste Collection ${request.requestNumber}`,
              description: `Payment for waste collection request ${request.requestNumber}`,
            },
          },
        },
      ],
      success_url: `${baseUrl}/dashboard/payments/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${baseUrl}/dashboard/payments/cancel?requestId=${requestIdString}`,
      client_reference_id: requestIdString,
      customer_email: authUser.email,
      metadata,
      payment_intent_data: { metadata },
    });
  } catch (error) {
    throw normalizeStripeError(
      error,
      'Unable to create a checkout session with Stripe. Please try again.',
    );
  }

  if (!session.url) {
    await stripe.checkout.sessions.expire(session.id).catch(() => undefined);
    throw new AppError('Stripe did not return a checkout URL. Please try again.', 502);
  }

  try {
    await Payment.create({
      requestId: request._id,
      customerId: new ObjectId(authUser.id),
      transactionId: session.id,
      amount: finalFee,
      method: 'STRIPE',
      status: 'PENDING',
      gatewayResponse: {
        sessionId: session.id,
        url: session.url,
        paymentStatus: session.payment_status,
      },
    });
  } catch (error) {
    // Avoid leaving an orphaned, payable Stripe session behind.
    await stripe.checkout.sessions.expire(session.id).catch(() => undefined);
    throw error;
  }

  return { sessionId: session.id, url: session.url };
}

/**
 * Idempotently transitions a payment and its collection request to PAID. Safe
 * to call from both the Stripe webhook and the verify-session endpoint: only
 * the first call that actually changes the request sends notifications.
 */
export async function markPaymentPaid(
  options: MarkPaymentPaidOptions,
): Promise<MarkPaymentPaidResult> {
  const existingPayment = await Payment.findOne({ transactionId: options.sessionId });

  if (!existingPayment) {
    throw new AppError('Payment record not found for this checkout session.', 404);
  }

  if (options.customerId && existingPayment.customerId.toString() !== options.customerId) {
    throw new AppError('This payment does not belong to the customer.', 403);
  }

  if (options.requestId && existingPayment.requestId.toString() !== options.requestId) {
    throw new AppError('Checkout session metadata does not match the payment record.', 400);
  }

  let payment = existingPayment;

  if (existingPayment.status !== 'PAID') {
    const updatedPayment = await Payment.findOneAndUpdate(
      { _id: existingPayment._id, status: { $ne: 'PAID' } },
      {
        $set: {
          status: 'PAID',
          ...(options.gatewayResponse ? { gatewayResponse: options.gatewayResponse } : {}),
        },
      },
      { returnDocument: 'after' },
    );

    if (updatedPayment) {
      payment = updatedPayment;
    } else {
      // A concurrent call won the transition; use the latest stored record.
      const refreshed = await Payment.findById(existingPayment._id);
      if (!refreshed) {
        throw new AppError('Payment record not found.', 404);
      }
      payment = refreshed;
    }
  }

  let request = await CollectionRequest.findById(payment.requestId);

  if (!request) {
    throw new AppError('Collection request for this payment was not found.', 404);
  }

  let transitioned = false;

  if (request.paymentStatus !== 'PAID') {
    const updatedRequest = await CollectionRequest.findOneAndUpdate(
      { _id: payment.requestId, paymentStatus: { $ne: 'PAID' } },
      { $set: { paymentStatus: 'PAID', requestStatus: 'PAID' } },
      { returnDocument: 'after' },
    );

    if (updatedRequest) {
      request = updatedRequest;
      transitioned = true;
    } else {
      const refreshedRequest = await CollectionRequest.findById(payment.requestId);
      if (!refreshedRequest) {
        throw new AppError('Collection request for this payment was not found.', 404);
      }
      request = refreshedRequest;
    }
  }

  if (transitioned) {
    const amountLabel = payment.amount.toFixed(2);
    const notifications: Promise<unknown>[] = [
      createNotification({
        userId: request.customerId,
        title: 'Payment Successful',
        message: `Your payment of ${amountLabel} for request ${request.requestNumber} was successful.`,
        type: 'PAYMENT_SUCCESS',
        relatedRequestId: request._id,
      }),
    ];

    if (request.operatorId) {
      notifications.push(
        createNotification({
          userId: request.operatorId,
          title: 'Payment Received',
          message: `Payment for collection request ${request.requestNumber} has been completed. The request is now ready for recycling.`,
          type: 'PAYMENT_SUCCESS',
          relatedRequestId: request._id,
        }),
      );
    }

    await Promise.all(notifications);
  }

  return { payment, request, transitioned };
}

/**
 * Marks a payment attempt FAILED and flags its request so the customer can
 * retry. Never downgrades a PAID payment or an already-paid request.
 */
export async function markPaymentFailed(options: MarkPaymentFailedOptions): Promise<void> {
  let payment: HydratedDocument<IPayment> | null = null;

  if (options.transactionId) {
    payment = await Payment.findOne({ transactionId: options.transactionId });
  }

  if (!payment && options.requestId) {
    // payment_intent events don't carry the checkout session id, so resolve
    // through the request metadata to the newest still-pending attempt.
    payment = await Payment.findOne({
      requestId: options.requestId,
      status: 'PENDING',
    }).sort({ createdAt: -1 });
  }

  if (!payment || payment.status === 'PAID') {
    return;
  }

  const updatedPayment = await Payment.findOneAndUpdate(
    { _id: payment._id, status: { $ne: 'PAID' } },
    {
      $set: {
        status: 'FAILED',
        ...(options.gatewayResponse ? { gatewayResponse: options.gatewayResponse } : {}),
      },
    },
    { returnDocument: 'after' },
  );

  if (!updatedPayment) {
    // Raced with a successful payment; never override PAID.
    return;
  }

  await CollectionRequest.updateOne(
    { _id: payment.requestId, paymentStatus: { $ne: 'PAID' } },
    { $set: { paymentStatus: 'FAILED' } },
  );
}

export interface WebhookEventResult {
  handled: boolean;
  action?: 'PAID' | 'FAILED' | 'IGNORED';
}

/**
 * Processes a verified Stripe webhook event. Unhandled event types are
 * acknowledged without error so Stripe does not keep retrying them.
 */
export async function handleStripeWebhookEvent(
  event: Stripe.Event,
): Promise<WebhookEventResult> {
  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object as Stripe.Checkout.Session;

      try {
        await markPaymentPaid({
          sessionId: session.id,
          requestId: session.metadata?.requestId,
          customerId: session.metadata?.customerId,
          gatewayResponse: {
            source: 'webhook',
            eventId: event.id,
            eventType: event.type,
            sessionId: session.id,
            paymentStatus: session.payment_status,
            paymentIntent: extractPaymentIntentId(session.payment_intent),
            amountTotal: session.amount_total,
            currency: session.currency,
          },
        });
        return { handled: true, action: 'PAID' };
      } catch (error) {
        if (error instanceof AppError && error.statusCode === 404) {
          // Unknown session/request: acknowledge so Stripe doesn't retry forever.
          console.warn(
            `[stripe] checkout.session.completed for unknown session ${session.id} ignored.`,
          );
          return { handled: false, action: 'IGNORED' };
        }
        throw error;
      }
    }

    case 'checkout.session.expired': {
      const session = event.data.object as Stripe.Checkout.Session;

      await markPaymentFailed({
        transactionId: session.id,
        requestId: session.metadata?.requestId,
        gatewayResponse: {
          source: 'webhook',
          eventId: event.id,
          eventType: event.type,
          sessionId: session.id,
          paymentStatus: session.payment_status,
        },
      });
      return { handled: true, action: 'FAILED' };
    }

    case 'payment_intent.payment_failed': {
      const paymentIntent = event.data.object as Stripe.PaymentIntent;
      const failureMessage = paymentIntent.last_payment_error?.message;

      await markPaymentFailed({
        requestId: paymentIntent.metadata?.requestId,
        gatewayResponse: {
          source: 'webhook',
          eventId: event.id,
          eventType: event.type,
          paymentIntentId: paymentIntent.id,
          ...(failureMessage ? { error: failureMessage } : {}),
        },
      });
      return { handled: true, action: 'FAILED' };
    }

    default:
      return { handled: false };
  }
}

/**
 * Adds a top-level `requestNumber` alias extracted from the populated
 * `requestId` object, alongside the `id` aliases added by `addIdFields`.
 */
function shapePayment<T extends Record<string, unknown>>(payment: T): T & { requestNumber?: string } {
  const shaped = addIdFields(payment) as Record<string, unknown>;
  const request = shaped.requestId;

  if (
    request &&
    typeof request === 'object' &&
    !Array.isArray(request) &&
    typeof (request as Record<string, unknown>).requestNumber === 'string'
  ) {
    shaped.requestNumber = (request as Record<string, unknown>).requestNumber as string;
  }

  return shaped as T & { requestNumber?: string };
}

/** Populates a payment's request details and serializes it for API responses. */
export async function serializePayment(payment: HydratedDocument<IPayment>) {
  await payment.populate({ path: 'requestId', select: PAYMENT_REQUEST_SELECT });
  return shapePayment(payment.toObject() as unknown as Record<string, unknown>);
}

/** Shapes an already-populated lean payment document for API responses. */
export function serializeLeanPayment(payment: Record<string, unknown>) {
  return shapePayment(payment);
}

export const PAYMENT_POPULATE = { path: 'requestId', select: PAYMENT_REQUEST_SELECT };
