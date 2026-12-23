import mongoose, { type Model } from 'mongoose';

const { Schema, model, models } = mongoose;

export interface IServiceArea {
  name: string;
  city: string;
  description?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export const serviceAreaSchema = new Schema<IServiceArea>(
  {
    name: {
      type: String,
      required: [true, 'Service area name is required'],
      trim: true,
      minlength: [2, 'Service area name must be at least 2 characters long'],
      maxlength: [100, 'Service area name cannot exceed 100 characters'],
    },
    city: {
      type: String,
      required: [true, 'City is required'],
      trim: true,
      maxlength: [100, 'City name cannot exceed 100 characters'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [1000, 'Description cannot exceed 1000 characters'],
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

serviceAreaSchema.index({ city: 1, name: 1 });

export const ServiceArea: Model<IServiceArea> =
  (models.ServiceArea as Model<IServiceArea> | undefined) ??
  model<IServiceArea>('ServiceArea', serviceAreaSchema);

export default ServiceArea;
