import { betterAuth } from 'better-auth';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import { jwt } from 'better-auth/plugins';
import { MongoClient } from 'mongodb';
import { USER_ROLES } from '../types/auth.js';
import { configureMongoDns } from './db.js';
import { env } from './env.js';

/**
 * Dedicated native MongoDB client for Better Auth.
 *
 * It points at the same database as Mongoose (`env.MONGODB_URI`), so Better
 * Auth's `user` collection is the same collection read by the Mongoose `User`
 * model and referenced by `customerId` / `operatorId` / `userId`.
 *
 * The adapter is intentionally created without `{ client }`: that keeps it
 * compatible with standalone MongoDB servers (no transactions). On replica
 * sets, pass `{ client: authMongoClient }` to enable transactional writes.
 */
export const authMongoClient = new MongoClient(env.MONGODB_URI);
export const authDb = authMongoClient.db();

// Better Auth's MongoDB adapter starts creating indexes as soon as
// `mongodbAdapter()` is called below, so the client MUST already be connected.
// This module is imported dynamically after Mongoose connects (see server.ts).
await configureMongoDns();
await authMongoClient.connect();
console.info(`[auth] Better Auth MongoDB client connected (${authDb.databaseName})`);

export const auth = betterAuth({
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  database: mongodbAdapter(authDb),
  trustedOrigins: [env.CLIENT_URL],

  emailAndPassword: {
    enabled: true,
  },

  socialProviders: {
    google: {
      clientId: env.GOOGLE_CLIENT_ID,
      clientSecret: env.GOOGLE_CLIENT_SECRET,
    },
  },

  user: {
    additionalFields: {
      // Server-owned role. `input: false` prevents users from setting or
      // changing their role through sign-up, update-user, or OAuth profile data.
      role: {
        type: [...USER_ROLES],
        required: true,
        defaultValue: 'CUSTOMER',
        input: false,
      },
      // Optional on registration so Google OAuth users can sign up without a
      // phone number. Users can add or update it through Better Auth.
      phone: {
        type: 'string',
        required: false,
        input: true,
      },
      // Server-owned activation flag, checked on every protected request.
      isActive: {
        type: 'boolean',
        required: true,
        defaultValue: true,
        input: false,
      },
    },
  },

  plugins: [
    jwt({
      jwt: {
        issuer: env.BETTER_AUTH_URL,
        audience: env.BETTER_AUTH_URL,
      },
    }),
  ],
});

export type AuthSession = typeof auth.$Infer.Session;

/**
 * Closes the Better Auth native MongoDB client during graceful shutdown.
 */
export async function closeAuthDB(): Promise<void> {
  await authMongoClient.close();
}
