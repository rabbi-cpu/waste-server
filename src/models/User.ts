import mongoose, { type Model } from 'mongoose';
import { USER_ROLES, type UserRole } from '../types/auth.js';

const { Schema, model, models } = mongoose;

/**
 * Lightweight Mongoose representation of Better Auth's `user` collection.
 *
 * Better Auth owns all authentication writes (including password hashes, which
 * live in the separate `account` collection). This model exists so application
 * code can read users, update profile flags such as `role`/`isActive`, and use
 * `.populate('customerId')` / `.populate('operatorId')`.
 *
 * Better Auth's MongoDB adapter generates ObjectId `_id` values by default and
 * exposes them as strings through its API/JWT `sub`. Existing application refs
 * (customerId, operatorId, userId) are ObjectId refs to this model, so they are
 * binary-compatible and populate seamlessly.
 */
export interface IUser {
  name: string;
  email: string;
  emailVerified: boolean;
  image?: string | null;
  role: UserRole;
  phone?: string | null;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export const userSchema = new Schema<IUser>(
  {
    name: {
      type: String,
      required: [true, 'User name is required'],
      trim: true,
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      trim: true,
      lowercase: true,
    },
    emailVerified: {
      type: Boolean,
      default: false,
    },
    image: {
      type: String,
    },
    role: {
      type: String,
      enum: [...USER_ROLES],
      default: 'CUSTOMER',
    },
    phone: {
      type: String,
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    // Better Auth's default collection name is `user` (singular).
    collection: 'user',
    timestamps: true,
    versionKey: false,
    // Better Auth creates and manages indexes on its own collections (including
    // the unique index on email). Disable Mongoose auto-indexing to avoid
    // duplicate/conflicting index builds on the shared collection.
    autoIndex: false,
    autoCreate: false,
  },
);

export const User: Model<IUser> =
  (models.User as Model<IUser> | undefined) ?? model<IUser>('User', userSchema);

export default User;
