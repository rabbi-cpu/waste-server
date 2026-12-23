import { Router } from 'express';
import { getProfile, updateProfile } from '../controllers/profile.controller.js';
import { verifyToken } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { updateProfileSchema } from '../validators/profile.validators.js';

const profileRouter = Router();

profileRouter.use(verifyToken);

profileRouter.get('/', getProfile);
profileRouter.patch('/', validate({ body: updateProfileSchema }), updateProfile);

export default profileRouter;
