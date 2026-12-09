import { Certificate } from '../models/Certificate.js';
import { Instrument } from '../models/Instrument.js';
import { User } from '../models/User.js';
import { verifyCertificateSignature } from '../services/cryptoService.js';

/**
 * Public verification endpoint (no login required, rate-limited 100 req / 15 min per IP).
 * Always reads live status from MongoDB and verifies HMAC-SHA256 in constant time.
 */
export async function verifyPublicCertificate(req, res, next) {
  try {
    const { certNumber } = req.params;
    const { sig, kid } = req.query;

    const certificate = await Certificate.collection.findOne(
      { certNumber },
      {
        projection: {
          certNumber: 1,
          status: 1,
          issueDate: 1,
          expiryDate: 1,
          keyId: 1,
          revokedAt: 1,
          revokedReason: 1,
          instrumentId: 1,
          ownerId: 1,
          instrumentSnapshot: 1,
          merchantSnapshot: 1,
        },
      }
    );

    if (!certificate) {
      return res.status(200).json({
        authentic: false,
        verdict: 'INVALID',
        reason: 'Certificate record not found in registry',
      });
    }

    let instrument = certificate.instrumentSnapshot;
    let owner = certificate.merchantSnapshot;

    if (!instrument?.serialNumber) {
      const [instDoc, ownerDoc] = await Promise.all([
        Instrument.collection.findOne(
          { _id: certificate.instrumentId },
          {
            projection: {
              type: 1,
              manufacturer: 1,
              model: 1,
              serialNumber: 1,
              capacity: 1,
              accuracyClass: 1,
              location: 1,
              jurisdiction: 1,
            },
          }
        ),
        User.collection.findOne(
          { _id: certificate.ownerId },
          { projection: { name: 1, organization: 1 } }
        ),
      ]);
      instrument = instDoc;
      owner = ownerDoc;
    }

    if (!instrument) {
      return res.status(200).json({
        authentic: false,
        verdict: 'INVALID',
        reason: 'Certificate record not found in registry',
      });
    }

    const keyId = typeof kid === 'string' && kid.trim() ? kid.trim() : certificate.keyId;

    const verification = verifyCertificateSignature({
      certNumber: certificate.certNumber,
      serialNumber: instrument.serialNumber,
      expiryDate: certificate.expiryDate,
      sig,
      keyId,
    });

    if (!verification.valid) {
      return res.status(200).json({
        authentic: false,
        verdict: 'INVALID',
        reason: verification.reason,
      });
    }

    return res.status(200).json({
      authentic: true,
      verdict: certificate.status,
      certificate: {
        certNumber: certificate.certNumber,
        status: certificate.status,
        issueDate: certificate.issueDate,
        expiryDate: certificate.expiryDate,
        keyId: certificate.keyId,
        revokedAt: certificate.revokedAt,
        revokedReason: certificate.revokedReason,
      },
      instrument: {
        type: instrument.type,
        manufacturer: instrument.manufacturer,
        model: instrument.model,
        serialNumber: instrument.serialNumber,
        capacity: instrument.capacity,
        accuracyClass: instrument.accuracyClass,
        location: instrument.location,
        jurisdiction: instrument.jurisdiction,
      },
      merchant: {
        name: owner?.name,
        organization: owner?.organization,
      },
    });
  } catch (err) {
    next(err);
  }
}
