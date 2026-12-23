import mongoose from 'mongoose';
import { Notification } from '../models/Notification.js';
import { AppError } from '../utils/AppError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { getAuthUser } from '../utils/authUser.js';
import { addIdFields } from '../utils/serialize.js';

/**
 * GET /api/notifications
 * Returns the authenticated user's notifications (newest first) plus the
 * current unread count.
 */
export const listNotifications = asyncHandler(async (req, res) => {
  const authUser = getAuthUser(req);
  const userId = new mongoose.Types.ObjectId(authUser.id);

  const [notifications, unreadCount] = await Promise.all([
    Notification.find({ userId }).sort({ createdAt: -1 }).lean(),
    Notification.countDocuments({ userId, isRead: false }),
  ]);

  res.status(200).json({
    success: true,
    notifications: addIdFields(notifications),
    unreadCount,
  });
});

/**
 * PATCH /api/notifications/:id/read
 * Marks a single notification as read after verifying ownership.
 */
export const markNotificationRead = asyncHandler(async (req, res) => {
  const authUser = getAuthUser(req);
  const { id } = req.params as { id: string };

  const notification = await Notification.findById(id);

  if (!notification) {
    throw new AppError('Notification not found.', 404);
  }

  if (notification.userId.toString() !== authUser.id) {
    throw new AppError('You do not have permission to access this notification.', 403);
  }

  if (!notification.isRead) {
    notification.isRead = true;
    await notification.save();
  }

  const unreadCount = await Notification.countDocuments({
    userId: notification.userId,
    isRead: false,
  });

  res.status(200).json({
    success: true,
    notification: addIdFields(notification.toObject()),
    unreadCount,
  });
});

/**
 * PATCH /api/notifications/read-all
 * Marks all of the authenticated user's unread notifications as read.
 */
export const markAllNotificationsRead = asyncHandler(async (req, res) => {
  const authUser = getAuthUser(req);
  const userId = new mongoose.Types.ObjectId(authUser.id);

  const result = await Notification.updateMany(
    { userId, isRead: false },
    { $set: { isRead: true } },
  );

  res.status(200).json({
    success: true,
    message: 'All notifications marked as read.',
    modifiedCount: result.modifiedCount,
    unreadCount: 0,
  });
});
