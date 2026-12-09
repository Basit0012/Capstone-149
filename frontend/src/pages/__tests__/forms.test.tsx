import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusBadge } from '@/components/ui/badge';
import { safeNext } from '@/pages/public/AuthPages';
import { verifySchema } from '@/pages/public/VerifyForm';

describe('safeNext', () => {
  it('only allows in-app paths', () => {
    expect(safeNext('/applications/1')).toBe('/applications/1');
    expect(safeNext(null)).toBe('/dashboard');
    expect(safeNext('https://evil.example')).toBe('/dashboard');
    expect(safeNext('//evil.example')).toBe('/dashboard');
    expect(safeNext('javascript:alert(1)')).toBe('/dashboard');
  });
});

describe('verifySchema', () => {
  it('normalises the certificate number', () => {
    expect(verifySchema.parse({ certificateNumber: ' mv-2026-000123 ', serial: ' SN-1 ' })).toEqual({
      certificateNumber: 'MV-2026-000123',
      serial: 'SN-1',
    });
  });
  it('rejects bad formats and empty serials', () => {
    expect(verifySchema.safeParse({ certificateNumber: 'ABC-1', serial: 'x' }).success).toBe(false);
    expect(verifySchema.safeParse({ certificateNumber: 'MV-2026-000123', serial: '  ' }).success).toBe(false);
  });
});

describe('StatusBadge', () => {
  it('shows a readable label', () => {
    render(<StatusBadge status="EXPIRING_SOON" />);
    expect(screen.getByText(/expiring/i)).toBeInTheDocument();
  });
});
