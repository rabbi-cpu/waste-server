import dns from 'node:dns';
import mongoose from 'mongoose';
import { env } from './env.js';

mongoose.set('strictQuery', true);

const CONNECTION_OPTIONS = {
  maxPoolSize: 10,
  serverSelectionTimeoutMS: 10_000,
} as const;

// Public resolvers used only when the system resolver cannot resolve the
// `mongodb+srv://` SRV record (e.g. a local stub resolver refusing queries).
const DNS_FALLBACK_SERVERS = ['8.8.8.8', '1.1.1.1'] as const;

interface DbGlobalState {
  dnsSetup?: Promise<void>;
  dnsSetupUri?: string;
  connectPromise?: Promise<typeof mongoose>;
  connectUri?: string;
}

// Cache initialization state on globalThis so Vercel's warm serverless
// instances reuse the same connection/promise even if modules are reloaded.
const globalForDb = globalThis as typeof globalThis & {
  __smartWasteDbState?: DbGlobalState;
};
const dbState = (globalForDb.__smartWasteDbState ??= {});

function extractSrvHost(uri: string): string | undefined {
  const match = /^mongodb\+srv:\/\/(?:[^@/]*@)?([^/?]+)/i.exec(uri);
  return match?.[1] || undefined;
}

async function resolveSrvWithFallback(host: string | undefined): Promise<void> {
  if (!host) {
    return;
  }

  const srvRecord = `_mongodb._tcp.${host}`;

  try {
    await dns.promises.resolveSrv(srvRecord);
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? String(error.code) : 'unknown';
    console.warn(
      `[database] DNS SRV lookup for ${srvRecord} failed (${code}); retrying with public DNS servers ${DNS_FALLBACK_SERVERS.join(', ')}.`,
    );

    dns.setServers([...DNS_FALLBACK_SERVERS]);
    await dns.promises.resolveSrv(srvRecord);

    console.info(
      `[database] DNS SRV lookup for ${srvRecord} succeeded using DNS servers ${DNS_FALLBACK_SERVERS.join(', ')}.`,
    );
  }
}

/**
 * Ensures `mongodb+srv://` records can be resolved before connecting.
 *
 * Uses the system resolver first and only switches `node:dns` to public
 * resolvers if the SRV lookup fails. This applies to Mongoose and Better
 * Auth's native `MongoClient`, which both resolve SRV records through
 * `node:dns`.
 */
export function configureMongoDns(uri: string = env.MONGODB_URI): Promise<void> {
  if (dbState.dnsSetup && dbState.dnsSetupUri === uri) {
    return dbState.dnsSetup;
  }

  dbState.dnsSetupUri = uri;
  const setup = resolveSrvWithFallback(extractSrvHost(uri)).catch((error: unknown) => {
    if (dbState.dnsSetup === setup) {
      dbState.dnsSetup = undefined;
      dbState.dnsSetupUri = undefined;
    }
    throw error;
  });
  dbState.dnsSetup = setup;

  return setup;
}

/**
 * Connects to MongoDB. Safe to call concurrently: the in-flight connection
 * promise is cached globally and reused by every request/function invocation.
 */
export function connectDB(uri: string = env.MONGODB_URI): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    return Promise.resolve(mongoose);
  }

  if (dbState.connectPromise && dbState.connectUri === uri) {
    return dbState.connectPromise;
  }

  const connectionPromise = (async () => {
    await configureMongoDns(uri);
    const connection = await mongoose.connect(uri, CONNECTION_OPTIONS);

    console.info(
      `[database] MongoDB connected (${connection.connection.host}/${connection.connection.name})`,
    );

    return connection;
  })();

  dbState.connectPromise = connectionPromise;
  dbState.connectUri = uri;

  void connectionPromise.catch((error: unknown) => {
    if (dbState.connectPromise === connectionPromise) {
      dbState.connectPromise = undefined;
      dbState.connectUri = undefined;
    }
    console.error(
      '[database] MongoDB connection failed:',
      error instanceof Error ? error.message : error,
    );
  });

  return connectionPromise;
}

/**
 * Closes the active MongoDB connection, if any.
 */
export async function disconnectDB(): Promise<void> {
  dbState.connectPromise = undefined;
  dbState.connectUri = undefined;

  if (mongoose.connection.readyState === 0) {
    return;
  }

  await mongoose.disconnect();
  console.info('[database] MongoDB disconnected');
}
