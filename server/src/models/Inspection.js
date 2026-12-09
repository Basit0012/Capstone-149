import mongoose from 'mongoose';

export const INSPECTION_RESULTS = ['PASS', 'FAIL'];

const photoSchema = new mongoose.Schema(
  {
    filename: { type: String, required: true },
    dataUrl: { type: String, required: true },
    caption: { type: String, default: '' },
    capturedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const inspectionSchema = new mongoose.Schema(
  {
    applicationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Application',
      required: true,
      unique: true, // Enforces 1:1 link between application and inspection
    },
    officerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    observations: {
      zeroError: { type: String, required: true, trim: true },
      repeatability: { type: String, required: true, trim: true },
      eccentricLoading: { type: String, default: 'N/A', trim: true },
      mpeLimit: { type: String, required: true, trim: true },
      measuredError: { type: String, required: true, trim: true },
      referenceMassesUsed: { type: String, default: 'Standard Calibrated Weights', trim: true },
      sealNumber: { type: String, default: '', trim: true },
      notes: { type: String, default: '', trim: true },
    },
    result: {
      type: String,
      required: true,
      enum: INSPECTION_RESULTS,
    },
    photos: {
      type: [photoSchema],
      validate: {
        validator: (arr) => Array.isArray(arr) && arr.length >= 1,
        message: 'At least one inspection photograph is mandatory',
      },
    },
    inspectionDate: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  { timestamps: true }
);

export const Inspection = mongoose.model('Inspection', inspectionSchema);
