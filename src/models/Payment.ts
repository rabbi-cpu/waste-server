import mongoose, { type Model, type Types } from 'mongoose';

const { Schema, model, models } = mongoose;

export const PAYMENT_RECORD_STATUSES = ['PENDING', 'PAID', 'FAILED'] as const;
export type PaymentRecordStatus = (typeof PAYMENT_RECORD_STATUSES)[number];

export interface IPayment {
  requestId: Types.ObjectId;
  customerId: Types.ObjectId;
  transactionId: string;
  amount: number;
  method: string;
  status: PaymentRecordStatus;
  gatewayResponse?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
}

export const paymentSchema = new Schema<IPayment>(
  {
    requestId: {
      type: Schema.Types.ObjectId,
      ref: 'CollectionRequest',
      required: [true, 'Collection request is required'],
    },
    customerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Customer is required'],
    },
    transactionId: {
      type: String,
      required: [true, 'Transaction ID is required'],
      unique: true,
      trim: true,
    },
    amount: {
      type: Number,
      required: [true, 'Payment amount is required'],
      min: [0, 'Payment amount cannot be negative'],
    },
    method: {
      type: String,
      required: [true, 'Payment method is required'],
      trim: true,
      maxlength: [50, 'Payment method cannot exceed 50 characters'],
    },
    status: {
      type: String,
      enum: [...PAYMENT_RECORD_STATUSES],
      default: 'PENDING',
    },
    gatewayResponse: {
      type: Schema.Types.Mixed,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

paymentSchema.index({ customerId: 1, createdAt: -1 });
paymentSchema.index({ requestId: 1, createdAt: -1 });
paymentSchema.index({ status: 1 });

export const Payment: Model<IPayment> =
  (models.Payment as Model<IPayment> | undefined) ?? model<IPayment>('Payment', paymentSchema);

export default Payment;
