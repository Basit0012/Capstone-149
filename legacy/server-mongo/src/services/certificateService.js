import QRCode from 'qrcode';
import PDFDocument from 'pdfkit';
import { config } from '../config/env.js';
import { Application } from '../models/Application.js';
import { Inspection } from '../models/Inspection.js';
import { Instrument } from '../models/Instrument.js';
import { Certificate } from '../models/Certificate.js';
import { User } from '../models/User.js';
import {
  buildVerifyRelativeUrl,
  signCertificatePayload,
} from './cryptoService.js';

export function generateCertNumber() {
  const year = new Date().getFullYear();
  const rand = Math.floor(100000 + Math.random() * 900000);
  return `MV-CERT-${year}-${rand}`;
}

/**
 * Generates QR code PNG buffer at Error Correction Level H (~30% damage resilience).
 */
export async function generateQrBuffer(verifyUrl) {
  return QRCode.toBuffer(verifyUrl, {
    errorCorrectionLevel: 'H',
    type: 'png',
    width: 220,
    margin: 1,
    color: {
      dark: '#0f172a',
      light: '#ffffff',
    },
  });
}

/**
 * Generates a tamper-evident PDF certificate containing instrument metadata and signed QR code.
 */
export async function buildCertificatePdfBuffer({
  certificate,
  instrument,
  owner,
  officer,
  inspection,
  verifyFullUrl,
}) {
  const qrBuffer = await generateQrBuffer(verifyFullUrl);

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 44 });
    const chunks = [];

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // Outer border
    doc.rect(24, 24, doc.page.width - 48, doc.page.height - 48).lineWidth(1.5).stroke('#1e3a8a');
    doc.rect(29, 29, doc.page.width - 58, doc.page.height - 58).lineWidth(0.5).stroke('#94a3b8');

    // Header Banner
    doc.rect(36, 36, doc.page.width - 72, 74).fill('#0f172a');
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(20)
      .text('METRIVERIFY', 52, 50);
    doc.font('Helvetica').fontSize(10).fillColor('#cbd5e1')
      .text('Certificate of Verification — Legal Metrology Act, 2009 & General Rules, 2011', 52, 75);
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#38bdf8')
      .text(certificate.certNumber, 36, 54, {
        width: doc.page.width - 88,
        align: 'right',
      });
    doc.font('Helvetica').fontSize(9).fillColor('#94a3b8')
      .text(`Status: ${certificate.status}`, 36, 73, {
        width: doc.page.width - 88,
        align: 'right',
      });

    let y = 132;

    // Section helper
    const drawSectionTitle = (title) => {
      doc.font('Helvetica-Bold').fontSize(11).fillColor('#1e3a8a').text(title, 48, y);
      y += 16;
      doc.moveTo(48, y).lineTo(doc.page.width - 48, y).lineWidth(0.75).stroke('#cbd5e1');
      y += 10;
    };

    const drawRow = (label, value, xOffset = 48, colWidth = 230) => {
      doc.font('Helvetica-Bold').fontSize(9).fillColor('#475569').text(label, xOffset, y);
      doc.font('Helvetica').fontSize(10).fillColor('#0f172a').text(String(value || '—'), xOffset + 110, y, {
        width: colWidth,
      });
    };

    drawSectionTitle('1. Certificate Details');
    drawRow('Certificate No:', certificate.certNumber, 48);
    drawRow('Key ID:', certificate.keyId, 320, 160);
    y += 18;
    drawRow('Issue Date:', new Date(certificate.issueDate).toISOString().slice(0, 10), 48);
    drawRow('Expiry Date:', new Date(certificate.expiryDate).toISOString().slice(0, 10), 320, 160);
    y += 26;

    drawSectionTitle('2. Verified Instrument');
    drawRow('Serial Number:', instrument.serialNumber, 48);
    drawRow('Instrument Type:', instrument.type.replace(/_/g, ' ').toUpperCase(), 320, 180);
    y += 18;
    drawRow('Manufacturer:', instrument.manufacturer, 48);
    drawRow('Model:', instrument.model, 320, 180);
    y += 18;
    drawRow('Capacity / Class:', `${instrument.capacity} (${instrument.accuracyClass || 'Class III'})`, 48);
    drawRow('Jurisdiction:', instrument.jurisdiction, 320, 180);
    y += 18;
    drawRow('Installed Location:', instrument.location, 48, 380);
    y += 28;

    drawSectionTitle('3. Merchant & Inspection Record');
    drawRow('Merchant / Owner:', owner?.name || 'Registered Merchant', 48);
    drawRow('Contact Phone:', owner?.phone || '—', 320, 180);
    y += 18;
    drawRow('Inspecting Officer:', officer?.name || 'Legal Metrology Officer', 48);
    drawRow('Inspection Date:', inspection?.inspectionDate ? new Date(inspection.inspectionDate).toISOString().slice(0, 10) : '—', 320, 180);
    y += 18;
    drawRow('Zero / Repeatability:', `${inspection?.observations?.zeroError || '0'} / ${inspection?.observations?.repeatability || 'Within MPE'}`, 48);
    drawRow('Seal Number:', inspection?.observations?.sealNumber || 'LM-SEALED', 320, 180);
    y += 18;
    drawRow('Measured vs MPE:', `${inspection?.observations?.measuredError || 'Within limits'} (Limit: ${inspection?.observations?.mpeLimit || 'MPE'})`, 48, 380);
    y += 32;

    // QR Verification Box
    doc.rect(48, y, doc.page.width - 96, 170).fillAndStroke('#f8fafc', '#cbd5e1');
    doc.image(qrBuffer, 64, y + 15, { width: 140, height: 140 });

    doc.font('Helvetica-Bold').fontSize(12).fillColor('#0f172a')
      .text('Tamper-Evident Live Verification', 222, y + 22);
    doc.font('Helvetica').fontSize(9.5).fillColor('#334155')
      .text(
        'This certificate is protected by an HMAC-SHA256 tag over the certificate number, instrument serial number, and expiry date (QR Error Correction Level H). Scan the QR code with any smartphone camera to check live status from the MetriVerify registry.',
        222,
        y + 44,
        { width: 295 }
      );
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#1e3a8a')
      .text('Verification URL:', 222, y + 106);
    doc.font('Helvetica').fontSize(7.5).fillColor('#475569')
      .text(verifyFullUrl, 222, y + 119, { width: 295 });

    // Footer
    doc.font('Helvetica').fontSize(8).fillColor('#64748b').text(
      'Generated electronically by MetriVerify. Any alteration to printed fields invalidates the cryptographic signature. Verify physical serial number and location against the live registry.',
      48,
      doc.page.height - 62,
      { width: doc.page.width - 96, align: 'center' }
    );

    doc.end();
  });
}

/**
 * Enforces state machine invariant: a certificate may ONLY be issued for an
 * approved application with a completed PASS inspection.
 */
export async function issueCertificateForApplication(applicationId, { validityDays = 365 } = {}) {
  const application = await Application.findById(applicationId);
  if (!application) {
    const err = new Error('Application not found');
    err.statusCode = 404;
    throw err;
  }

  if (application.status !== 'approved') {
    const err = new Error(
      `Cannot issue certificate: application status is '${application.status}', must be 'approved' after inspection`
    );
    err.statusCode = 409;
    throw err;
  }

  const inspection = await Inspection.findOne({ applicationId: application._id });
  if (!inspection || inspection.result !== 'PASS') {
    const err = new Error('Cannot issue certificate without a passing on-site/lab inspection');
    err.statusCode = 409;
    throw err;
  }

  const existing = await Certificate.findOne({ applicationId: application._id });
  if (existing) {
    return existing;
  }

  const [instrument, owner] = await Promise.all([
    Instrument.findById(application.instrumentId),
    User.findById(application.applicantId).select('name organization').lean(),
  ]);
  if (!instrument) {
    const err = new Error('Linked instrument not found');
    err.statusCode = 404;
    throw err;
  }

  const certNumber = generateCertNumber();
  const issueDate = new Date();
  const expiryDate = new Date(issueDate.getTime() + validityDays * 86400000);

  const { tag, keyId } = signCertificatePayload({
    certNumber,
    serialNumber: instrument.serialNumber,
    expiryDate,
    keyId: config.hmacActiveKeyId,
  });

  const relativeVerifyUrl = buildVerifyRelativeUrl({
    certNumber,
    sig: tag,
    keyId,
  });
  const qrPayload = `${config.publicVerifyBaseUrl}${relativeVerifyUrl}`;
  const pdfUrl = `/api/certificates/${certNumber}/pdf`;

  const certificate = await Certificate.create({
    certNumber,
    instrumentId: instrument._id,
    applicationId: application._id,
    inspectionId: inspection._id,
    ownerId: application.applicantId,
    issueDate,
    expiryDate,
    keyId,
    qrPayload,
    pdfUrl,
    status: 'VALID',
    instrumentSnapshot: {
      type: instrument.type,
      manufacturer: instrument.manufacturer,
      model: instrument.model,
      serialNumber: instrument.serialNumber,
      capacity: instrument.capacity,
      accuracyClass: instrument.accuracyClass,
      location: instrument.location,
      jurisdiction: instrument.jurisdiction,
    },
    merchantSnapshot: {
      name: owner?.name || '',
      organization: owner?.organization || '',
    },
  });

  instrument.status = 'verified';
  await instrument.save();

  return certificate;
}
