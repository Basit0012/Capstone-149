/**
 * Structured on-site inspection record (SRS 6.5, 13.3).
 *
 * The checklist is a workflow aid for recording what the officer examined.
 * It does not encode statutory tolerances: the officer records the MPE they
 * applied and their measured values, and the officer's result is what counts.
 */

export const CHECKLIST_ITEMS = [
  { key: 'identityMatches', label: 'Make, model and serial number match the application' },
  { key: 'sealsIntact', label: 'Previous verification seals present and not tampered' },
  { key: 'markingsLegible', label: 'Display, markings and data plate legible' },
  { key: 'levelling', label: 'Levelling device present and instrument level' },
  { key: 'zeroAndTare', label: 'Zero-setting and tare operate correctly' },
  { key: 'loadTest', label: 'Load test results within the applied MPE' },
  { key: 'repeatability', label: 'Repeatability within the applied MPE' },
  { key: 'eccentricity', label: 'Eccentric loading within the applied MPE (if applicable)' },
] as const;

export type ChecklistKey = (typeof CHECKLIST_ITEMS)[number]['key'];
export const CHECKLIST_KEYS = CHECKLIST_ITEMS.map((i) => i.key) as [ChecklistKey, ...ChecklistKey[]];
export const CHECKLIST_ANSWERS = ['pass', 'fail', 'na'] as const;
export type ChecklistAnswer = (typeof CHECKLIST_ANSWERS)[number];

export const OBSERVATION_FIELDS = [
  { key: 'referenceStandards', label: 'Reference standards used', required: true },
  { key: 'mpeApplied', label: 'MPE applied', required: true },
  { key: 'zeroError', label: 'Zero error', required: false },
  { key: 'maxLoadError', label: 'Error at maximum load', required: false },
  { key: 'repeatabilitySpread', label: 'Repeatability (max - min)', required: false },
  { key: 'eccentricityError', label: 'Largest eccentric loading error', required: false },
  { key: 'sealNumber', label: 'New seal / stamp number', required: false },
] as const;

export type ObservationKey = (typeof OBSERVATION_FIELDS)[number]['key'];
export const OBSERVATION_KEYS = OBSERVATION_FIELDS.map((f) => f.key) as [ObservationKey, ...ObservationKey[]];

export const MAX_PHOTOS = 10;
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type PhotoType = (typeof PHOTO_TYPES)[number];

export type InspectionDraftState = {
  inspectionDate: string | null;
  result: 'PASS' | 'FAIL' | null;
  remarks: string;
  checklist: Partial<Record<string, ChecklistAnswer>>;
  observations: Partial<Record<string, string>>;
  photoCount: number;
};

export type CompletenessIssue = { path: string; message: string };

/**
 * Everything that must be true before an officer can submit. Returned as
 * field-level issues so the inspection form can point at each gap.
 * (The database re-checks date, result, remarks-on-FAIL and photos.)
 */
export function inspectionCompleteness(d: InspectionDraftState): CompletenessIssue[] {
  const issues: CompletenessIssue[] = [];
  if (!d.inspectionDate) issues.push({ path: 'inspectionDate', message: 'Enter the inspection date' });
  if (!d.result) issues.push({ path: 'result', message: 'Select PASS or FAIL' });

  for (const item of CHECKLIST_ITEMS) {
    if (!d.checklist[item.key]) issues.push({ path: `checklist.${item.key}`, message: `Answer: ${item.label}` });
  }
  for (const field of OBSERVATION_FIELDS) {
    if (field.required && !d.observations[field.key]?.trim()) {
      issues.push({ path: `observations.${field.key}`, message: `${field.label} is required` });
    }
  }

  const failedItems = CHECKLIST_ITEMS.filter((i) => d.checklist[i.key] === 'fail');
  if (d.result === 'PASS' && failedItems.length > 0) {
    issues.push({
      path: 'result',
      message: `A PASS result cannot have failed checklist items (${failedItems.map((i) => i.key).join(', ')})`,
    });
  }
  if (d.result === 'FAIL' && !d.remarks.trim()) {
    issues.push({ path: 'remarks', message: 'Explain the reason for failure in remarks' });
  }
  if (d.photoCount < 1) issues.push({ path: 'photos', message: 'Add at least one photograph of the instrument' });
  return issues;
}

/** Identifies JPEG / PNG / WebP from file signature bytes, ignoring the declared type. */
export function sniffImageType(head: Uint8Array): PhotoType | null {
  const b = head;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (
    b.length >= 8 &&
    b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
    b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    b.length >= 12 &&
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && // RIFF
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 // WEBP
  ) {
    return 'image/webp';
  }
  return null;
}

export const PHOTO_EXTENSION: Record<PhotoType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** Object path for an inspection photo: <applicationId>/<inspectionId>/<uuid>.<ext> */
export function photoPath(applicationId: string, inspectionId: string, fileId: string, type: PhotoType): string {
  return `${applicationId}/${inspectionId}/${fileId}.${PHOTO_EXTENSION[type]}`;
}

export function isPhotoPathFor(path: string, applicationId: string, inspectionId: string): boolean {
  const re = new RegExp(`^${applicationId}/${inspectionId}/${UUID}\\.(jpg|png|webp)$`);
  return re.test(path);
}
