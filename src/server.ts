import http, { type Server } from 'node:http';
import { connectDB, disconnectDB } from './config/db.js';
import { env } from './config/env.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

// `server`, `closeAuthDB`, and the app are created only after MongoDB is
// connected, so this module deliberately avoids static imports of `app.js`
// and `config/auth.js`.
let server: Server | undefined;
let closeAuthDB: (() => Promise<void>) | undefined;
let isShuttingDown = false;

function shutdown(reason: string, exitCode = 0): void {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  console.info(`[server] ${reason} received. Shutting down gracefully...`);

  const forceExitTimer = setTimeout(() => {
    console.error('[server] Graceful shutdown timed out. Forcing exit.');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExitTimer.unref();

  const finish = async (finalExitCode: number): Promise<void> => {
    try {
      await disconnectDB();
    } catch (error) {
      console.error('[server] Error while disconnecting Mongoose from MongoDB:', error);
      finalExitCode = 1;
    }

    try {
      await closeAuthDB?.();
    } catch (error) {
      console.error('[server] Error while closing the Better Auth MongoDB client:', error);
      finalExitCode = 1;
    }

    clearTimeout(forceExitTimer);
    process.exit(finalExitCode);
  };

  // Startup can fail before the HTTP server exists; still close the DB handles.
  if (!server) {
    void finish(exitCode);
    return;
  }

  server.close((closeError) => {
    let finalExitCode = exitCode;

    if (closeError) {
      console.error('[server] Error while closing HTTP server:', closeError);
      finalExitCode = 1;
    }

    void finish(finalExitCode);
  });

  // Close idle keep-alive connections so server.close() does not hang.
  server.closeIdleConnections();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  console.error('[server] Unhandled promise rejection:', reason);
  shutdown('unhandledRejection', 1);
});

process.on('uncaughtException', (error) => {
  console.error('[server] Uncaught exception:', error);
  shutdown('uncaughtException', 1);
});

async function start(): Promise<void> {
  // 1. Connect Mongoose first. `connectDB` also validates the SRV DNS record
  //    and falls back to public resolvers if the system resolver refuses.
  await connectDB();
  if (isShuttingDown) {
    return;
  }

  // 2. Evaluate `config/auth.ts` only now: it connects its native MongoDB
  //    client before constructing Better Auth, which creates indexes as soon
  //    as its adapter is built.
  const authModule = await import('./config/auth.js');
  closeAuthDB = authModule.closeAuthDB;
  if (isShuttingDown) {
    return;
  }

  // 3. Import the Express app last, once both MongoDB clients are ready.
  const { default: app } = await import('./app.js');
  if (isShuttingDown) {
    return;
  }

  server = http.createServer(app);
  const httpServer = server;

  httpServer.on('error', (error) => {
    console.error('[server] HTTP server error:', error);
    shutdown('HTTP server error', 1);
  });

  httpServer.listen(env.PORT, () => {
    console.info(
      `[server] Smart Waste API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`,
    );
  });
}

start().catch((error: unknown) => {
  console.error('[server] Failed to start server:', error);
  process.exit(1);
});
