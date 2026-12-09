import type { ApplicationRepository, CertificateRepository, CertificateRow, CertificateStorage } from '../../deps.js';
import type { AppConfig } from '../../config/env.js';
import {
  certificateActions,
  certificatePdfPath,
  daysBetween,
  effectiveStatus,
  expiryFor,
  normalizeSerial,
  todayInAppZone,
  verifyUrl,
  type CertificateStatus,
} from '../../domain/certificate.js';
import { signCertificate, verifyCertificate, type KeyRing } from '../../lib/certificate-signing.js';
import { AppError, notFound } from '../../lib/errors.js';
import type { Logger } from '../../lib/logger.js';
import { renderCertificatePdf } from '../../services/certificate-pdf.js';
import type { Certificate, Page, RequestViewer } from '../../types/domain.js';

const PDF_URL_TTL_SECONDS = 5 * 60;

export type VerificationOutcome = CertificateStatus | 'NOT_FOUND' | 'INVALID';

const MESSAGES: Record<VerificationOutcome, string> = {
  VALID: 'This certificate is genuine and in force.',
  EXPIRING_SOON: 'This certificate is genuine and in force, but expires within 30 days.',
  EXPIRED: 'This certificate is genuine but has expired. The instrument must be re-verified before use in trade.',
  REVOKED: 'This certificate was revoked by the issuing office and is no longer valid.',
  SUPERSEDED: 'This certificate was replaced by a newer certificate for the same instrument.',
  NOT_FOUND: 'No certificate matches these details. Check the number and the serial number on the instrument.',
  INVALID: 'This certificate could not be verified. The QR code or record may have been altered. Report it to the weights and measures office.',
};

export type VerificationResponse = {
  result: VerificationOutcome;
  message: string;
  checkedAt: string;
  certificate: {
    certificateNumber: string;
    issueDate: string;
    expiryDate: string;
    serialNumber: string;
    instrumentType: string;
    manufacturer: string;
    model: string;
    capacity: string;
    accuracyClass: string;
    location: string;
    businessName: string | null;
    jurisdiction: string;
    revokedOn: string | null;
    supersededBy: string | null;
  } | null;
};

/**
 * Certificate issuance, documents and public verification (SRS 6.7-6.9, 11.1).
 * Signing happens only here, on the server; the HMAC keys never leave it.
 */
export class CertificateService {
  private readonly ring: KeyRing;

  constructor(
    private readonly certificates: CertificateRepository,
    private readonly files: CertificateStorage,
    private readonly applications: ApplicationRepository,
    private readonly config: Pick<AppConfig, 'hmacActiveKeyId' | 'hmacKeys' | 'publicVerifyBaseUrl' | 'certificateValidityMonths'>,
    private readonly logger: Logger,
    private readonly now: () => Date = () => new Date()
  ) {
    this.ring = { activeKeyId: config.hmacActiveKeyId, keys: config.hmacKeys };
  }

  // -------------------------------------------------------------------------
  // Staff and merchant views
  // -------------------------------------------------------------------------
  toView(row: CertificateRow, viewer: RequestViewer): Certificate {
    const today = todayInAppZone(this.now());
    const status = effectiveStatus(row.storedStatus, row.expiryDate, today);
    const { storedStatus: _s, signature, pdfPath, ...rest } = row;
    return {
      ...rest,
      status,
      daysToExpiry: daysBetween(today, row.expiryDate),
      hasPdf: pdfPath !== null,
      verifyUrl: verifyUrl(this.config.publicVerifyBaseUrl, row.certificateNumber, signature),
      allowedActions: certificateActions({ status, ownerId: row.ownerId }, viewer),
    };
  }

  async list(viewer: RequestViewer, q: Parameters<CertificateRepository['list']>[1]): Promise<Page<Certificate>> {
    const page = await this.certificates.list(viewer, q);
    return { data: page.data.map((r) => this.toView(r, viewer)), page: page.page };
  }

  async get(viewer: RequestViewer, id: string): Promise<Certificate> {
    const row = await this.certificates.getById(viewer, id);
    if (!row) throw notFound('Certificate not found');
    return this.toView(row, viewer);
  }

  async issue(viewer: RequestViewer, applicationId: string): Promise<Certificate> {
    const app = await this.applications.getById(viewer, applicationId);
    if (!app) throw notFound('Application not found');
    if (!app.allowedActions.includes('issueCertificate')) {
      if (app.assignedOfficerId === viewer.userId) {
        throw new AppError('FORBIDDEN', 'The inspecting officer cannot issue the certificate for their own case');
      }
      throw new AppError('INVALID_STATE', `Certificates can only be issued for APPROVED applications (this one is ${app.status})`);
    }
    const serialNumber = app.instrument?.serialNumber;
    if (!serialNumber) throw new AppError('INTERNAL', 'Instrument details are unavailable');

    const issueDate = todayInAppZone(this.now());
    const expiryDate = expiryFor(issueDate, this.config.certificateValidityMonths);
    // A number is consumed even if issuance then fails; gaps in the sequence are expected.
    const certificateNumber = await this.certificates.reserveNumber();
    const { signature, keyId } = signCertificate(this.ring, { certificateNumber, serialNumber, expiryDate });
    const id = await this.certificates.issue(viewer.userId, applicationId, {
      certificateNumber,
      issueDate,
      expiryDate,
      signature,
      keyId,
    });

    // The certificate exists from here on; a document failure must not undo it.
    try {
      await this.ensureDocument(viewer, id);
    } catch (err) {
      this.logger.warn({ certificateId: id, err: (err as Error).message }, 'certificate PDF deferred');
    }
    return this.get(viewer, id);
  }

  async documentUrl(viewer: RequestViewer, id: string): Promise<{ url: string; expiresInSeconds: number; fileName: string }> {
    const row = await this.certificates.getById(viewer, id);
    if (!row) throw notFound('Certificate not found');
    const path = row.pdfPath ?? (await this.ensureDocument(viewer, id));
    const fileName = `${row.certificateNumber}.pdf`;
    return { url: await this.files.signedUrl(path, PDF_URL_TTL_SECONDS, fileName), expiresInSeconds: PDF_URL_TTL_SECONDS, fileName };
  }

  async revoke(viewer: RequestViewer, id: string, reason: string): Promise<Certificate> {
    const row = await this.certificates.getById(viewer, id);
    if (!row) throw notFound('Certificate not found');
    await this.certificates.revoke(viewer.userId, id, reason);
    return this.get(viewer, id);
  }

  /** Renders, stores and records the PDF. Caller must already be entitled to the certificate. */
  private async ensureDocument(viewer: RequestViewer, id: string): Promise<string> {
    const src = await this.certificates.documentSource(id);
    if (!src) throw notFound('Certificate not found');
    this.assertIntact(src.certificateNumber, src.instrument.serialNumber, src.expiryDate, src.signature, src.keyId);

    const path = certificatePdfPath(src.id, src.certificateNumber);
    const pdf = await renderCertificatePdf({
      certificateNumber: src.certificateNumber,
      issueDate: src.issueDate,
      expiryDate: src.expiryDate,
      ...src.instrument,
      ownerName: src.owner?.fullName ?? '',
      businessName: src.owner?.organization ?? '',
      jurisdiction: src.jurisdiction?.name ?? '',
      issuedBy: src.issuedBy?.fullName ?? '',
      keyId: src.keyId,
      signature: src.signature,
      verifyUrl: verifyUrl(this.config.publicVerifyBaseUrl, src.certificateNumber, src.signature),
    });
    await this.files.put(path, pdf);
    try {
      await this.certificates.setPdfPath(viewer.userId, id, path);
    } catch (err) {
      // The object is stored at its fixed path; recording it can be retried later.
      this.logger.warn({ certificateId: id, err: (err as Error).message }, 'certificate PDF path not recorded');
    }
    return path;
  }

  private assertIntact(certificateNumber: string, serialNumber: string, expiryDate: string, signature: string, keyId: string) {
    const check = verifyCertificate(this.ring, { certificateNumber, serialNumber, expiryDate }, signature, keyId);
    if (!check.valid) {
      this.logger.error({ certificateNumber, reason: check.reason }, 'CERTIFICATE INTEGRITY FAILURE');
      throw new AppError('INVALID_STATE', 'This certificate failed its integrity check and cannot be produced. It has been reported.');
    }
  }

  // -------------------------------------------------------------------------
  // Public verification
  // -------------------------------------------------------------------------
  async verify(certificateNumber: string, proof: { signature?: string | undefined; serial?: string | undefined }): Promise<VerificationResponse> {
    const checkedAt = this.now().toISOString();
    const outcome = (result: VerificationOutcome, certificate: VerificationResponse['certificate'] = null) => ({
      result,
      message: MESSAGES[result],
      checkedAt,
      certificate,
    });

    const rec = await this.certificates.publicLookup(certificateNumber);
    if (!rec) return outcome('NOT_FOUND');

    const fields = { certificateNumber: rec.certificateNumber, serialNumber: rec.signedSerialNumber, expiryDate: rec.expiryDate };
    const stored = verifyCertificate(this.ring, fields, rec.signature, rec.keyId);
    if (!stored.valid) {
      this.logger.error({ certificateNumber: rec.certificateNumber, reason: stored.reason }, 'CERTIFICATE INTEGRITY FAILURE');
      return outcome('INVALID');
    }
    if (proof.signature !== undefined) {
      // The QR's seal must be the HMAC of these exact fields.
      if (!verifyCertificate(this.ring, fields, proof.signature, rec.keyId).valid) return outcome('INVALID');
    } else if (proof.serial === undefined || normalizeSerial(proof.serial) !== normalizeSerial(rec.signedSerialNumber)) {
      // Same answer as a missing certificate: no oracle for enumerating numbers.
      return outcome('NOT_FOUND');
    }

    const status = effectiveStatus(rec.status, rec.expiryDate, todayInAppZone(this.now()));
    return outcome(status, {
      certificateNumber: rec.certificateNumber,
      issueDate: rec.issueDate,
      expiryDate: rec.expiryDate,
      serialNumber: rec.signedSerialNumber,
      instrumentType: rec.instrumentType,
      manufacturer: rec.manufacturer,
      model: rec.model,
      capacity: rec.capacity,
      accuracyClass: rec.accuracyClass,
      location: rec.location,
      businessName: rec.businessName,
      jurisdiction: rec.jurisdictionName,
      revokedOn: status === 'REVOKED' ? rec.revokedOn : null,
      supersededBy: status === 'SUPERSEDED' ? rec.supersededByNumber : null,
    });
  }
}
