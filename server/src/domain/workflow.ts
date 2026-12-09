/**
 * Application workflow model (SRS 8.2), mirrored from the database guard in
 * supabase/migrations/…0002_workflow.sql. The database is the final authority;
 * this module lets the API explain what a viewer may do next (allowedActions)
 * and lets us unit-test the rules without a database.
 */
import type { UserRole } from '../types/domain.js';

export const APPLICATION_STATUSES = [
  'SUBMITTED',
  'ASSIGNED',
  'INSPECTED',
  'REJECTED',
  'APPROVED',
  'CERTIFICATE_ISSUED',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const OPEN_STATUSES: readonly ApplicationStatus[] = ['SUBMITTED', 'ASSIGNED', 'INSPECTED', 'APPROVED'];

const TRANSITIONS: Record<ApplicationStatus, readonly ApplicationStatus[]> = {
  SUBMITTED: ['ASSIGNED'],
  ASSIGNED: ['INSPECTED'],
  INSPECTED: ['APPROVED', 'REJECTED'],
  REJECTED: ['SUBMITTED'],
  APPROVED: ['CERTIFICATE_ISSUED'],
  CERTIFICATE_ISSUED: [],
};

export function canTransition(from: ApplicationStatus, to: ApplicationStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function nextStatuses(from: ApplicationStatus): readonly ApplicationStatus[] {
  return TRANSITIONS[from];
}

export type Viewer = { userId: string; role: UserRole; canApprove: boolean };

export type ApplicationAction =
  | 'resubmit'
  | 'assignOfficer'
  | 'reassignOfficer'
  | 'assignLab'
  | 'recordInspection'
  | 'decide'
  | 'issueCertificate';

export function applicationActions(
  app: { status: ApplicationStatus; applicantId: string; assignedOfficerId: string | null },
  viewer: Viewer
): ApplicationAction[] {
  const actions: ApplicationAction[] = [];
  const isApplicant = viewer.role === 'merchant' && app.applicantId === viewer.userId;
  const isAssignedOfficer = viewer.role === 'officer' && app.assignedOfficerId === viewer.userId;
  const isApprover = viewer.canApprove && (viewer.role === 'admin' || viewer.role === 'officer');

  if (isApplicant && app.status === 'REJECTED') actions.push('resubmit');
  if (viewer.role === 'admin' && app.status === 'SUBMITTED') actions.push('assignOfficer');
  if (viewer.role === 'admin' && app.status === 'ASSIGNED') actions.push('reassignOfficer', 'assignLab');
  if (isAssignedOfficer && app.status === 'ASSIGNED') actions.push('recordInspection');
  // Separation of duties: the inspecting officer never decides their own case.
  if (isApprover && app.status === 'INSPECTED' && app.assignedOfficerId !== viewer.userId) actions.push('decide');
  if (isApprover && app.status === 'APPROVED' && app.assignedOfficerId !== viewer.userId) actions.push('issueCertificate');
  return actions;
}

export const EDITABLE_INSTRUMENT_STATUSES = ['registered', 'rejected'] as const;

export type InstrumentAction = 'edit' | 'applyForVerification';

export function instrumentActions(
  instrument: { ownerId: string; status: string; hasCertificate: boolean; hasOpenApplication: boolean },
  viewer: Viewer
): InstrumentAction[] {
  if (viewer.role !== 'merchant' || instrument.ownerId !== viewer.userId) return [];
  const actions: InstrumentAction[] = [];
  if (
    (EDITABLE_INSTRUMENT_STATUSES as readonly string[]).includes(instrument.status) &&
    !instrument.hasCertificate &&
    !instrument.hasOpenApplication
  ) {
    actions.push('edit');
  }
  if (!instrument.hasOpenApplication && instrument.status !== 'revoked') actions.push('applyForVerification');
  return actions;
}
