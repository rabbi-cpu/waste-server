import mongoose, { type Model } from 'mongoose';

const { Schema, model, models } = mongoose;

export interface IWasteCategory {
  name: string;
  description?: string;
  image: string;
  examples: string[];
  pricePerKg: number;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export const wasteCategorySchema = new Schema<IWasteCategory>(
  {
    name: {
      type: String,
      required: [true, 'Category name is required'],
      unique: true,
      trim: true,
      minlength: [2, 'Category name must be at least 2 characters long'],
      maxlength: [100, 'Category name cannot exceed 100 characters'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [1000, 'Description cannot exceed 1000 characters'],
    },
    image: {
      type: String,
      required: [true, 'Category image is required'],
      trim: true,
    },
    examples: {
      type: [String],
      default: [],
    },
    pricePerKg: {
      type: Number,
      required: [true, 'Price per kg is required'],
      min: [0, 'Price per kg cannot be negative'],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  },
);

export const WasteCategory: Model<IWasteCategory> =
  (models.WasteCategory as Model<IWasteCategory> | undefined) ??
  model<IWasteCategory>('WasteCategory', wasteCategorySchema);

export default WasteCategory;
