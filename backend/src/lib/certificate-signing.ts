import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Tamper-evident certificate signatures (SRS 6.10, 11.1).
 *
 * Signed fields: certificate number, instrument serial number, expiry date.
 * Canonical message: JSON array ["MV1", certificateNumber, serialNumber, expiryDate]
 * — JSON encoding is delimiter-safe, so a serial containing "|" or quotes cannot
 * be shifted into another field. "MV1" versions the format for future changes.
 *
 * Tag: HMAC-SHA256, base64url without padding (43 characters).
 * The key id is stored with the certificate so keys can be rotated: new
 * certificates use the active key, old ones still verify with their own key.
 */

export type SignedFields = {
  certificateNumber: string;
  serialNumber: string;
  /** Calendar date, YYYY-MM-DD. */
  expiryDate: string;
};

export type KeyRing = { activeKeyId: string; keys: Record<string, string> };

export type VerificationResult =
  | { valid: true }
  | { valid: false; reason: 'MALFORMED_SIGNATURE' | 'UNKNOWN_KEY' | 'MISMATCH' };

const FORMAT_VERSION = 'MV1';
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TAG = /^[A-Za-z0-9_-]{43}$/;

export function canonicalMessage(fields: SignedFields): string {
  const { certificateNumber, serialNumber, expiryDate } = fields;
  if (!certificateNumber || !serialNumber) throw new Error('certificateNumber and serialNumber are required');
  if (!DATE.test(expiryDate) || Number.isNaN(Date.parse(`${expiryDate}T00:00:00Z`))) {
    throw new Error('expiryDate must be a valid YYYY-MM-DD date');
  }
  return JSON.stringify([FORMAT_VERSION, certificateNumber, serialNumber, expiryDate]);
}

function computeTag(secret: string, fields: SignedFields): Buffer {
  return createHmac('sha256', secret).update(canonicalMessage(fields), 'utf8').digest();
}

export function signCertificate(ring: KeyRing, fields: SignedFields): { signature: string; keyId: string } {
  const secret = ring.keys[ring.activeKeyId];
  if (!secret) throw new Error('Active HMAC key is not configured');
  return { signature: computeTag(secret, fields).toString('base64url'), keyId: ring.activeKeyId };
}

export function verifyCertificate(
  ring: KeyRing,
  fields: SignedFields,
  signature: string | undefined | null,
  keyId: string
): VerificationResult {
  if (typeof signature !== 'string' || !TAG.test(signature)) return { valid: false, reason: 'MALFORMED_SIGNATURE' };
  const secret = Object.hasOwn(ring.keys, keyId) ? ring.keys[keyId] : undefined;
  if (!secret) return { valid: false, reason: 'UNKNOWN_KEY' };

  const expected = computeTag(secret, fields);
  const provided = Buffer.from(signature, 'base64url');
  // Both are 32 bytes when the tag matched the regex, but check before comparing.
  if (provided.length !== expected.length) return { valid: false, reason: 'MALFORMED_SIGNATURE' };
  return timingSafeEqual(provided, expected) ? { valid: true } : { valid: false, reason: 'MISMATCH' };
}
