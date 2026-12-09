import crypto from 'crypto';
import { config } from '../config/env.js';

/**
 * Canonical signing string: certNumber | serialNumber | expiryDate (ISO-8601)
 */
export function buildSigningInput(certNumber, serialNumber, expiryDate) {
  const isoExpiry = new Date(expiryDate).toISOString();
  return `${certNumber}|${serialNumber}|${isoExpiry}`;
}

/**
 * Computes a base64url-encoded HMAC-SHA256 tag using the specified or active key.
 */
export function signCertificatePayload({
  certNumber,
  serialNumber,
  expiryDate,
  keyId = config.hmacActiveKeyId,
}) {
  const secret = config.hmacKeys[keyId];
  if (!secret) {
    throw new Error(`Unknown HMAC key identifier: ${keyId}`);
  }
  const message = buildSigningInput(certNumber, serialNumber, expiryDate);
  const tag = crypto.createHmac('sha256', secret).update(message).digest('base64url');
  return { tag, keyId, message };
}

/**
 * Constant-time HMAC-SHA256 verification supporting key rotation via keyId (kid).
 */
export function verifyCertificateSignature({
  certNumber,
  serialNumber,
  expiryDate,
  sig,
  keyId,
}) {
  if (!sig || typeof sig !== 'string') {
    return { valid: false, reason: 'Missing signature tag' };
  }

  const secret = config.hmacKeys[keyId];
  if (!secret) {
    return { valid: false, reason: 'Unknown key identifier' };
  }

  const message = buildSigningInput(certNumber, serialNumber, expiryDate);
  const expectedTag = crypto.createHmac('sha256', secret).update(message).digest('base64url');

  const submittedBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedTag, 'utf8');

  if (submittedBuf.length !== expectedBuf.length) {
    return { valid: false, reason: 'Signature tag mismatch' };
  }

  const match = crypto.timingSafeEqual(submittedBuf, expectedBuf);
  return match
    ? { valid: true }
    : { valid: false, reason: 'Signature tag mismatch' };
}

export function buildVerifyRelativeUrl({ certNumber, sig, keyId }) {
  const params = new URLSearchParams({ sig, kid: keyId });
  return `/verify/${encodeURIComponent(certNumber)}?${params.toString()}`;
}
