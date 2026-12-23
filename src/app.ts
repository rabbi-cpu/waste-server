import { toNodeHandler } from 'better-auth/node';
import cors from 'cors';
import express, { type Request, type Response } from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { auth } from './config/auth.js';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';
import { handleStripeWebhook } from './controllers/payment.controller.js';
import adminRouter from './routes/admin.routes.js';
import aiRouter from './routes/ai.routes.js';
import { authTestRouter } from './routes/auth.routes.js';
import customerRouter from './routes/customer.routes.js';
import notificationRouter from './routes/notification.routes.js';
import operatorRouter from './routes/operator.routes.js';
import paymentRouter from './routes/payment.routes.js';
import profileRouter from './routes/profile.routes.js';
import publicRouter from './routes/public.routes.js';
import uploadRouter from './routes/upload.routes.js';
// Side-effect type import: ensures the Express Request augmentation is loaded
// even when Vercel compiles files in isolation.
import type {} from './types/express.js';

const app = express();

// Respect the reverse proxy (Render, Railway, Nginx, etc.) in production.
if (env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

app.disable('x-powered-by');

// Security, CORS, and request logging middleware. These do not consume the
// request body, so they are safe to register before Better Auth.
app.use(helmet());
app.use(
  cors({
    origin: env.CLIENT_URL,
    credentials: true,
  }),
);

// Request logging (disabled during tests to keep output clean).
if (env.NODE_ENV !== 'test') {
  app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));
}

// Express-owned auth routes (GET /api/auth/me) must be registered before the
// Better Auth catch-all, otherwise Better Auth's handler would swallow them.
app.use('/api/auth', authTestRouter);

// Mount Better Auth BEFORE express.json()/urlencoded() so it can read the raw
// request stream and handle its own body parsing. Express 5 wildcard syntax.
app.all('/api/auth/*splat', toNodeHandler(auth));

// Stripe webhook needs the raw request body for signature verification, so it
// MUST be registered BEFORE express.json()/urlencoded().
app.post(
  '/api/payments/webhook',
  express.raw({ type: 'application/json' }),
  handleStripeWebhook,
);

// Body parsing middleware for application routes (multipart routes are parsed
// by Multer inside their own routers).
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Application routes.
app.use('/api/public', publicRouter);
app.use('/api/profile', profileRouter);
app.use('/api/notifications', notificationRouter);
app.use('/api/uploads', uploadRouter);
app.use('/api/admin', adminRouter);
app.use('/api/customer', customerRouter);
app.use('/api/operator', operatorRouter);
app.use('/api/payments', paymentRouter);
app.use('/api/ai', aiRouter);

app.get('/api/health', (_req: Request, res: Response) => {
  res.status(200).json({
    success: true,
    status: 'ok',
    service: 'smart-waste-collection-api',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
  });
});

// 404 handler and centralized error handler must be registered last.
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
