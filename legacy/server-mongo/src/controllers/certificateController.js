import { Certificate } from '../models/Certificate.js';
import { Instrument } from '../models/Instrument.js';
import { Inspection } from '../models/Inspection.js';
import { Application } from '../models/Application.js';
import { User } from '../models/User.js';
import {
  buildCertificatePdfBuffer,
  issueCertificateForApplication,
} from '../services/certificateService.js';

export async function listCertificates(req, res, next) {
  try {
    const filter = {};
    if (req.user.role === 'merchant') {
      filter.ownerId = req.user.id;
    } else if (req.user.role === 'officer' || req.user.role === 'lab') {
      const inspectedApps = await Application.find({
        assignedOfficer: req.user.id,
      }).select('_id');
      filter.applicationId = { $in: inspectedApps.map((a) => a._id) };
    } else if (req.query.status) {
      filter.status = req.query.status;
    }

    const certificates = await Certificate.find(filter)
      .populate('instrumentId')
      .populate('ownerId', 'name email phone organization jurisdiction')
      .sort({ issueDate: -1 })
      .lean();

    return res.json({ certificates });
  } catch (err) {
    next(err);
  }
}

export async function issueCertificate(req, res, next) {
  try {
    const { validityDays } = req.body || {};
    const certificate = await issueCertificateForApplication(req.params.applicationId, {
      validityDays: Number(validityDays) || 365,
    });
    return res.status(201).json({ certificate });
  } catch (err) {
    next(err);
  }
}

export async function downloadCertificatePdf(req, res, next) {
  try {
    const certificate = await Certificate.findOne({
      certNumber: req.params.certNumber,
    }).lean();

    if (!certificate) {
      return res.status(404).json({ error: 'Certificate not found' });
    }

    if (
      req.user.role === 'merchant' &&
      certificate.ownerId.toString() !== req.user.id
    ) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const [instrument, owner, inspection] = await Promise.all([
      Instrument.findById(certificate.instrumentId).lean(),
      User.findById(certificate.ownerId).select('name phone email organization').lean(),
      Inspection.findById(certificate.inspectionId).lean(),
    ]);

    const officer = inspection
      ? await User.findById(inspection.officerId).select('name role organization').lean()
      : null;

    const start = performance.now();
    const pdfBuffer = await buildCertificatePdfBuffer({
      certificate,
      instrument,
      owner,
      officer,
      inspection,
      verifyFullUrl: certificate.qrPayload,
    });
    const elapsedMs = Math.round((performance.now() - start) * 100) / 100;

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${certificate.certNumber}.pdf"`
    );
    res.setHeader('X-Build-Time-Ms', String(elapsedMs));
    return res.send(pdfBuffer);
  } catch (err) {
    next(err);
  }
}

export async function revokeCertificate(req, res, next) {
  try {
    const { reason } = req.body || {};
    const certificate = await Certificate.findOne({
      certNumber: req.params.certNumber,
    });

    if (!certificate) {
      return res.status(404).json({ error: 'Certificate not found' });
    }

    if (certificate.status === 'REVOKED') {
      return res.status(409).json({ error: 'Certificate is already revoked' });
    }

    certificate.status = 'REVOKED';
    certificate.revokedAt = new Date();
    certificate.revokedReason = reason || 'Revoked by Legal Metrology Administrator';
    await certificate.save();

    await Instrument.findByIdAndUpdate(certificate.instrumentId, {
      status: 'revoked',
    });

    return res.json({ certificate });
  } catch (err) {
    next(err);
  }
}
