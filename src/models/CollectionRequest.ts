import mongoose, { type Model, type Types } from 'mongoose';

const { Schema, model, models } = mongoose;

export const PROCESSING_STATUSES = ['PENDING', 'PROCESSED'] as const;
export type ProcessingStatus = (typeof PROCESSING_STATUSES)[number];

export const REQUEST_STATUSES = [
  'REQUESTED',
  'APPROVED',
  'REJECTED',
  'SCHEDULED',
  'COLLECTED',
  'AWAITING_PAYMENT',
  'PAID',
  'COMPLETED',
  'CANCELLED',
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const PAYMENT_STATUSES = ['UNPAID', 'PENDING', 'PAID', 'FAILED'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export interface ICollectionRequestItem {
  categoryId: Types.ObjectId;
  categoryName: string;
  unitPrice: number;
  estimatedWeight: number;
  actualWeight?: number;
  description?: string;
  wasteImage?: string;
  recyclableWeight?: number;
  nonRecyclableWeight?: number;
  recyclingCenter?: string;
  processingNotes?: string;
  processingStatus: ProcessingStatus;
}

export interface ICollectionRequest {
  requestNumber: string;
  customerId: Types.ObjectId;
  operatorId?: Types.ObjectId;
  items: ICollectionRequestItem[];
  pickupAddress: string;
  areaId: Types.ObjectId;
  preferredDate: Date;
  preferredTimeSlot: string;
  confirmedDate?: Date;
  confirmedTimeSlot?: string;
  instructions?: string;
  collectionProofImage?: string;
  collectionNotes?: string;
  collectedAt?: Date;
  estimatedFee: number;
  finalFee?: number;
  requestStatus: RequestStatus;
  paymentStatus: PaymentStatus;
  rejectionReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

export const collectionRequestItemSchema = new Schema<ICollectionRequestItem>(
  {
    categoryId: {
      type: Schema.Types.ObjectId,
      ref: 'WasteCategory',
      required: [true, 'Waste category is required'],
    },
    categoryName: {
      type: String,
      required: [true, 'Category name is required'],
      trim: true,
      maxlength: [100, 'Category name cannot exceed 100 characters'],
    },
    // Snapshot of WasteCategory.pricePerKg at the time the request is created.
    unitPrice: {
      type: Number,
      required: [true, 'Unit price is required'],
      min: [0, 'Unit price cannot be negative'],
    },
    estimatedWeight: {
      type: Number,
      required: [true, 'Estimated weight is required'],
      min: [0, 'Estimated weight cannot be negative'],
    },
    actualWeight: {
      type: Number,
      min: [0, 'Actual weight cannot be negative'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [1000, 'Item description cannot exceed 1000 characters'],
    },
    wasteImage: {
      type: String,
      trim: true,
    },
    recyclableWeight: {
      type: Number,
      min: [0, 'Recyclable weight cannot be negative'],
    },
    nonRecyclableWeight: {
      type: Number,
      min: [0, 'Non-recyclable weight cannot be negative'],
    },
    recyclingCenter: {
      type: String,
      trim: true,
      maxlength: [200, 'Recycling center cannot exceed 200 characters'],
    },
    processingNotes: {
      type: String,
      trim: true,
      maxlength: [2000, 'Processing notes cannot exceed 2000 characters'],
    },
    processingStatus: {
      type: String,
      enum: [...PROCESSING_STATUSES],
      default: 'PENDING',
    },
  },
  {
    _id: false,
  },
);

export const collectionRequestSchema = new Schema<ICollectionRequest>(
  {
    requestNumber: {
      type: String,
      required: [true, 'Request number is required'],
      unique: true,
      trim: true,
      uppercase: true,
    },
    customerId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Customer is required'],
    },
    operatorId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
    },
    items: {
      type: [collectionRequestItemSchema],
      required: [true, 'At least one waste item is required'],
      validate: {
        validator: (items: ICollectionRequestItem[]): boolean => items.length > 0,
        message: 'At least one waste item is required',
      },
    },
    pickupAddress: {
      type: String,
      required: [true, 'Pickup address is required'],
      trim: true,
      maxlength: [500, 'Pickup address cannot exceed 500 characters'],
    },
    areaId: {
      type: Schema.Types.ObjectId,
      ref: 'ServiceArea',
      required: [true, 'Service area is required'],
    },
    preferredDate: {
      type: Date,
      required: [true, 'Preferred pickup date is required'],
    },
    preferredTimeSlot: {
      type: String,
      required: [true, 'Preferred pickup time slot is required'],
      trim: true,
      maxlength: [100, 'Preferred time slot cannot exceed 100 characters'],
    },
    confirmedDate: {
      type: Date,
    },
    confirmedTimeSlot: {
      type: String,
      trim: true,
      maxlength: [100, 'Confirmed time slot cannot exceed 100 characters'],
    },
    instructions: {
      type: String,
      trim: true,
      maxlength: [1000, 'Instructions cannot exceed 1000 characters'],
    },
    collectionProofImage: {
      type: String,
      trim: true,
    },
    collectionNotes: {
      type: String,
      trim: true,
      maxlength: [2000, 'Collection notes cannot exceed 2000 characters'],
    },
    collectedAt: {
      type: Date,
    },
    estimatedFee: {
      type: Number,
      required: [true, 'Estimated fee is required'],
      min: [0, 'Estimated fee cannot be negative'],
    },
    finalFee: {
      type: Number,
      min: [0, 'Final fee cannot be negative'],
    },
    requestStatus: {
      type: String,
      enum: [...REQUEST_STATUSES],
      default: 'REQUESTED',
    },
    // Payment lifecycle is tracked independently of the request workflow.
    paymentStatus: {
      type: String,
      enum: [...PAYMENT_STATUSES],
      default: 'UNPAID',
    },
    rejectionReason: {
      type: String,
      trim: true,
      maxlength: [1000, 'Rejection reason cannot exceed 1000 characters'],
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

collectionRequestSchema.index({ customerId: 1, createdAt: -1 });
collectionRequestSchema.index({ operatorId: 1, requestStatus: 1, createdAt: -1 });
collectionRequestSchema.index({ areaId: 1, preferredDate: 1 });
collectionRequestSchema.index({ requestStatus: 1, paymentStatus: 1, createdAt: -1 });

export const CollectionRequest: Model<ICollectionRequest> =
  (models.CollectionRequest as Model<ICollectionRequest> | undefined) ??
  model<ICollectionRequest>('CollectionRequest', collectionRequestSchema);

export default CollectionRequest;
