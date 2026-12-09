import bcrypt from 'bcryptjs';
import { config } from '../config/env.js';
import { Application } from '../models/Application.js';
import { Certificate } from '../models/Certificate.js';
import { Instrument } from '../models/Instrument.js';
import { ReminderLog } from '../models/ReminderLog.js';
import { User, USER_ROLES } from '../models/User.js';
import { runExpirySweep } from '../services/expiryService.js';

export async function getAdminOverview(req, res, next) {
  try {
    const jurisdictionFilter = req.query.jurisdiction
      ? { jurisdiction: req.query.jurisdiction }
      : {};

    const [
      totalInstruments,
      totalApplications,
      appStatusCounts,
      certStatusCounts,
      officers,
      activeAssignments,
      recentReminders,
    ] = await Promise.all([
      Instrument.countDocuments(jurisdictionFilter),
      Application.countDocuments(jurisdictionFilter),
      Application.aggregate([
        { $match: jurisdictionFilter },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      Certificate.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      User.find({ role: { $in: ['officer', 'lab'] }, ...jurisdictionFilter })
        .select('name email role jurisdiction organization phone')
        .lean(),
      Application.aggregate([
        { $match: { assignedOfficer: { $ne: null }, status: { $in: ['assigned', 'inspected'] } } },
        { $group: { _id: '$assignedOfficer', activeCount: { $sum: 1 } } },
      ]),
      ReminderLog.find().sort({ sentAt: -1 }).limit(20).lean(),
    ]);

    const workloadMap = new Map(
      activeAssignments.map((w) => [w._id.toString(), w.activeCount])
    );

    const officerWorkload = officers.map((off) => ({
      ...off,
      activeWorkload: workloadMap.get(off._id.toString()) || 0,
    }));

    const byAppStatus = Object.fromEntries(
      appStatusCounts.map((s) => [s._id, s.count])
    );
    const byCertStatus = Object.fromEntries(
      certStatusCounts.map((s) => [s._id, s.count])
    );

    return res.json({
      totals: {
        instruments: totalInstruments,
        applications: totalApplications,
        overdueOrExpired: byCertStatus.EXPIRED || 0,
        expiringSoon: byCertStatus.EXPIRING_SOON || 0,
        validCertificates: byCertStatus.VALID || 0,
        revokedCertificates: byCertStatus.REVOKED || 0,
      },
      applicationsByStatus: byAppStatus,
      certificatesByStatus: byCertStatus,
      officerWorkload,
      recentReminders,
    });
  } catch (err) {
    next(err);
  }
}

export async function listOfficersAndLabs(req, res, next) {
  try {
    const filter = { role: { $in: ['officer', 'lab'] } };
    if (req.query.jurisdiction) {
      filter.jurisdiction = req.query.jurisdiction;
    }

    const staff = await User.find(filter)
      .select('name email role jurisdiction organization phone')
      .lean();

    const activeCounts = await Application.aggregate([
      { $match: { assignedOfficer: { $ne: null }, status: { $in: ['assigned', 'inspected'] } } },
      { $group: { _id: '$assignedOfficer', count: { $sum: 1 } } },
    ]);
    const countMap = new Map(activeCounts.map((c) => [c._id.toString(), c.count]));

    const result = staff.map((u) => ({
      ...u,
      activeWorkload: countMap.get(u._id.toString()) || 0,
    }));

    return res.json({ officers: result });
  } catch (err) {
    next(err);
  }
}

export async function createStaffUser(req, res, next) {
  try {
    const { name, email, password, role, phone, jurisdiction, organization } = req.body;
    if (!name || !email || !password || !role || !phone) {
      return res.status(400).json({ error: 'name, email, password, role, and phone are required' });
    }
    if (!USER_ROLES.includes(role)) {
      return res.status(400).json({ error: 'Invalid role' });
    }
    const passwordHash = await bcrypt.hash(password, config.bcryptCost);
    const user = await User.create({
      name,
      email: email.toLowerCase().trim(),
      passwordHash,
      role,
      phone,
      jurisdiction: jurisdiction || 'Jalandhar-Central',
      organization: organization || '',
    });

    return res.status(201).json({
      user: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
        phone: user.phone,
        jurisdiction: user.jurisdiction,
        organization: user.organization,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function triggerExpirySweep(req, res, next) {
  try {
    const summary = await runExpirySweep(new Date());
    return res.json({ summary });
  } catch (err) {
    next(err);
  }
}

export async function listReminders(req, res, next) {
  try {
    const filter = req.user.role === 'merchant' ? { ownerId: req.user.id } : {};
    const reminders = await ReminderLog.find(filter).sort({ sentAt: -1 }).limit(50).lean();
    return res.json({ reminders });
  } catch (err) {
    next(err);
  }
}
