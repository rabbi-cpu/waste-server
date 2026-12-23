import { Router } from 'express';
import {
  getPublicCategory,
  listPublicAreas,
  listPublicCategories,
} from '../controllers/public.controller.js';
import { validate } from '../middlewares/validate.js';
import { idParamsSchema } from '../validators/common.js';

const publicRouter = Router();

publicRouter.get('/categories', listPublicCategories);
publicRouter.get('/categories/:id', validate({ params: idParamsSchema }), getPublicCategory);
publicRouter.get('/areas', listPublicAreas);

export default publicRouter;
