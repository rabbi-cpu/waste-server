import Stripe from 'stripe';
import { env } from './env.js';

/**
 * Shared Stripe SDK client configured with the secret key from the validated
 * environment. Used for Checkout Sessions and webhook signature verification.
 */
export const stripe = new Stripe(env.STRIPE_SECRET_KEY);

export default stripe;
