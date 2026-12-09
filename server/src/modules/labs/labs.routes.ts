import { Router } from 'express';
import { z } from 'zod';
import type { LabRepository } from '../../deps.js';
import { requireRole } from '../../middleware/auth.js';
import { notFound } from '../../lib/errors.js';
import { paginationQuery, parse, text, uuidParam, viewerOf } from '../../lib/validate.js';

const listQuery = paginationQuery.extend({ status: z.enum(['ASSIGNED', 'REPORTED']).optional() });

const reportSchema = z
  .object({
    findings: text(4000).min(10, 'Describe the findings (at least 10 characters)'),
    result: z.enum(['PASS', 'FAIL'], 'Select PASS or FAIL'),
    measurements: z
      .record(z.string().regex(/^[A-Za-z][A-Za-z0-9_ ]{0,39}$/, 'Invalid measurement name'), text(200))
      .refine((m) => Object.keys(m).length <= 30, 'At most 30 measurements')
      .default({}),
  })
  .strict();

/** Accredited laboratory cases (labs: their own; admins: all). */
export function labsRouter(labs: LabRepository): Router {
  const router = Router();
  router.use(requireRole('lab', 'admin'));

  router.get('/', async (req, res) => {
    const q = parse(listQuery, req.query);
    res.json(await labs.list(viewerOf(req), q));
  });

  router.get('/:id', async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const assignment = await labs.getById(viewerOf(req), id);
    if (!assignment) throw notFound('Lab assignment not found');
    res.json({ data: assignment });
  });

  router.post('/:id/report', requireRole('lab'), async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const report = parse(reportSchema, req.body);
    const viewer = viewerOf(req);
    await labs.submitReport(viewer.userId, id, report);
    res.status(201).json({ data: await labs.getById(viewer, id) });
  });

  return router;
}
