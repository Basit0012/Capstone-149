import { describe, expect, it } from 'vitest';
import {
  APPLICATION_STATUSES,
  applicationActions,
  canTransition,
  instrumentActions,
  type ApplicationStatus,
  type Viewer,
} from '../src/domain/workflow.js';

const merchant: Viewer = { userId: 'm1', role: 'merchant', canApprove: false };
const otherMerchant: Viewer = { userId: 'm2', role: 'merchant', canApprove: false };
const admin: Viewer = { userId: 'a1', role: 'admin', canApprove: true };
const adminNoApproval: Viewer = { userId: 'a2', role: 'admin', canApprove: false };
const officer: Viewer = { userId: 'o1', role: 'officer', canApprove: false };
const approverOfficer: Viewer = { userId: 'o2', role: 'officer', canApprove: true };
const lab: Viewer = { userId: 'l1', role: 'lab', canApprove: false };

const app = (status: ApplicationStatus, assignedOfficerId: string | null = 'o1') => ({
  status,
  applicantId: 'm1',
  assignedOfficerId: status === 'SUBMITTED' ? null : assignedOfficerId,
});

describe('application state machine', () => {
  const allowed = new Set([
    'SUBMITTED>ASSIGNED',
    'ASSIGNED>INSPECTED',
    'INSPECTED>APPROVED',
    'INSPECTED>REJECTED',
    'REJECTED>SUBMITTED',
    'APPROVED>CERTIFICATE_ISSUED',
  ]);

  it('allows exactly the documented transitions (same table as the database guard)', () => {
    for (const from of APPLICATION_STATUSES) {
      for (const to of APPLICATION_STATUSES) {
        expect(canTransition(from, to), `${from}>${to}`).toBe(allowed.has(`${from}>${to}`));
      }
    }
  });

  it('cannot skip inspection or approval', () => {
    expect(canTransition('SUBMITTED', 'APPROVED')).toBe(false);
    expect(canTransition('ASSIGNED', 'APPROVED')).toBe(false);
    expect(canTransition('SUBMITTED', 'CERTIFICATE_ISSUED')).toBe(false);
    expect(canTransition('INSPECTED', 'CERTIFICATE_ISSUED')).toBe(false);
  });
});

describe('allowed actions per viewer', () => {
  it('lets only the applicant resubmit a rejected case', () => {
    expect(applicationActions(app('REJECTED'), merchant)).toEqual(['resubmit']);
    expect(applicationActions(app('REJECTED'), otherMerchant)).toEqual([]);
    expect(applicationActions(app('SUBMITTED'), merchant)).toEqual([]);
  });

  it('gives admins assignment actions', () => {
    expect(applicationActions(app('SUBMITTED'), admin)).toEqual(['assignOfficer']);
    expect(applicationActions(app('ASSIGNED'), admin)).toEqual(['reassignOfficer', 'assignLab']);
  });

  it('lets only the assigned officer record the inspection', () => {
    expect(applicationActions(app('ASSIGNED'), officer)).toEqual(['recordInspection']);
    expect(applicationActions(app('ASSIGNED', 'o9'), officer)).toEqual([]);
  });

  it('requires explicit approval authority to decide or issue', () => {
    expect(applicationActions(app('INSPECTED'), admin)).toEqual(['decide']);
    expect(applicationActions(app('INSPECTED'), adminNoApproval)).toEqual([]);
    expect(applicationActions(app('INSPECTED'), officer)).toEqual([]);
    expect(applicationActions(app('INSPECTED'), approverOfficer)).toEqual(['decide']);
    expect(applicationActions(app('APPROVED'), admin)).toEqual(['issueCertificate']);
  });

  it('never lets the inspecting officer decide their own case', () => {
    expect(applicationActions(app('INSPECTED', 'o2'), approverOfficer)).toEqual([]);
  });

  it('gives labs and finished cases no workflow actions', () => {
    for (const s of APPLICATION_STATUSES) expect(applicationActions(app(s), lab)).toEqual([]);
    expect(applicationActions(app('CERTIFICATE_ISSUED'), admin)).toEqual([]);
  });
});

describe('instrument actions', () => {
  const base = { ownerId: 'm1', status: 'registered', hasCertificate: false, hasOpenApplication: false };

  it('lets the owner edit and apply when idle', () => {
    expect(instrumentActions(base, merchant)).toEqual(['edit', 'applyForVerification']);
  });

  it('blocks editing during verification or after certification', () => {
    expect(instrumentActions({ ...base, status: 'pending_verification', hasOpenApplication: true }, merchant)).toEqual([]);
    expect(instrumentActions({ ...base, status: 'verified', hasCertificate: true }, merchant)).toEqual(['applyForVerification']);
    expect(instrumentActions({ ...base, status: 'rejected', hasCertificate: true }, merchant)).toEqual(['applyForVerification']);
  });

  it('allows correcting a rejected instrument before resubmitting', () => {
    expect(instrumentActions({ ...base, status: 'rejected' }, merchant)).toContain('edit');
  });

  it('gives non-owners nothing', () => {
    expect(instrumentActions(base, otherMerchant)).toEqual([]);
    expect(instrumentActions(base, admin)).toEqual([]);
  });

  it('never allows applying for a revoked instrument', () => {
    expect(instrumentActions({ ...base, status: 'revoked', hasCertificate: true }, merchant)).toEqual([]);
  });
});
