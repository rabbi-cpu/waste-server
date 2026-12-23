import { connectDB } from './db.js';
import { connectAuthDB, getAuth } from './auth.js';

interface InitGlobalState {
  promise?: Promise<void>;
}

// Store the initialization promise on globalThis so concurrent requests and
// separate bundles share the same in-flight work in a warm serverless instance.
const globalForInit = globalThis as typeof globalThis & {
  __smartWasteInitState?: InitGlobalState;
};
const initState = (globalForInit.__smartWasteInitState ??= {});

/**
 * Guarantees Mongoose and Better Auth's MongoDB client are connected (and the
 * Better Auth instance is constructed) before a request is handled.
 *
 * The promise is cached globally: successful initialization is reused across
 * requests, while a failed attempt is cleared so the next request can retry.
 */
export function ensureInitialized(): Promise<void> {
  if (!initState.promise) {
    initState.promise = (async () => {
      try {
        await Promise.all([connectDB(), connectAuthDB()]);
        getAuth();
      } catch (error) {
        initState.promise = undefined;
        throw error;
      }
    })();
  }

  return initState.promise;
}
