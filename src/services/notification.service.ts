import mongoose, { type Types } from 'mongoose';
import { Notification, User } from '../models/index.js';
import type { NotificationType } from '../types/notification.js';

export interface CreateNotificationInput {
  userId: string | Types.ObjectId;
  title: string;
  message: string;
  type: NotificationType | string;
  relatedRequestId?: string | Types.ObjectId;
}

export type NotifyAdminsInput = Omit<CreateNotificationInput, 'userId'>;

const MAX_TITLE_LENGTH = 150;
const MAX_MESSAGE_LENGTH = 1000;

function toObjectId(value: string | Types.ObjectId): Types.ObjectId {
  return value instanceof mongoose.Types.ObjectId ? value : new mongoose.Types.ObjectId(value);
}

function truncate(value: string, maxLength: number): string {
  return value.length > maxLength ? value.slice(0, maxLength) : value;
}

/**
 * Creates a single in-app notification for a user. Title/message lengths are
 * capped to the schema limits so long dynamic text (e.g. rejection reasons)
 * can never fail the surrounding workflow.
 */
export async function createNotification(input: CreateNotificationInput) {
  return Notification.create({
    userId: toObjectId(input.userId),
    title: truncate(input.title, MAX_TITLE_LENGTH),
    message: truncate(input.message, MAX_MESSAGE_LENGTH),
    type: input.type,
    ...(input.relatedRequestId
      ? { relatedRequestId: toObjectId(input.relatedRequestId) }
      : {}),
  });
}

/**
 * Creates the same notification for every active ADMIN user.
 * Returns the number of notifications created.
 */
export async function notifyAdmins(input: NotifyAdminsInput): Promise<number> {
  const admins = await User.find({ role: 'ADMIN', isActive: true }).select('_id').lean();

  if (admins.length === 0) {
    return 0;
  }

  const relatedRequestId = input.relatedRequestId
    ? toObjectId(input.relatedRequestId)
    : undefined;

  const result = await Notification.insertMany(
    admins.map((admin) => ({
      userId: admin._id,
      title: truncate(input.title, MAX_TITLE_LENGTH),
      message: truncate(input.message, MAX_MESSAGE_LENGTH),
      type: input.type,
      ...(relatedRequestId ? { relatedRequestId } : {}),
    })),
  );

  return result.length;
}
