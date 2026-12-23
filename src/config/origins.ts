import { env } from './env.js';

const LOCAL_CLIENT_ORIGIN = 'http://localhost:3000';

function normalizeOrigin(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || trimmed === '*') {
    return null;
  }

  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    return url.origin;
  } catch {
    return trimmed.replace(/\/+$/, '') || null;
  }
}

function splitOrigins(value: string | undefined): string[] {
  if (!value) {
    return [];
  }

  return value
    .split(',')
    .map(normalizeOrigin)
    .filter((origin): origin is string => origin !== null);
}

/**
 * Explicit allow-list of frontend origins used for credentialed CORS and
 * Better Auth trusted origins. Never contains `*`.
 *
 * Supports the primary `CLIENT_URL` plus optional comma-separated/extra
 * frontend origins from common deployment env vars.
 */
export const allowedOrigins: readonly string[] = Array.from(
  new Set(
    [
      normalizeOrigin(env.CLIENT_URL),
      LOCAL_CLIENT_ORIGIN,
      ...splitOrigins(process.env.CLIENT_URLS),
      ...splitOrigins(process.env.FRONTEND_URL),
      ...splitOrigins(process.env.FRONTEND_URLS),
      ...splitOrigins(process.env.CORS_ORIGINS),
    ].filter((origin): origin is string => origin !== null),
  ),
);

export function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) {
    return true;
  }

  const normalized = normalizeOrigin(origin);
  return normalized !== null && allowedOrigins.includes(normalized);
}
