import { Router } from 'express';
import { z } from 'zod';
import type { AuditRepository } from '../../deps.js';
import { AppError } from '../../lib/errors.js';
import { paginationQuery, parse, viewerOf } from '../../lib/validate.js';

const ENTITY_TYPES = ['application', 'inspection', 'instrument', 'certificate', 'profile', 'job'] as const;

const listQuery = paginationQuery
  .extend({
    // Exact action ("application.approved") or a prefix ending in "." ("application.").
    action: z.string().trim().regex(/^[a-z_.]{2,64}$/, 'Invalid action').optional(),
    entityType: z.enum(ENTITY_TYPES).optional(),
    entityId: z.uuid().optional(),
    actorId: z.uuid().optional(),
    from: z.iso.date('Use YYYY-MM-DD').optional(),
    to: z.iso.date('Use YYYY-MM-DD').optional(),
  })
  .strict();

const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString();

/** Admin audit log (mounted under /admin/audit-logs behind requireRole('admin')). */
export function auditRouter(audit: AuditRepository): Router {
  const router = Router();
  router.get('/', async (req, res) => {
    const q = parse(listQuery, req.query);
    if (q.from && q.to && q.from > q.to) {
      throw new AppError('VALIDATION_FAILED', 'The start date must be on or before the end date', [
        { path: 'from', message: 'Must be on or before "to"' },
      ]);
    }
    res.json(
      await audit.list(viewerOf(req), {
        ...q,
        from: q.from ? `${q.from}T00:00:00Z` : undefined,
        // "to" is inclusive of the whole day.
        to: q.to ? nextDay(q.to) : undefined,
      })
    );
  });
  return router;
}
