import cron from 'node-cron';
import { Certificate } from '../models/Certificate.js';
import { Instrument } from '../models/Instrument.js';
import { ReminderLog } from '../models/ReminderLog.js';

const DAY_MS = 86400000;

/**
 * Daily expiry sweep (Listing 1 in paper):
 * 1. Marks VALID certificates expiring within 30 days as EXPIRING_SOON.
 * 2. Marks VALID/EXPIRING_SOON certificates past expiry as EXPIRED.
 * 3. Queues deduplicated reminders at 30, 15, and 0 days before expiry.
 */
export async function runExpirySweep(now = new Date()) {
  const soon = new Date(now.getTime() + 30 * DAY_MS);

  const expiringResult = await Certificate.updateMany(
    { expiryDate: { $lte: soon, $gt: now }, status: 'VALID' },
    { $set: { status: 'EXPIRING_SOON' } }
  );

  const expiredResult = await Certificate.updateMany(
    { expiryDate: { $lte: now }, status: { $in: ['VALID', 'EXPIRING_SOON'] } },
    { $set: { status: 'EXPIRED' } }
  );

  // Sync instrument status for expiring/expired certificates
  const expiringCerts = await Certificate.find({ status: 'EXPIRING_SOON' }).select('instrumentId');
  if (expiringCerts.length > 0) {
    await Instrument.updateMany(
      { _id: { $in: expiringCerts.map((c) => c.instrumentId) }, status: 'verified' },
      { $set: { status: 'expiring_soon' } }
    );
  }

  const expiredCerts = await Certificate.find({ status: 'EXPIRED' }).select('instrumentId');
  if (expiredCerts.length > 0) {
    await Instrument.updateMany(
      {
        _id: { $in: expiredCerts.map((c) => c.instrumentId) },
        status: { $in: ['verified', 'expiring_soon'] },
      },
      { $set: { status: 'expired' } }
    );
  }

  // Queue reminders at 30, 15, and 0 days before expiry without duplicating any milestone
  const activeCerts = await Certificate.find({
    status: { $in: ['VALID', 'EXPIRING_SOON', 'EXPIRED'] },
    expiryDate: { $lte: soon },
  });

  let remindersQueued = 0;

  for (const cert of activeCerts) {
    const daysRemaining = Math.ceil((cert.expiryDate.getTime() - now.getTime()) / DAY_MS);

    const milestones = [
      { threshold: 30, flag: 'day30', label: '30 days before expiry' },
      { threshold: 15, flag: 'day15', label: '15 days before expiry' },
      { threshold: 0, flag: 'day0', label: 'on/past expiry date' },
    ];

    for (const m of milestones) {
      if (daysRemaining <= m.threshold && !cert.remindersSent?.[m.flag]) {
        try {
          await ReminderLog.create({
            certificateId: cert._id,
            certNumber: cert.certNumber,
            ownerId: cert.ownerId,
            milestoneDays: m.threshold,
            message:
              m.threshold === 0
                ? `Certificate ${cert.certNumber} has expired. Submit a renewal verification immediately.`
                : `Renewal notice (${m.label}): Certificate ${cert.certNumber} expires on ${cert.expiryDate.toISOString().slice(0, 10)}.`,
            sentAt: now,
          });
          cert.remindersSent[m.flag] = true;
          remindersQueued += 1;
        } catch (err) {
          // Ignore duplicate key error (E11000) if already logged
          if (err.code !== 11000) throw err;
        }
      }
    }

    if (cert.isModified('remindersSent')) {
      await cert.save();
    }
  }

  return {
    ranAt: now.toISOString(),
    markedExpiringSoon: expiringResult.modifiedCount ?? 0,
    markedExpired: expiredResult.modifiedCount ?? 0,
    remindersQueued,
  };
}

let scheduledTask = null;

export function startExpiryCron() {
  if (scheduledTask) return scheduledTask;
  // Daily at midnight (00:00)
  scheduledTask = cron.schedule('0 0 * * *', async () => {
    try {
      await runExpirySweep();
    } catch (err) {
      console.error('[ExpiryCron] Sweep failed:', err);
    }
  });
  return scheduledTask;
}

export function stopExpiryCron() {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}
