// Vercel Serverless Function entrypoint.
//
// The Express app is compiled by `npm run build` into `dist/`. It registers the
// cached DB/Better Auth initialization middleware itself, and never calls
// `listen()` when `VERCEL=1`, so Vercel can invoke it as a request handler.
import app from '../dist/app.js';

export default app;
