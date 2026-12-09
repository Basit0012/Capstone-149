import { describe, expect, it } from 'vitest';
import { parseConfig } from '../src/config/env.js';
import { canonicalMessage, signCertificate, verifyCertificate, type KeyRing } from '../src/lib/certificate-signing.js';
import { fromDatabaseError } from '../src/lib/errors.js';
import { TEST_ENV } from './helpers/fakes.js';

const ring: KeyRing = { activeKeyId: 'k2', keys: { k1: 'a'.repeat(32), k2: 'b'.repeat(32) } };
const fields = { certificateNumber: 'MV-2026-000045', serialNumber: 'ET-2026-00417', expiryDate: '2027-12-09' };

describe('certificate signing (HMAC-SHA256)', () => {
  it('produces a 43-char base64url tag with the active key id', () => {
    const { signature, keyId } = signCertificate(ring, fields);
    expect(signature).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(keyId).toBe('k2');
    expect(verifyCertificate(ring, fields, signature, keyId)).toEqual({ valid: true });
  });

  it.each([
    ['certificateNumber', 'MV-2026-000046'],
    ['serialNumber', 'ET-2026-00418'],
    ['expiryDate', '2028-12-09'],
  ] as const)('fails when %s is changed', (field, value) => {
    const { signature, keyId } = signCertificate(ring, fields);
    expect(verifyCertificate(ring, { ...fields, [field]: value }, signature, keyId)).toEqual({ valid: false, reason: 'MISMATCH' });
  });

  it('is delimiter-safe', () => {
    const a = canonicalMessage({ certificateNumber: 'A|B', serialNumber: 'C', expiryDate: '2027-01-01' });
    const b = canonicalMessage({ certificateNumber: 'A', serialNumber: 'B|C', expiryDate: '2027-01-01' });
    expect(a).not.toBe(b);
  });

  it('rejects missing, malformed and forged tags', () => {
    const { signature } = signCertificate(ring, fields);
    expect(verifyCertificate(ring, fields, undefined, 'k2').valid).toBe(false);
    expect(verifyCertificate(ring, fields, 'short', 'k2')).toEqual({ valid: false, reason: 'MALFORMED_SIGNATURE' });
    const flipped = (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1);
    expect(verifyCertificate(ring, fields, flipped, 'k2')).toEqual({ valid: false, reason: 'MISMATCH' });
  });

  it('supports key rotation and rejects unknown key ids', () => {
    const old = signCertificate({ ...ring, activeKeyId: 'k1' }, fields);
    expect(verifyCertificate(ring, fields, old.signature, 'k1')).toEqual({ valid: true });
    expect(verifyCertificate(ring, fields, old.signature, 'k2')).toEqual({ valid: false, reason: 'MISMATCH' });
    expect(verifyCertificate(ring, fields, old.signature, '__proto__')).toEqual({ valid: false, reason: 'UNKNOWN_KEY' });
  });

  it('rejects invalid expiry dates', () => {
    expect(() => canonicalMessage({ ...fields, expiryDate: '2027-12-09T00:00:00Z' })).toThrow();
    expect(() => canonicalMessage({ ...fields, expiryDate: '2027-13-40' })).toThrow();
  });
});

describe('configuration', () => {
  it('accepts a complete configuration', () => {
    const c = parseConfig(TEST_ENV);
    expect(c.hmacActiveKeyId).toBe('k2');
    expect(c.port).toBe(4000);
  });

  it.each([
    ['SUPABASE_SERVICE_ROLE_KEY', undefined],
    ['SUPABASE_URL', 'not-a-url'],
    ['HMAC_KEYS_JSON', '{"k2":"too-short"}'],
    ['HMAC_KEYS_JSON', 'not json'],
    ['HMAC_ACTIVE_KEY_ID', 'k9'],
  ])('fails fast when %s is invalid', (key, value) => {
    expect(() => parseConfig({ ...TEST_ENV, [key]: value })).toThrow(/Invalid server configuration/);
  });

  it('builds the key set from HMAC_SECRET when HMAC_KEYS_JSON is absent', () => {
    const { HMAC_KEYS_JSON: _omit, ...rest } = TEST_ENV;
    const c = parseConfig({ ...rest, HMAC_ACTIVE_KEY_ID: 'k1', HMAC_SECRET: 's'.repeat(43) });
    expect(c.hmacKeys).toEqual({ k1: 's'.repeat(43) });
    expect(() => parseConfig({ ...rest, HMAC_SECRET: 'too-short' })).toThrow(/Invalid server configuration/);
    expect(() => parseConfig(rest)).toThrow(/Invalid server configuration/);
  });

  it('prefers HMAC_KEYS_JSON over HMAC_SECRET', () => {
    const c = parseConfig({ ...TEST_ENV, HMAC_SECRET: 'z'.repeat(40) });
    expect(c.hmacKeys).toEqual(JSON.parse(TEST_ENV.HMAC_KEYS_JSON as string));
  });

  it('never echoes secret values in the error', () => {
    try {
      parseConfig({ ...TEST_ENV, HMAC_KEYS_JSON: '{"k2":"short-secret-value"}' });
    } catch (err) {
      expect((err as Error).message).not.toContain('short-secret-value');
    }
  });
});

describe('database error mapping', () => {
  it.each([
    ['MV001', 403],
    ['MV002', 409],
    ['MV003', 400],
    ['MV004', 404],
    ['23505', 409],
    ['XX000', 500],
  ])('%s -> %i', (code, status) => {
    expect(fromDatabaseError({ code, message: 'm' }).status).toBe(status);
  });

  it('hides raw messages for unexpected database errors', () => {
    expect(fromDatabaseError({ code: 'XX000', message: 'relation "secret_table"' }).message).not.toContain('secret');
  });
});
