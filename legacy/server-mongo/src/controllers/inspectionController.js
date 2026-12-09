import { Application } from '../models/Application.js';
import { Inspection } from '../models/Inspection.js';

export async function submitInspection(req, res, next) {
  try {
    const { applicationId, observations, result, photos } = req.body;

    if (!applicationId || !observations || !result) {
      return res.status(400).json({
        error: 'applicationId, observations, and result (PASS/FAIL) are required',
      });
    }

    if (!Array.isArray(photos) || photos.length === 0) {
      return res.status(400).json({
        error: 'At least one timestamped inspection photograph is mandatory',
      });
    }

    const application = await Application.findById(applicationId);
    if (!application) {
      return res.status(404).json({ error: 'Application not found' });
    }

    if (application.status !== 'assigned') {
      return res.status(409).json({
        error: `Cannot inspect application in '${application.status}' status. Must be 'assigned'.`,
      });
    }

    if (
      !application.assignedOfficer ||
      application.assignedOfficer.toString() !== req.user.id
    ) {
      return res.status(403).json({
        error: 'Access denied: application is assigned to a different officer/laboratory',
      });
    }

    const normalizedPhotos = photos.map((p, idx) => ({
      filename: p.filename || `inspection-photo-${idx + 1}.jpg`,
      dataUrl: p.dataUrl,
      caption: p.caption || '',
      capturedAt: p.capturedAt ? new Date(p.capturedAt) : new Date(),
    }));

    const inspection = await Inspection.create({
      applicationId: application._id,
      officerId: req.user.id,
      observations,
      result,
      photos: normalizedPhotos,
      inspectionDate: new Date(),
    });

    application.status = 'inspected';
    await application.save();

    return res.status(201).json({ inspection, application });
  } catch (err) {
    next(err);
  }
}

export async function getInspectionByApplication(req, res, next) {
  try {
    const application = await Application.findById(req.params.applicationId).lean();
    if (!application) {
      return res.status(404).json({ error: 'Application not found' });
    }

    if (
      req.user.role === 'merchant' &&
      application.applicantId.toString() !== req.user.id
    ) {
      return res.status(403).json({ error: 'Access denied' });
    }

    if (
      ['officer', 'lab'].includes(req.user.role) &&
      application.assignedOfficer?.toString() !== req.user.id
    ) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const inspection = await Inspection.findOne({ applicationId: application._id })
      .populate('officerId', 'name email role organization')
      .lean();

    if (!inspection) {
      return res.status(404).json({ error: 'Inspection record not found' });
    }

    return res.json({ inspection });
  } catch (err) {
    next(err);
  }
}
