import { Application } from '../models/Application.js';
import { Certificate } from '../models/Certificate.js';
import { Instrument } from '../models/Instrument.js';
import { Inspection } from '../models/Inspection.js';
import { User } from '../models/User.js';
import { issueCertificateForApplication } from '../services/certificateService.js';

function generateAppNumber() {
  const year = new Date().getFullYear();
  const rand = Math.floor(10000 + Math.random() * 90000);
  return `APP-${year}-${rand}`;
}

export async function createApplication(req, res, next) {
  try {
    const { instrumentId, verificationType, applicantNotes } = req.body;
    if (!instrumentId) {
      return res.status(400).json({ error: 'instrumentId is required' });
    }

    // BOLA check: merchant can only apply for their own instrument
    const instrument = await Instrument.findOne({
      _id: instrumentId,
      ownerId: req.user.id,
    });
    if (!instrument) {
      return res.status(404).json({ error: 'Instrument not found for this merchant' });
    }

    const activeApp = await Application.findOne({
      instrumentId: instrument._id,
      status: { $in: ['submitted', 'assigned', 'inspected'] },
    });
    if (activeApp) {
      return res.status(409).json({
        error: `An active application (${activeApp.appNumber}) is already in progress for this instrument`,
      });
    }

    const application = await Application.create({
      appNumber: generateAppNumber(),
      instrumentId: instrument._id,
      applicantId: req.user.id,
      verificationType: verificationType || 'initial',
      jurisdiction: instrument.jurisdiction,
      status: 'submitted',
      applicantNotes: applicantNotes || '',
    });

    instrument.status = 'pending_verification';
    await instrument.save();

    const populated = await Application.findById(application._id)
      .populate('instrumentId')
      .populate('applicantId', 'name email phone organization');

    return res.status(201).json({ application: populated });
  } catch (err) {
    next(err);
  }
}

export async function listApplications(req, res, next) {
  try {
    const filter = {};
    if (req.user.role === 'merchant') {
      filter.applicantId = req.user.id;
    } else if (req.user.role === 'officer' || req.user.role === 'lab') {
      filter.assignedOfficer = req.user.id;
    } else if (req.user.role === 'admin') {
      if (req.query.jurisdiction) filter.jurisdiction = req.query.jurisdiction;
      if (req.query.status) filter.status = req.query.status;
    }

    const applications = await Application.find(filter)
      .populate('instrumentId')
      .populate('applicantId', 'name email phone jurisdiction organization')
      .populate('assignedOfficer', 'name email role jurisdiction organization')
      .sort({ createdAt: -1 })
      .lean();

    const appIds = applications.map((a) => a._id);
    const inspections = await Inspection.find({ applicationId: { $in: appIds } }).lean();
    const inspectionByAppId = new Map(
      inspections.map((ins) => [ins.applicationId.toString(), ins])
    );

    const enriched = applications.map((app) => ({
      ...app,
      inspection: inspectionByAppId.get(app._id.toString()) || null,
    }));

    return res.json({ applications: enriched });
  } catch (err) {
    next(err);
  }
}

export async function assignOfficer(req, res, next) {
  try {
    const { officerId } = req.body;
    if (!officerId) {
      return res.status(400).json({ error: 'officerId is required' });
    }

    const application = await Application.findById(req.params.id);
    if (!application) {
      return res.status(404).json({ error: 'Application not found' });
    }

    if (application.status !== 'submitted') {
      return res.status(409).json({
        error: `Cannot assign application in '${application.status}' status. Must be 'submitted'.`,
      });
    }

    const assignee = await User.findById(officerId);
    if (!assignee || !['officer', 'lab'].includes(assignee.role)) {
      return res.status(400).json({ error: 'Assignee must be a valid officer or laboratory user' });
    }

    application.assignedOfficer = assignee._id;
    application.assignedAt = new Date();
    application.status = 'assigned';
    await application.save();

    const populated = await Application.findById(application._id)
      .populate('instrumentId')
      .populate('applicantId', 'name email phone organization')
      .populate('assignedOfficer', 'name email role jurisdiction organization');

    return res.json({ application: populated });
  } catch (err) {
    next(err);
  }
}

export async function decideApplication(req, res, next) {
  try {
    const { decision, notes, validityDays } = req.body;
    if (!['approved', 'rejected'].includes(decision)) {
      return res.status(400).json({ error: "decision must be 'approved' or 'rejected'" });
    }

    const application = await Application.findById(req.params.id);
    if (!application) {
      return res.status(404).json({ error: 'Application not found' });
    }

    // Object-level guard for officers: can only verify applications assigned to them
    if (
      req.user.role === 'officer' &&
      application.assignedOfficer?.toString() !== req.user.id
    ) {
      return res.status(403).json({
        error: 'Access denied: you may only verify applications assigned to you',
      });
    }

    // State machine enforcement: cannot jump from submitted or assigned to approved/rejected
    if (application.status !== 'inspected') {
      return res.status(409).json({
        error: `State machine violation: cannot transition from '${application.status}' to '${decision}'. Inspection must be completed first.`,
      });
    }

    const inspection = await Inspection.findOne({ applicationId: application._id });
    if (!inspection) {
      return res.status(409).json({
        error: 'State machine violation: no inspection record exists for this application',
      });
    }

    if (decision === 'approved' && inspection.result !== 'PASS') {
      return res.status(409).json({
        error: 'Cannot approve an application whose inspection result is FAIL',
      });
    }

    application.status = decision;
    if (decision === 'rejected') {
      application.rejectionNotes =
        notes || inspection.observations?.notes || 'Failed metrology inspection';
      await application.save();
      await Instrument.findByIdAndUpdate(application.instrumentId, { status: 'rejected' });
      return res.json({ application, certificate: null });
    }

    await application.save();
    const issued = await issueCertificateForApplication(application._id, {
      validityDays: Number(validityDays) || 365,
    });

    const certificate = await Certificate.findById(issued._id)
      .populate('instrumentId')
      .populate('ownerId', 'name email phone organization jurisdiction')
      .lean();

    return res.json({ application, certificate });
  } catch (err) {
    next(err);
  }
}
