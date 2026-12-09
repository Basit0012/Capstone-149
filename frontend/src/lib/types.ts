/**
 * Response types for /api/v1, mirroring backend/src/types/domain.ts.
 * Keep in sync when the API contract changes (docs/API.md).
 */
export type UserRole = 'merchant' | 'admin' | 'officer' | 'lab';
export type AccountStatus = 'active' | 'suspended';

export type Profile = {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  organization: string;
  role: UserRole;
  canApprove: boolean;
  accountStatus: AccountStatus;
  jurisdictionId: string | null;
  createdAt: string;
};

export type Jurisdiction = { id: string; code: string; name: string; stateCode: string; districtCode: string | null };
export type JurisdictionRef = { id: string; code: string; name: string };
export type PersonRef = { id: string; fullName: string; organization?: string; phone?: string | null };

export const INSTRUMENT_TYPES = ['weighing_scale', 'fuel_dispenser', 'weighbridge', 'bench_balance', 'flow_meter', 'other'] as const;
export type InstrumentType = (typeof INSTRUMENT_TYPES)[number];
export type InstrumentStatus =
  | 'registered'
  | 'pending_verification'
  | 'verified'
  | 'expiring_soon'
  | 'expired'
  | 'rejected'
  | 'revoked';
export const VERIFICATION_TYPES = ['initial', 'periodic', 'reverification', 'repair'] as const;
export type VerificationType = (typeof VERIFICATION_TYPES)[number];

export type Instrument = {
  id: string;
  ownerId: string;
  owner: PersonRef | null;
  instrumentType: InstrumentType;
  manufacturer: string;
  model: string;
  serialNumber: string;
  capacity: string;
  accuracyClass: string;
  location: string;
  jurisdiction: JurisdictionRef | null;
  jurisdictionId: string;
  status: InstrumentStatus;
  createdAt: string;
  updatedAt: string;
};

export type ApplicationStatus = 'SUBMITTED' | 'ASSIGNED' | 'INSPECTED' | 'REJECTED' | 'APPROVED' | 'CERTIFICATE_ISSUED';
export type ApplicationAction =
  | 'resubmit'
  | 'assignOfficer'
  | 'reassignOfficer'
  | 'assignLab'
  | 'recordInspection'
  | 'decide'
  | 'issueCertificate';

export type ApplicationSummary = {
  id: string;
  applicationNumber: string;
  status: ApplicationStatus;
  attemptNo: number;
  verificationType: VerificationType;
  submittedAt: string;
  updatedAt: string;
};

export type InstrumentDetail = Instrument & {
  applications: ApplicationSummary[];
  hasCertificate: boolean;
  allowedActions: Array<'edit' | 'applyForVerification'>;
};

export type Application = ApplicationSummary & {
  applicantId: string;
  assignedOfficerId: string | null;
  applicantNotes: string;
  decisionReason: string | null;
  decidedAt: string | null;
  assignedAt: string | null;
  createdAt: string;
  instrument: Pick<Instrument, 'id' | 'instrumentType' | 'manufacturer' | 'model' | 'serialNumber' | 'location' | 'status'> | null;
  applicant: PersonRef | null;
  assignedOfficer: PersonRef | null;
  decidedBy: PersonRef | null;
  jurisdiction: JurisdictionRef | null;
};

export type StatusHistoryEntry = {
  attemptNo: number;
  fromStatus: string | null;
  toStatus: string;
  reason: string | null;
  actorName: string | null;
  at: string;
};

export type InspectionSummary = {
  id: string;
  attemptNo: number;
  status: 'DRAFT' | 'SUBMITTED';
  inspectionDate: string | null;
  result: 'PASS' | 'FAIL' | null;
  remarks: string;
  observations: Record<string, unknown>;
  submittedAt: string | null;
  officerName: string | null;
};

export type ApplicationDetail = Application & {
  history: StatusHistoryEntry[];
  inspections: InspectionSummary[];
  allowedActions: ApplicationAction[];
};

export type Assignee = { id: string; fullName: string; organization: string; jurisdictionId: string | null; openCases: number };

export type ChecklistAnswer = 'pass' | 'fail' | 'na';

export type InspectionRecord = {
  id: string;
  attemptNo: number;
  officerId: string;
  status: 'DRAFT' | 'SUBMITTED';
  inspectionDate: string | null;
  result: 'PASS' | 'FAIL' | null;
  remarks: string;
  checklist: Record<string, ChecklistAnswer>;
  observations: Record<string, string>;
  submittedAt: string | null;
};

export type InspectionPhoto = {
  id: string;
  caption: string;
  contentType: string;
  sizeBytes: number;
  capturedAt: string | null;
  createdAt: string;
  url: string | null;
};

export type InspectionView = {
  application: { id: string; status: ApplicationStatus; attemptNo: number; assignedOfficerId: string | null };
  inspection: InspectionRecord | null;
  photos: InspectionPhoto[];
  canEdit: boolean;
  missing: Array<{ path: string; message: string }>;
};

export type InspectionForm = {
  checklist: Array<{ key: string; label: string }>;
  answers: ChecklistAnswer[];
  observations: Array<{ key: string; label: string; required: boolean }>;
  photos: { maxCount: number; maxBytes: number; types: string[] };
};

export type LabAssignment = {
  id: string;
  status: 'ASSIGNED' | 'REPORTED';
  attemptNo: number;
  assignedAt: string;
  labUserId: string;
  lab: PersonRef | null;
  application: { id: string; applicationNumber: string; status: string; attemptNo: number } | null;
  instrument: { id: string; instrumentType: string; manufacturer: string; model: string; serialNumber: string; location: string } | null;
  report: { findings: string; result: 'PASS' | 'FAIL'; measurements: Record<string, string>; submittedAt: string } | null;
};

export type DecisionReview = {
  application: ApplicationDetail;
  inspection: InspectionView;
  labs: LabAssignment[];
  approveBlockers: string[];
  canReject: boolean;
  canDecide: boolean;
};

export type AuditEntry = {
  id: number;
  action: string;
  entityType: string;
  entityId: string | null;
  actor: { id: string; fullName: string; role: UserRole } | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  createdAt: string;
};

export type CertificateStatus = 'VALID' | 'EXPIRING_SOON' | 'EXPIRED' | 'REVOKED' | 'SUPERSEDED';

export type Certificate = {
  id: string;
  certificateNumber: string;
  status: CertificateStatus;
  issueDate: string;
  expiryDate: string;
  daysToExpiry: number;
  applicationId: string;
  instrumentId: string;
  ownerId: string;
  instrument: {
    instrumentType: string;
    manufacturer: string;
    model: string;
    serialNumber: string;
    capacity: string;
    accuracyClass: string;
    location: string;
    inspectionDate: string | null;
  };
  owner: PersonRef | null;
  issuedBy: PersonRef | null;
  jurisdiction: JurisdictionRef | null;
  keyId: string;
  revokedAt: string | null;
  revokedReason: string | null;
  supersededBy: { id: string; certificateNumber: string } | null;
  hasPdf: boolean;
  verifyUrl: string;
  allowedActions: Array<'downloadPdf' | 'revoke'>;
  createdAt: string;
};

export type VerifyResult = 'VALID' | 'EXPIRING_SOON' | 'EXPIRED' | 'REVOKED' | 'SUPERSEDED' | 'NOT_FOUND' | 'INVALID';

export type PublicVerification = {
  result: VerifyResult;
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

export type Reminder = {
  id: string;
  type: 'DAY_30' | 'DAY_15' | 'DAY_0';
  dueDate: string;
  cycleExpiryDate: string;
  message: string;
  readAt: string | null;
  createdAt: string;
  certificate: {
    id: string;
    certificateNumber: string;
    status: CertificateStatus;
    expiryDate: string;
    instrumentId: string;
    instrumentLabel: string;
  } | null;
  resolved: boolean;
  action: 'applyForReverification' | null;
};

export type JobStatus = {
  name: 'expiry-sweep' | 'upload-cleanup';
  description: string;
  lastRunAt: string | null;
  lastResult: Record<string, unknown> | null;
  runsLast7Days: number;
  nextRunAt: string | null;
  running: boolean;
};

export type ChatReply = {
  reply: string;
  source: 'faq' | 'llm' | 'guardrail' | 'fallback';
  intent: 'faq' | 'record_lookup' | 'legal_advice' | 'secrets';
  faqId: string | null;
  related: Array<{ id: string; title: string }>;
  links: Array<{ label: string; href: string }>;
  suggestions: string[];
  disclaimer: string;
};

export type ChatbotFeedbackView = {
  days: number;
  summary: Array<{ faqId: string | null; title: string | null; helpful: number; notHelpful: number; wrong: number; other: number; total: number }>;
  recent: Array<{ id: string; faqId: string | null; category: string; feedback: string; createdAt: string }>;
};
