/**
 * Curated FAQ for the MetriVerify assistant.
 *
 * Every answer the chatbot gives comes from here (optionally reworded by an
 * LLM that sees only these entries). Rules for editing:
 * - Describe how MetriVerify works. Do not state legal limits, tolerances,
 *   fees or penalties: those depend on the instrument class and current
 *   rules, and the chatbot must not read as legal advice.
 * - Never include personal data, real certificate numbers or secrets.
 * - Keep ids stable: feedback is stored against them.
 */
import type { UserRole } from '../../types/domain.js';

export type Audience = 'public' | UserRole;

export type FaqEntry = {
  id: string;
  title: string;
  /** Who the entry is mainly for. 'public' entries are shown to everyone. */
  audience: readonly Audience[];
  /** Words and short phrases that signal this topic (lower case). */
  keywords: readonly string[];
  answer: string;
  /** In-app pages that help, as client routes. */
  links?: readonly { label: string; href: string }[];
};

export const OFFICIAL_SOURCES_NOTE =
  'For legal requirements, tolerances or fees, check the Legal Metrology Act, 2009, the rules made under it, ' +
  'or ask your Legal Metrology office.';

export const FAQ: readonly FaqEntry[] = [
  {
    id: 'what-is-metriverify',
    title: 'What is MetriVerify?',
    audience: ['public'],
    keywords: ['metriverify', 'what is', 'about', 'platform', 'purpose', 'who', 'overview'],
    answer:
      'MetriVerify manages the verification of weighing and measuring instruments used in trade. ' +
      'Merchants register instruments and apply for verification, the directorate assigns an officer, ' +
      'the officer inspects the instrument, an approver decides, and approved instruments get a ' +
      'digitally signed certificate with a QR code that anyone can check.',
  },
  {
    id: 'verify-certificate',
    title: 'How do I check a certificate is genuine?',
    audience: ['public'],
    keywords: ['verify', 'genuine', 'fake', 'real', 'check certificate', 'scan', 'qr', 'authentic', 'forged', 'tamper', 'customer'],
    answer:
      'Scan the QR code on the certificate with your phone camera. It opens the MetriVerify verification ' +
      'page, which shows whether the certificate is valid, expiring soon, expired, revoked or replaced. ' +
      'Without the QR code, open the Verify page and enter the certificate number together with the ' +
      "instrument's serial number. If the page says the certificate could not be verified, do not rely on it.",
    links: [{ label: 'Verify a certificate', href: '/verify' }],
  },
  {
    id: 'qr-security',
    title: 'How does the QR code prevent forgery?',
    audience: ['public'],
    keywords: ['hmac', 'signature', 'signed', 'security', 'forgery', 'copy', 'secure', 'cryptographic', 'seal'],
    answer:
      'Each certificate is signed by the MetriVerify server with a secret key that never leaves the server. ' +
      'The QR code carries that signature. When it is scanned, the server checks the signature and reads the ' +
      "certificate's live status, so an edited or invented certificate fails the check, and a revoked or " +
      'expired one is shown as such even if the paper copy looks fine.',
  },
  {
    id: 'certificate-statuses',
    title: 'What do the certificate statuses mean?',
    audience: ['public'],
    keywords: ['status', 'valid', 'expiring', 'expired', 'revoked', 'superseded', 'replaced', 'meaning', 'invalid'],
    answer:
      'Valid: in force. Expiring soon: in force, but expires within 30 days, so reverification is due. ' +
      'Expired: past its expiry date. Revoked: withdrawn by the directorate. Superseded: replaced by a newer ' +
      'certificate for the same instrument. Only valid and expiring-soon certificates are in force.',
  },
  {
    id: 'register-instrument',
    title: 'How do I register an instrument?',
    audience: ['merchant'],
    keywords: ['register', 'add instrument', 'new instrument', 'scale', 'weighing', 'device', 'serial', 'balance', 'dispenser'],
    answer:
      'Sign in as a merchant, open Instruments and choose Register instrument. Enter the type, manufacturer, ' +
      'model, serial number, capacity, accuracy class, location and jurisdiction. A serial number can be ' +
      'registered only once per manufacturer. You can edit the ' +
      'details until the instrument has a certificate or an open application.',
    links: [{ label: 'My instruments', href: '/instruments' }],
  },
  {
    id: 'apply-verification',
    title: 'How do I apply for verification?',
    audience: ['merchant'],
    keywords: ['apply', 'application', 'request verification', 'submit', 'verification', 'how to get certificate', 'get verified'],
    answer:
      'Open the instrument and choose Apply for verification, then pick the verification type (initial, ' +
      'periodic, reverification or repair). You can have one open application per instrument. You can follow ' +
      'its progress on the Applications page.',
    links: [{ label: 'My applications', href: '/applications' }],
  },
  {
    id: 'application-statuses',
    title: 'What do the application statuses mean?',
    audience: ['merchant', 'officer', 'lab', 'admin'],
    keywords: ['application status', 'status', 'mean', 'submitted', 'assigned', 'inspected', 'approved', 'issued', 'progress', 'stage', 'workflow', 'lifecycle', 'track'],
    answer:
      'Submitted: waiting for the directorate to assign an officer. Assigned: an officer will inspect the ' +
      'instrument. Inspected: the inspection is recorded and waiting for a decision. Approved: a certificate ' +
      'will be issued. Certificate issued: done. Rejected: see the reason on the application; you can fix the ' +
      'problem and resubmit.',
  },
  {
    id: 'rejected-resubmit',
    title: 'My application was rejected. What now?',
    audience: ['merchant'],
    keywords: ['rejected', 'rejection', 'resubmit', 'declined', 'failed', 'refused', 'try again', 'reason'],
    answer:
      'Open the application to read the reason given by the approver. Fix the problem (for example, have the ' +
      'instrument repaired or correct its details), then choose Resubmit on the application. It goes back to ' +
      'the directorate as a new attempt and the earlier attempt stays on record.',
    links: [{ label: 'My applications', href: '/applications' }],
  },
  {
    id: 'expiry-reminders',
    title: 'Will I be reminded before a certificate expires?',
    audience: ['merchant'],
    keywords: ['reminder', 'remind', 'notification', 'expire', 'expiry', 'renew', 'renewal', 'due', 'alert', 'days before'],
    answer:
      'Yes. MetriVerify checks certificates every day and adds a reminder to your Reminders inbox 30 days and ' +
      '15 days before expiry, and on the expiry date. Reminders currently appear in the app only, not by email ' +
      'or SMS. To renew, apply for reverification of the instrument before the certificate expires.',
    links: [{ label: 'Reminders', href: '/reminders' }],
  },
  {
    id: 'download-certificate',
    title: 'How do I download my certificate?',
    audience: ['merchant'],
    keywords: ['download', 'pdf', 'print', 'certificate copy', 'get certificate', 'certificate file'],
    answer:
      'Open Certificates and choose the certificate, then Download PDF. The PDF includes the QR code. Download ' +
      'links are short-lived, so download again whenever you need a fresh copy.',
    links: [{ label: 'My certificates', href: '/certificates' }],
  },
  {
    id: 'officer-inspection',
    title: 'How do I record an inspection?',
    audience: ['officer'],
    keywords: ['inspection', 'inspect', 'record', 'checklist', 'observations', 'draft', 'site visit', 'queue', 'assigned to me'],
    answer:
      'Open the application from your queue and choose Record inspection. Fill in the checklist and ' +
      'observations, including the reference standards used and the error limits applied, attach photographs ' +
      'and give a pass or fail result. You can save a draft and submit when complete; the form tells you what ' +
      'is still missing.',
  },
  {
    id: 'inspection-photos',
    title: 'What photographs are required?',
    audience: ['officer'],
    keywords: ['photo', 'photograph', 'picture', 'image', 'evidence', 'upload', 'camera'],
    answer:
      'At least one photograph is required to submit an inspection, and up to 10 can be attached. Use JPEG, PNG ' +
      'or WebP, at most 10 MB each. Photograph the instrument, its serial plate and the seals.',
  },
  {
    id: 'error-limits',
    title: 'What error limits should be applied?',
    audience: ['officer', 'lab'],
    keywords: ['mpe', 'maximum permissible error', 'tolerance', 'limit', 'accuracy class', 'class', 'eccentric', 'repeatability', 'zero error', 'oiml'],
    answer:
      'MetriVerify does not set error limits. Apply the limits prescribed for the instrument type and accuracy ' +
      'class under the applicable Legal Metrology rules, and record the limits you applied and the reference ' +
      'standards you used in the inspection form.',
  },
  {
    id: 'separation-of-duties',
    title: 'Why can I not approve this application?',
    audience: ['officer', 'admin'],
    keywords: ['approve', 'approval', 'decide', 'decision', 'approver', 'cannot approve', 'separation', 'conflict', 'issue certificate'],
    answer:
      'Decisions are made by users with approval authority. The officer who inspected an application can never ' +
      'decide it or issue its certificate, and officer approvers can only decide applications in their own ' +
      'jurisdiction. Approval needs a submitted passing inspection and, if a lab was assigned, its report.',
  },
  {
    id: 'lab-reports',
    title: 'How do labs submit reports?',
    audience: ['lab'],
    keywords: ['lab', 'laboratory', 'report', 'test report', 'calibration', 'lab assignment'],
    answer:
      'Lab users see their work on the Lab assignments page. Open the assignment, record the test results and ' +
      'submit the report. The approver sees it alongside the officer inspection.',
  },
  {
    id: 'admin-assign',
    title: 'How do I assign an officer or lab?',
    audience: ['admin'],
    keywords: ['assign', 'assignment', 'allocate', 'officer', 'reassign', 'jurisdiction', 'submitted applications'],
    answer:
      'Open a submitted application and choose Assign officer. Only active officers from the instrument’s ' +
      'jurisdiction are offered. Once assigned, you can reassign the officer or also assign an accredited lab.',
  },
  {
    id: 'accounts',
    title: 'How do I get an account or reset my password?',
    audience: ['public'],
    keywords: ['account', 'sign up', 'signup', 'register account', 'login', 'log in', 'password', 'forgot', 'reset', 'locked', 'suspended'],
    answer:
      'Merchants can create their own account from the sign-up page. Officer, lab and admin accounts are ' +
      'created by an administrator. If you forgot your password, use Forgot password on the sign-in page. ' +
      'Suspended accounts must contact their administrator.',
  },
  {
    id: 'privacy',
    title: 'Can the assistant see my records?',
    audience: ['public'],
    keywords: ['privacy', 'my data', 'records', 'personal', 'see my', 'access my', 'store', 'chat history', 'ai'],
    answer:
      'No. The assistant answers general questions from a fixed help library and does not look up your ' +
      'instruments, applications or certificates. Conversations are not stored. Use the app pages to see your ' +
      'own records.',
  },
];

export const FAQ_BY_ID: ReadonlyMap<string, FaqEntry> = new Map(FAQ.map((e) => [e.id, e]));

export function isVisibleTo(entry: FaqEntry, role: UserRole | null): boolean {
  return entry.audience.includes('public') || (role !== null && entry.audience.includes(role));
}

export const STARTER_QUESTIONS: Record<'public' | UserRole, readonly string[]> = {
  public: ['How do I check a certificate is genuine?', 'What do the certificate statuses mean?', 'What is MetriVerify?'],
  merchant: [
    'How do I apply for verification?',
    'Will I be reminded before a certificate expires?',
    'My application was rejected. What now?',
  ],
  officer: ['How do I record an inspection?', 'What photographs are required?', 'Why can I not approve this application?'],
  lab: ['How do labs submit reports?', 'What error limits should be applied?', 'What do the application statuses mean?'],
  admin: ['How do I assign an officer or lab?', 'Why can I not approve this application?', 'What do the application statuses mean?'],
};
