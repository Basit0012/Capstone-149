import mongoose from 'mongoose';

export const CERTIFICATE_STATUSES = [
  'VALID',
  'EXPIRING_SOON',
  'EXPIRED',
  'REVOKED',
];

const certificateSchema = new mongoose.Schema(
  {
    certNumber: {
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
    applicationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Application',
      required: true,
      unique: true,
    },
    inspectionId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Inspection',
      required: true,
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    issueDate: {
      type: Date,
      required: true,
    },
    expiryDate: {
      type: Date,
      required: true,
    },
    keyId: {
      type: String,
      required: true,
      default: 'k2',
    },
    qrPayload: {
      type: String,
      required: true,
    },
    pdfUrl: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      required: true,
      enum: CERTIFICATE_STATUSES,
      default: 'VALID',
    },
    remindersSent: {
      day30: { type: Boolean, default: false },
      day15: { type: Boolean, default: false },
      day0: { type: Boolean, default: false },
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    revokedReason: {
      type: String,
      default: '',
    },
    instrumentSnapshot: {
      type: { type: String },
      manufacturer: String,
      model: String,
      serialNumber: String,
      capacity: String,
      accuracyClass: String,
      location: String,
      jurisdiction: String,
    },
    merchantSnapshot: {
      name: String,
      organization: String,
    },
  },
  { timestamps: true }
);

certificateSchema.index({ expiryDate: 1, status: 1 });

export const Certificate = mongoose.model('Certificate', certificateSchema);
