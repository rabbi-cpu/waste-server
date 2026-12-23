import { z } from 'zod';

export const aiChatSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, 'Message is required')
    .max(1000, 'Message cannot exceed 1000 characters'),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'model'], { message: 'History role must be "user" or "model"' }),
        text: z
          .string()
          .trim()
          .min(1, 'History text cannot be empty')
          .max(4000, 'History text cannot exceed 4000 characters'),
      }),
      { message: 'History must be an array of { role, text } messages' },
    )
    .max(20, 'History cannot contain more than 20 messages')
    .optional(),
});

export type AiChatInput = z.infer<typeof aiChatSchema>;
