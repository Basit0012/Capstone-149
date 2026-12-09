import { Router } from 'express';
import { z } from 'zod';
import {
  CHECKLIST_ANSWERS,
  CHECKLIST_ITEMS,
  CHECKLIST_KEYS,
  MAX_PHOTO_BYTES,
  MAX_PHOTOS,
  OBSERVATION_FIELDS,
  OBSERVATION_KEYS,
  PHOTO_TYPES,
} from '../../domain/inspection.js';
import { requireRole } from '../../middleware/auth.js';
import { rateLimiters } from '../../middleware/rate-limit.js';
import { parse, text, uuidParam, viewerOf } from '../../lib/validate.js';
import type { InspectionService } from './inspection.service.js';

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)), 'Enter a real date');

// Drafts may be partial; completeness is checked on submit.
const draftSchema = z
  .object({
    inspectionDate: isoDate.nullable().default(null),
    result: z.enum(['PASS', 'FAIL']).nullable().default(null),
    remarks: text(4000).default(''),
    checklist: z.partialRecord(z.enum(CHECKLIST_KEYS), z.enum(CHECKLIST_ANSWERS)).default({}),
    observations: z.partialRecord(z.enum(OBSERVATION_KEYS), text(200)).default({}),
  })
  .strict();

const uploadSchema = z
  .object({
    contentType: z.enum(PHOTO_TYPES, 'Photos must be JPEG, PNG or WebP'),
    sizeBytes: z.number().int().min(1).max(MAX_PHOTO_BYTES, 'Photos must be 10 MB or smaller'),
  })
  .strict();

const attachSchema = z
  .object({
    path: z.string().min(10).max(200),
    caption: text(240).default(''),
    capturedAt: z.iso.datetime({ offset: true }).nullable().default(null),
  })
  .strict();

const photoParams = uuidParam.extend({ photoId: z.uuid() });

/** On-site inspection for the current attempt, mounted under /applications. */
export function inspectionsRouter(service: InspectionService): Router {
  const router = Router();

  // Anyone who can see the case can read its inspection (RLS hides drafts from non-owners).
  router.get('/:id/inspection', async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    res.json({ data: await service.view(viewerOf(req), id) });
  });

  router.put('/:id/inspection', requireRole('officer'), async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const draft = parse(draftSchema, req.body);
    res.json({ data: await service.saveDraft(viewerOf(req), id, draft) });
  });

  router.post('/:id/inspection/photo-uploads', requireRole('officer'), rateLimiters.uploads(), async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const file = parse(uploadSchema, req.body);
    res.status(201).json({ data: await service.prepareUpload(viewerOf(req), id, file) });
  });

  router.post('/:id/inspection/photos', requireRole('officer'), async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const body = parse(attachSchema, req.body);
    res.status(201).json({ data: await service.attachPhoto(viewerOf(req), id, body) });
  });

  router.delete('/:id/inspection/photos/:photoId', requireRole('officer'), async (req, res) => {
    const { id, photoId } = parse(photoParams, req.params);
    res.json({ data: await service.removePhoto(viewerOf(req), id, photoId) });
  });

  router.post('/:id/inspection/submit', requireRole('officer'), async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    res.json({ data: await service.submit(viewerOf(req), id) });
  });

  return router;
}

/** Static form definition so the client renders the same checklist the API validates. */
export function inspectionReferenceRouter(): Router {
  const router = Router();
  router.get('/inspection-form', (_req, res) => {
    res.json({
      data: {
        checklist: CHECKLIST_ITEMS,
        answers: CHECKLIST_ANSWERS,
        observations: OBSERVATION_FIELDS,
        photos: { maxCount: MAX_PHOTOS, maxBytes: MAX_PHOTO_BYTES, types: PHOTO_TYPES },
      },
    });
  });
  return router;
}
