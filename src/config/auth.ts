import { betterAuth } from 'better-auth';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import { jwt } from 'better-auth/plugins';
import { MongoClient } from 'mongodb';
import { USER_ROLES } from '../types/auth.js';
import { configureMongoDns } from './db.js';
import { env } from './env.js';
import { allowedOrigins, VERCEL_TRUSTED_ORIGIN_PATTERN } from './origins.js';

interface AuthGlobalState {
  mongoClient?: MongoClient;
  connectPromise?: Promise<void>;
  authInstance?: unknown;
}

// Cache Better Auth's native MongoDB client and instance globally so warm
// serverless invocations do not create a new connection per request.
const globalForAuth = globalThis as typeof globalThis & {
  __smartWasteAuthState?: AuthGlobalState;
};
const authState = (globalForAuth.__smartWasteAuthState ??= {});

/**
 * Dedicated native MongoDB client for Better Auth.
 *
 * Constructing `MongoClient` does not open a network connection; the
 * connection is established lazily by `connectAuthDB()` during request
 * initialization (`ensureInitialized`) or server startup.
 */
export const authMongoClient: MongoClient = (authState.mongoClient ??= new MongoClient(
  env.MONGODB_URI,
));
export const authDb = authMongoClient.db();

const LOCAL_CLIENT_ORIGIN = 'http://localhost:3000';
const VERCEL_CLIENT_ORIGIN = 'https://waste-client.vercel.app';

function createAuth() {
  const googleClientId = env.GOOGLE_CLIENT_ID;
  const googleClientSecret = env.GOOGLE_CLIENT_SECRET;

  // Production/Vercel deployments are served over HTTPS across domains, so
  // cookies must be SameSite=None; Secure. Local HTTP dev uses Lax.
  const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';

  // Better Auth expects a base URL without a trailing slash when building
  // OAuth callback/redirect URLs.
  const baseURL = env.BETTER_AUTH_URL.replace(/\/+$/, '');

  // The explicit required origins plus any additional configured frontend
  // origins and the Better Auth Vercel wildcard pattern.
  const trustedOrigins = Array.from(
    new Set([
      env.CLIENT_URL,
      env.BETTER_AUTH_URL,
      baseURL,
      LOCAL_CLIENT_ORIGIN,
      VERCEL_CLIENT_ORIGIN,
      ...allowedOrigins,
      VERCEL_TRUSTED_ORIGIN_PATTERN,
    ]),
  );

  return betterAuth({
    baseURL,
    secret: env.BETTER_AUTH_SECRET,
    database: mongodbAdapter(authDb),
    trustedOrigins,

    rateLimit: {
      enabled: true,
      window: 60,
      max: 200,
      // Override Better Auth's built-in 3-requests/10s rule for sign-in and
      // sign-up endpoints, which otherwise throttles repeated Google OAuth
      // attempts with HTTP 429.
      customRules: {
        '/sign-in/**': { window: 60, max: 200 },
        '/sign-up/**': { window: 60, max: 200 },
      },
    },

    account: {
      // State is stored in the database (verification table) and verified on
      // callback. Skip the signed state cookie check so cross-domain OAuth
      // redirects (Vercel frontend -> backend) don't fail with state_mismatch.
      storeStateStrategy: 'database',
      skipStateCookieCheck: true,
    },

    advanced: {
      useSecureCookies: isProd,
      defaultCookieAttributes: {
        sameSite: isProd ? 'none' : 'lax',
        secure: isProd,
        httpOnly: true,
      },
    },

    emailAndPassword: {
      enabled: true,
    },

    // Google OAuth is optional so the API can boot without social login keys.
    ...(googleClientId && googleClientSecret
      ? {
          socialProviders: {
            google: {
              clientId: googleClientId,
              clientSecret: googleClientSecret,
            },
          },
        }
      : {}),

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
          issuer: baseURL,
          audience: baseURL,
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
export type AuthSession = Auth['$Infer']['Session'];

/**
 * Returns the lazily-created Better Auth instance. The returned object is
 * cached globally so every request in a warm instance shares it.
 */
export function getAuth(): Auth {
  if (!authState.authInstance) {
    authState.authInstance = createAuth();
  }
  return authState.authInstance as Auth;
}

/**
 * Connects Better Auth's native MongoDB client. Idempotent and safe to call
 * concurrently: the promise is cached globally.
 */
export function connectAuthDB(): Promise<void> {
  if (authState.connectPromise) {
    return authState.connectPromise;
  }

  const connectionPromise = (async () => {
    await configureMongoDns();
    await authMongoClient.connect();
    console.info(`[auth] Better Auth MongoDB client connected (${authDb.databaseName})`);
  })();

  authState.connectPromise = connectionPromise;

  void connectionPromise.catch(() => {
    if (authState.connectPromise === connectionPromise) {
      authState.connectPromise = undefined;
    }
  });

  return connectionPromise;
}

/**
 * Builds the Better Auth instance once the MongoDB client is connected.
 * Kept for callers that want to ensure both happened together.
 */
export async function ensureAuthReady(): Promise<Auth> {
  await connectAuthDB();
  return getAuth();
}

/**
 * Closes the Better Auth native MongoDB client during graceful shutdown.
 */
export async function closeAuthDB(): Promise<void> {
  authState.connectPromise = undefined;
  await authMongoClient.close();
}
