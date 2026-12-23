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

let dnsSetup: Promise<void> | undefined;
let dnsSetupUri: string | undefined;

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
  if (dnsSetup && dnsSetupUri === uri) {
    return dnsSetup;
  }

  dnsSetupUri = uri;
  dnsSetup = resolveSrvWithFallback(extractSrvHost(uri)).catch((error: unknown) => {
    dnsSetup = undefined;
    dnsSetupUri = undefined;
    throw error;
  });

  return dnsSetup;
}

/**
 * Connects to MongoDB. Safe to call when a connection is already established.
 */
export async function connectDB(uri: string = env.MONGODB_URI): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }

  try {
    await configureMongoDns(uri);

    const connection = await mongoose.connect(uri, CONNECTION_OPTIONS);

    console.info(
      `[database] MongoDB connected (${connection.connection.host}/${connection.connection.name})`,
    );

    return connection;
  } catch (error) {
    console.error(
      '[database] MongoDB connection failed:',
      error instanceof Error ? error.message : error,
    );
    throw error;
  }
}

/**
 * Closes the active MongoDB connection, if any.
 */
export async function disconnectDB(): Promise<void> {
  if (mongoose.connection.readyState === 0) {
    return;
  }

  await mongoose.disconnect();
  console.info('[database] MongoDB disconnected');
}
