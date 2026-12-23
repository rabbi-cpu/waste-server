import { Router } from 'express';
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '../controllers/notification.controller.js';
import { verifyToken } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { idParamsSchema } from '../validators/common.js';

const notificationRouter = Router();

notificationRouter.use(verifyToken);

notificationRouter.get('/', listNotifications);
// Registered before `/:id/read` for clarity (`/read-all` is a single segment).
notificationRouter.patch('/read-all', markAllNotificationsRead);
notificationRouter.patch(
  '/:id/read',
  validate({ params: idParamsSchema }),
  markNotificationRead,
);

export default notificationRouter;
