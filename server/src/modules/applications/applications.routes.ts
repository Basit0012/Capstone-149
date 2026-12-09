import { Router } from 'express';
import { z } from 'zod';
import type { ApplicationRepository } from '../../deps.js';
import { APPLICATION_STATUSES } from '../../domain/workflow.js';
import { requireRole } from '../../middleware/auth.js';
import { notFound } from '../../lib/errors.js';
import { paginationQuery, parse, text, uuidParam, viewerOf } from '../../lib/validate.js';
import { VERIFICATION_TYPES } from '../../types/domain.js';

const booleanFlag = z.enum(['true', 'false']).transform((v) => v === 'true');

const listQuery = paginationQuery.extend({
  status: z
    .string()
    .transform((v) => v.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean))
    .pipe(z.array(z.enum(APPLICATION_STATUSES)).max(APPLICATION_STATUSES.length))
    .optional(),
  jurisdictionId: z.uuid().optional(),
  instrumentId: z.uuid().optional(),
  unassigned: booleanFlag.optional(),
  assignedToMe: booleanFlag.optional(),
  q: text(40).optional(),
  sort: z.enum(['newest', 'oldest']).default('newest'),
});

const createSchema = z
  .object({
    instrumentId: z.uuid('Select an instrument'),
    verificationType: z.enum(VERIFICATION_TYPES, 'Select the verification type'),
    notes: text(2000).default(''),
  })
  .strict();

const resubmitSchema = z
  .object({
    notes: text(2000).min(5, 'Describe what was corrected (at least 5 characters)'),
  })
  .strict();

/**
 * Verification applications. Status changes are never accepted from the
 * client: each transition has its own endpoint, and the database function
 * behind it enforces the state machine.
 */
export function applicationsRouter(applications: ApplicationRepository): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const q = parse(listQuery, req.query);
    res.json(
      await applications.list(viewerOf(req), {
        statuses: q.status,
        jurisdictionId: q.jurisdictionId,
        instrumentId: q.instrumentId,
        unassigned: q.unassigned,
        assignedToMe: q.assignedToMe,
        search: q.q || undefined,
        sort: q.sort,
        page: q.page,
        pageSize: q.pageSize,
      })
    );
  });

  router.get('/:id', async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const application = await applications.getById(viewerOf(req), id);
    if (!application) throw notFound('Application not found');
    res.json({ data: application });
  });

  router.post('/', requireRole('merchant'), async (req, res) => {
    const body = parse(createSchema, req.body);
    const created = await applications.create(viewerOf(req), body);
    res.status(201).location(`/api/v1/applications/${created.id}`).json({ data: created });
  });

  router.post('/:id/resubmit', requireRole('merchant'), async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const { notes } = parse(resubmitSchema, req.body);
    res.json({ data: await applications.resubmit(viewerOf(req), id, notes) });
  });

  return router;
}
