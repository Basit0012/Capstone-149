import mongoose from 'mongoose';

export const INSTRUMENT_TYPES = [
  'weighing_scale',
  'fuel_dispenser',
  'weighbridge',
  'bench_balance',
  'flow_meter',
  'other',
];

export const INSTRUMENT_STATUSES = [
  'registered',
  'pending_verification',
  'verified',
  'expiring_soon',
  'expired',
  'rejected',
  'revoked',
];

const instrumentSchema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    type: {
      type: String,
      required: true,
      enum: INSTRUMENT_TYPES,
    },
    manufacturer: {
      type: String,
      required: true,
      trim: true,
    },
    model: {
      type: String,
      required: true,
      trim: true,
    },
    serialNumber: {
      type: String,
      required: true,
      trim: true,
      unique: true,
    },
    capacity: {
      type: String,
      required: true,
      trim: true,
    },
    accuracyClass: {
      type: String,
      trim: true,
      default: 'Class III',
    },
    location: {
      type: String,
      required: true,
      trim: true,
    },
    jurisdiction: {
      type: String,
      required: true,
      trim: true,
      default: 'Jalandhar-Central',
    },
    calibrationParams: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    status: {
      type: String,
      required: true,
      enum: INSTRUMENT_STATUSES,
      default: 'registered',
    },
  },
  { timestamps: true }
);

export const Instrument = mongoose.model('Instrument', instrumentSchema);
