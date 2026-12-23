import { Router } from 'express';
import { chatWithAssistant } from '../controllers/ai.controller.js';
import { validate } from '../middlewares/validate.js';
import { aiChatSchema } from '../validators/ai.validators.js';

/**
 * Public AI assistant routes mounted at `/api/ai`. No authentication is
 * required so visitors and authenticated customers can both use the chat.
 */
const aiRouter = Router();

aiRouter.post('/chat', validate({ body: aiChatSchema }), chatWithAssistant);

export default aiRouter;
