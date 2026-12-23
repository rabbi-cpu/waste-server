import Stripe from 'stripe';
import { AppError } from '../utils/AppError.js';
import { env } from './env.js';

let cachedStripe: Stripe | null = null;
let cachedKey: string | null = null;

/** Whether a Stripe secret key is configured on this server. */
export function isStripeConfigured(): boolean {
  return Boolean(env.STRIPE_SECRET_KEY);
}

/**
 * Lazily creates the Stripe client so the server can boot (and every other
 * route can work) even when Stripe keys are not configured. Throws a clean
 * 503 AppError when the secret key is missing.
 */
export function getStripe(): Stripe {
  const secretKey = env.STRIPE_SECRET_KEY;

  if (!secretKey) {
    throw new AppError(
      'Payments are not configured on this server. Please try again later.',
      503,
    );
  }

  if (!cachedStripe || cachedKey !== secretKey) {
    cachedStripe = new Stripe(secretKey);
    cachedKey = secretKey;
  }

  return cachedStripe;
}
