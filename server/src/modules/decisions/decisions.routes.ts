import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import type { AuditRepository } from '../../deps.js';
import { DECISIONS } from '../../domain/decision.js';
import { forbidden, notFound, unauthenticated } from '../../lib/errors.js';
import { requireApprover, requireRole } from '../../middleware/auth.js';
import { parse, text, uuidParam, viewerOf } from '../../lib/validate.js';
import type { ApplicationRepository } from '../../deps.js';
import type { DecisionService } from './decision.service.js';

const decisionSchema = z
  .object({
    decision: z.enum(DECISIONS, 'Select APPROVED or REJECTED'),
    reason: text(2000).default(''),
  })
  .strict()
  .refine((v) => v.decision !== 'REJECTED' || v.reason.length >= 10, {
    message: 'Give the reason for rejection (at least 10 characters); the merchant will see it',
    path: ['reason'],
  });

/** Admins (who supervise every case) and anyone holding approval authority. */
const reviewers: RequestHandler = (req, _res, next) => {
  if (!req.auth) throw unauthenticated();
  if (req.auth.role !== 'admin' && !req.auth.canApprove) throw forbidden('You do not hold approval authority');
  next();
};

/** Mounted under /applications. */
export function decisionsRouter(
  service: DecisionService,
  audit: AuditRepository,
  applications: ApplicationRepository
): Router {
  const router = Router();

  router.get('/:id/review', reviewers, async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    res.json({ data: await service.review(viewerOf(req), id) });
  });

  router.post('/:id/decision', requireApprover, async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const { decision, reason } = parse(decisionSchema, req.body);
    res.json({ data: await service.decide(viewerOf(req), id, decision, reason || null) });
  });

  /** Full audit trail of one case, including inspection and certificate events. */
  router.get('/:id/audit', requireRole('admin'), async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    if (!(await applications.getById(viewerOf(req), id))) throw notFound('Application not found');
    res.json({ data: await audit.caseTrail(id) });
  });

  return router;
}
