import { GoogleGenAI } from '@google/genai';
import { AppError } from '../utils/AppError.js';
import { env } from './env.js';

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey: string | null = null;

/** Whether a Gemini API key is configured on this server. */
export function isGeminiConfigured(): boolean {
  return Boolean(env.GEMINI_API_KEY);
}

/**
 * Lazily creates the Gemini client so the server can boot (and every other
 * route can work) even when `GEMINI_API_KEY` is not configured. Throws a clean
 * 503 AppError when the key is missing.
 */
export function getGeminiClient(): GoogleGenAI {
  const apiKey = env.GEMINI_API_KEY;

  if (!apiKey) {
    throw new AppError(
      'The AI assistant is not configured on this server. Please try again later.',
      503,
    );
  }

  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({ apiKey });
    cachedApiKey = apiKey;
  }

  return cachedClient;
}
