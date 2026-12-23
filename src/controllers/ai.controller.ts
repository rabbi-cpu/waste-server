import { getGeminiClient } from '../config/gemini.js';
import { env } from '../config/env.js';
import { WasteCategory } from '../models/WasteCategory.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import type { AiChatInput } from '../validators/ai.validators.js';

const BASE_SYSTEM_INSTRUCTION = `You are the Smart Waste Collection & Recycling Assistant for the Smart Waste Collection & Recycling Platform.

Your responsibilities:
- Explain waste categories and help users understand how different materials are classified.
- Suggest suitable waste categories based on the user's description of their items, and ask clarifying questions when the description is ambiguous.
- Explain how plastic, paper, glass, and metal are recycled and what happens to them after collection.
- Guide users through the platform's 8-step pickup process:
  1. The customer creates a collection request by choosing waste categories, estimated weights, a service area, pickup address, preferred date, and time slot.
  2. An admin reviews the request, approves it, and assigns an active operator.
  3. The operator schedules the pickup with a confirmed date and time slot.
  4. The operator collects the waste, records actual weights, and uploads a collection proof image.
  5. The customer pays the final fee online through secure Stripe checkout. The final fee is calculated by the platform from actual weights and saved category rates.
  6. The operator records recycling details for each item (recyclable weight, non-recyclable weight, recycling center, and notes).
  7. Once every item is marked processed, the operator completes the request.
  8. The customer can follow updates, notifications, and payment history in their dashboard.
- Give practical waste reduction, reuse, segregation, and recycling tips.

Strict rules:
- NEVER invent, guess, or fabricate collection records, request numbers, payment statuses, payment amounts, account details, or platform statistics.
- You do not have access to any user's account, requests, payments, or live platform data.
- If the user asks about their specific requests, payments, account, or platform statistics, clearly say you cannot access that information and direct them to the relevant dashboard page or platform support.
- Do not claim that an action (such as creating, cancelling, approving, or paying for a request) has been performed; instead explain how the user can do it in the platform.

Be friendly, clear, and concise.`;

async function buildSystemInstruction(): Promise<string> {
  try {
    const categories = await WasteCategory.find({ isActive: true })
      .select('name description examples pricePerKg')
      .sort({ name: 1 })
      .lean();

    if (categories.length === 0) {
      return BASE_SYSTEM_INSTRUCTION;
    }

    const lines = categories.map((category) => {
      const examples =
        category.examples.length > 0 ? ` Examples: ${category.examples.join(', ')}.` : '';
      const description = category.description ? ` Description: ${category.description}.` : '';
      return `- ${category.name} (${category.pricePerKg} per kg).${description}${examples}`;
    });

    return `${BASE_SYSTEM_INSTRUCTION}\n\nWaste categories currently offered on this platform (use these when suggesting a category):\n${lines.join('\n')}`;
  } catch (error) {
    console.warn('[ai] Could not load waste categories for assistant context:', error);
    return BASE_SYSTEM_INSTRUCTION;
  }
}

function getUpstreamStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }

  const candidate = error as { status?: unknown; statusCode?: unknown };

  if (typeof candidate.status === 'number') {
    return candidate.status;
  }

  if (typeof candidate.statusCode === 'number') {
    return candidate.statusCode;
  }

  return undefined;
}

/**
 * POST /api/ai/chat
 * Public AI assistant endpoint backed by Google Gemini. Accepts a user message
 * plus optional prior conversation history and returns the assistant reply.
 */
export const chatWithAssistant = asyncHandler(async (req, res) => {
  const { message, history } = req.body as AiChatInput;

  const systemInstruction = await buildSystemInstruction();

  const contents = [
    ...(history ?? []).map((entry) => ({
      role: entry.role,
      parts: [{ text: entry.text }],
    })),
    {
      role: 'user' as const,
      parts: [{ text: message }],
    },
  ];

  let responseText: string | undefined;

  try {
    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: env.GEMINI_MODEL,
      contents,
      config: {
        systemInstruction,
        temperature: 0.4,
        maxOutputTokens: 1024,
      },
    });

    responseText = response.text?.trim();
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }

    const status = getUpstreamStatus(error);
    const upstreamMessage = error instanceof Error ? error.message.toLowerCase() : '';
    const looksLikeCredentialError =
      upstreamMessage.includes('api key') ||
      upstreamMessage.includes('api_key') ||
      upstreamMessage.includes('unauthenticated') ||
      upstreamMessage.includes('permission denied');

    console.error('[ai] Gemini request failed:', error);

    if (status === 429) {
      throw new AppError(
        'The AI assistant is receiving too many requests right now. Please try again shortly.',
        503,
      );
    }

    if (status === 401 || status === 403 || (status === 400 && looksLikeCredentialError)) {
      throw new AppError(
        'The AI assistant is not properly configured on this server. Please try again later.',
        503,
      );
    }

    if (status === 400) {
      throw new AppError(
        'The AI assistant could not process that request. Please try rephrasing your question.',
        400,
      );
    }

    throw new AppError('The AI assistant is temporarily unavailable. Please try again later.', 502);
  }

  if (!responseText) {
    throw new AppError('The AI assistant returned an empty response. Please try again.', 502);
  }

  res.status(200).json({
    success: true,
    reply: responseText,
    model: env.GEMINI_MODEL,
  });
});
