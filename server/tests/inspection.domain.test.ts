import { describe, expect, it } from 'vitest';
import {
  CHECKLIST_KEYS,
  inspectionCompleteness,
  isPhotoPathFor,
  photoPath,
  sniffImageType,
  type InspectionDraftState,
} from '../src/domain/inspection.js';

const APP = '0a0a0a0a-0000-4000-8000-000000000001';
const INS = '0b0b0b0b-0000-4000-8000-000000000002';
const FILE = '0c0c0c0c-0000-4000-8000-000000000003';

const complete = (): InspectionDraftState => ({
  inspectionDate: '2026-12-08',
  result: 'PASS',
  remarks: '',
  checklist: Object.fromEntries(CHECKLIST_KEYS.map((k) => [k, 'pass'])),
  observations: { referenceStandards: 'F1 weights set #4471', mpeApplied: '±5 g' },
  photoCount: 1,
});

describe('inspection completeness', () => {
  it('accepts a complete PASS inspection', () => {
    expect(inspectionCompleteness(complete())).toEqual([]);
  });

  it('lists every gap of an empty draft', () => {
    const issues = inspectionCompleteness({
      inspectionDate: null,
      result: null,
      remarks: '',
      checklist: {},
      observations: {},
      photoCount: 0,
    });
    const paths = issues.map((i) => i.path);
    expect(paths).toContain('inspectionDate');
    expect(paths).toContain('result');
    expect(paths).toContain('photos');
    expect(paths).toContain('observations.referenceStandards');
    for (const k of CHECKLIST_KEYS) expect(paths).toContain(`checklist.${k}`);
  });

  it('accepts not-applicable checklist answers', () => {
    const d = complete();
    d.checklist.eccentricity = 'na';
    expect(inspectionCompleteness(d)).toEqual([]);
  });

  it('rejects PASS with a failed checklist item', () => {
    const d = complete();
    d.checklist.sealsIntact = 'fail';
    expect(inspectionCompleteness(d)).toEqual([
      { path: 'result', message: 'A PASS result cannot have failed checklist items (sealsIntact)' },
    ]);
  });

  it('requires remarks on FAIL', () => {
    const d = { ...complete(), result: 'FAIL' as const };
    expect(inspectionCompleteness(d).map((i) => i.path)).toEqual(['remarks']);
    expect(inspectionCompleteness({ ...d, remarks: 'Repeatability spread 12 g exceeds MPE' })).toEqual([]);
  });

  it('treats whitespace-only observations as missing', () => {
    const d = complete();
    d.observations.mpeApplied = '   ';
    expect(inspectionCompleteness(d).map((i) => i.path)).toEqual(['observations.mpeApplied']);
  });
});

describe('image signature sniffing', () => {
  const bytes = (...b: number[]) => new Uint8Array([...b, ...new Array(16).fill(0)]);

  it('recognises JPEG, PNG and WebP', () => {
    expect(sniffImageType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(sniffImageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe('image/png');
    expect(sniffImageType(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50))).toBe('image/webp');
  });

  it('rejects other content regardless of extension', () => {
    expect(sniffImageType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg">'))).toBeNull();
    expect(sniffImageType(new TextEncoder().encode('%PDF-1.7'))).toBeNull();
    expect(sniffImageType(bytes(0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x41, 0x56, 0x49, 0x20))).toBeNull(); // AVI
    expect(sniffImageType(new Uint8Array([0xff, 0xd8]))).toBeNull();
  });
});

describe('photo paths', () => {
  it('builds and recognises namespaced paths', () => {
    const p = photoPath(APP, INS, FILE, 'image/png');
    expect(p).toBe(`${APP}/${INS}/${FILE}.png`);
    expect(isPhotoPathFor(p, APP, INS)).toBe(true);
  });

  it('rejects paths for other cases or with traversal', () => {
    const other = '0d0d0d0d-0000-4000-8000-000000000004';
    expect(isPhotoPathFor(`${other}/${INS}/${FILE}.png`, APP, INS)).toBe(false);
    expect(isPhotoPathFor(`${APP}/${INS}/../${FILE}.png`, APP, INS)).toBe(false);
    expect(isPhotoPathFor(`${APP}/${INS}/${FILE}.svg`, APP, INS)).toBe(false);
    expect(isPhotoPathFor(`${APP}/${INS}/${FILE}.png/extra`, APP, INS)).toBe(false);
  });
});
