import { describe, expect, it } from 'vitest';
import { formatBytes, formatDate, instrumentLabel, statusLabel, statusTone, todayIst } from '@/lib/format';

describe('format helpers', () => {
  it('todayIst uses India time, not UTC', () => {
    // 20:00 UTC on 31 Dec is already 1 Jan in India (UTC+5:30).
    expect(todayIst(new Date('2026-12-31T20:00:00Z'))).toBe('2027-01-01');
    expect(todayIst(new Date('2026-12-31T18:00:00Z'))).toBe('2026-12-31');
  });

  it('formats dates and empty values', () => {
    expect(formatDate(null)).toBe('—');
    expect(formatDate('2026-03-05')).toMatch(/2026/);
  });

  it('formats sizes', () => {
    expect(formatBytes(512)).toMatch(/512/);
    expect(formatBytes(2 * 1024 * 1024)).toMatch(/2(\.0)? MB/);
  });

  it('maps statuses to tones and labels', () => {
    expect(statusTone('VALID')).toBe('success');
    expect(statusTone('EXPIRING_SOON')).toBe('warning');
    expect(statusTone('REVOKED')).toBe('danger');
    expect(statusTone('SUPERSEDED')).toBe('muted');
    expect(statusTone('SOMETHING_NEW')).toBe('neutral');
    expect(statusLabel('SOMETHING_NEW')).toBe('Something new');
  });

  it('labels instruments', () => {
    expect(instrumentLabel({ manufacturer: 'Avery', model: 'X1', serialNumber: 'SN1' })).toBe('Avery X1 · SN1');
    expect(instrumentLabel(null)).toBe('—');
  });
});
