import { Router } from 'express';
import { uploadImage } from '../controllers/upload.controller.js';
import { verifyToken } from '../middlewares/auth.js';
import { upload } from '../middlewares/upload.js';

const uploadRouter = Router();

uploadRouter.post('/image', verifyToken, upload.single('image'), uploadImage);

export default uploadRouter;
