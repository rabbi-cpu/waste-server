import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ quiet: true });

/** Treat blank entries (e.g. `ADMIN_PASSWORD=`) as unset so defaults apply. */
const emptyToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  CLIENT_URL: z.url({ message: 'CLIENT_URL must be a valid URL' }),

  MONGODB_URI: z
    .string()
    .min(1, 'MONGODB_URI is required')
    .refine(
      (value) => value.startsWith('mongodb://') || value.startsWith('mongodb+srv://'),
      'MONGODB_URI must start with mongodb:// or mongodb+srv://',
    ),

  BETTER_AUTH_SECRET: z
    .string()
    .min(32, 'BETTER_AUTH_SECRET must be at least 32 characters long'),
  BETTER_AUTH_URL: z.url({ message: 'BETTER_AUTH_URL must be a valid URL' }),
  GOOGLE_CLIENT_ID: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1, 'GOOGLE_CLIENT_ID cannot be blank when provided').optional(),
  ),
  GOOGLE_CLIENT_SECRET: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1, 'GOOGLE_CLIENT_SECRET cannot be blank when provided').optional(),
  ),

  CLOUDINARY_CLOUD_NAME: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1, 'CLOUDINARY_CLOUD_NAME cannot be blank when provided').optional(),
  ),
  CLOUDINARY_API_KEY: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1, 'CLOUDINARY_API_KEY cannot be blank when provided').optional(),
  ),
  CLOUDINARY_API_SECRET: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1, 'CLOUDINARY_API_SECRET cannot be blank when provided').optional(),
  ),

  // Optional at boot so the server can start without AI configured; the AI
  // endpoint returns a clean 503 when the key is missing.
  GEMINI_API_KEY: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1, 'GEMINI_API_KEY cannot be blank when provided').optional(),
  ),
  GEMINI_MODEL: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1, 'GEMINI_MODEL cannot be blank').default('gemini-2.5-flash'),
  ),

  STRIPE_SECRET_KEY: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1, 'STRIPE_SECRET_KEY cannot be blank when provided').optional(),
  ),
  STRIPE_WEBHOOK_SECRET: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .trim()
      .min(1, 'STRIPE_WEBHOOK_SECRET cannot be blank when provided')
      .optional(),
  ),
  STRIPE_PUBLISHABLE_KEY: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1, 'STRIPE_PUBLISHABLE_KEY cannot be blank when provided').optional(),
  ),

  // Initial admin account used by `npm run seed:admin` (dev defaults live in the seed script).
  ADMIN_NAME: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1, 'ADMIN_NAME cannot be empty').default('Platform Admin'),
  ),
  ADMIN_EMAIL: z.preprocess(
    emptyToUndefined,
    z
      .email({ message: 'ADMIN_EMAIL must be a valid email address' })
      .default('admin@smartwaste.local'),
  ),
  ADMIN_PASSWORD: z.preprocess(
    emptyToUndefined,
    z.string().min(8, 'ADMIN_PASSWORD must be at least 8 characters long').optional(),
  ),
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  const details = parsedEnv.error.issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : 'environment';
      return `  - ${path}: ${issue.message}`;
    })
    .join('\n');

  throw new Error(
    `Invalid environment configuration. Check your .env file against .env.example:\n${details}`,
  );
}

export type Env = Readonly<z.infer<typeof envSchema>>;

export const env: Env = Object.freeze(parsedEnv.data);
export const isProduction = env.NODE_ENV === 'production';
export const isTest = env.NODE_ENV === 'test';
