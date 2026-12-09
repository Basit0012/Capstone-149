import mongoose from 'mongoose';

export const APPLICATION_STATUSES = [
  'submitted',
  'assigned',
  'inspected',
  'approved',
  'rejected',
];

export const VERIFICATION_TYPES = [
  'initial',
  'periodic',
  'reverification',
  'repair',
  'lab_calibration',
];

const applicationSchema = new mongoose.Schema(
  {
    appNumber: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    instrumentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Instrument',
      required: true,
      index: true,
    },
    applicantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    verificationType: {
      type: String,
      required: true,
      enum: VERIFICATION_TYPES,
      default: 'initial',
    },
    jurisdiction: {
      type: String,
      required: true,
      trim: true,
    },
    assignedOfficer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    assignedAt: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      required: true,
      enum: APPLICATION_STATUSES,
      default: 'submitted',
    },
    applicantNotes: {
      type: String,
      trim: true,
      default: '',
    },
    rejectionNotes: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { timestamps: true }
);

applicationSchema.index({ jurisdiction: 1, status: 1 });

export const Application = mongoose.model('Application', applicationSchema);
