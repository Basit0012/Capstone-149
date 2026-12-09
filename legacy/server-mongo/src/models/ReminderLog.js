import mongoose from 'mongoose';

const reminderLogSchema = new mongoose.Schema(
  {
    certificateId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Certificate',
      required: true,
      index: true,
    },
    certNumber: {
      type: String,
      required: true,
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    milestoneDays: {
      type: Number,
      enum: [30, 15, 0],
      required: true,
    },
    message: {
      type: String,
      required: true,
    },
    sentAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

reminderLogSchema.index({ certificateId: 1, milestoneDays: 1 }, { unique: true });

export const ReminderLog = mongoose.model('ReminderLog', reminderLogSchema);
