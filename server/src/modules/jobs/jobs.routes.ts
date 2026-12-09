import { Router } from 'express';
import { z } from 'zod';
import { JOB_NAMES, type JobRunner } from '../../jobs/runner.js';
import { parse, viewerOf } from '../../lib/validate.js';

const params = z.object({ name: z.enum(JOB_NAMES as [string, ...string[]], 'Unknown job') });

/** Admin view of scheduled jobs (mounted under /admin/jobs behind requireRole('admin')). */
export function jobsRouter(runner: JobRunner): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    res.json({ data: await runner.status() });
  });

  /** Run a job now. Both jobs are idempotent, so this is always safe. */
  router.post('/:name/run', async (req, res) => {
    const { name } = parse(params, req.params);
    const result = await runner.run(name as (typeof JOB_NAMES)[number], 'manual', viewerOf(req).userId);
    res.json({ data: { name, result } });
  });

  return router;
}
