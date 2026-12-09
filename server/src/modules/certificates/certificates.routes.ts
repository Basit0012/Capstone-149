import { Router } from 'express';
import { z } from 'zod';
import { CERTIFICATE_STATUSES } from '../../domain/certificate.js';
import { requireApprover, requireRole } from '../../middleware/auth.js';
import { paginationQuery, parse, text, uuidParam, viewerOf } from '../../lib/validate.js';
import type { CertificateService } from './certificate.service.js';

const listQuery = paginationQuery
  .extend({
    status: z
      .string()
      .transform((v) => v.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean))
      .pipe(z.array(z.enum(CERTIFICATE_STATUSES)).max(CERTIFICATE_STATUSES.length))
      .optional(),
    q: text(20).optional(),
    expiringWithinDays: z.coerce.number().int().min(0).max(365).optional(),
  })
  .strict();

const revokeSchema = z
  .object({ reason: text(2000).min(10, 'Give the reason for revocation (at least 10 characters)') })
  .strict();

/** /certificates: merchants see their own, officers those they inspected or issued, admins all (RLS). */
export function certificatesRouter(service: CertificateService): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const { status, q, ...rest } = parse(listQuery, req.query);
    res.json(await service.list(viewerOf(req), { ...rest, statuses: status, search: q }));
  });

  router.get('/:id', async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    res.json({ data: await service.get(viewerOf(req), id) });
  });

  /** Short-lived signed download URL (the PDF is generated on first request if needed). */
  router.get('/:id/pdf', async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    res.set('Cache-Control', 'no-store');
    res.json({ data: await service.documentUrl(viewerOf(req), id) });
  });

  router.post('/:id/revoke', requireRole('admin'), async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const { reason } = parse(revokeSchema, req.body);
    res.json({ data: await service.revoke(viewerOf(req), id, reason) });
  });

  return router;
}

/** POST /applications/:id/certificate (approvers). */
export function issueCertificateRouter(service: CertificateService): Router {
  const router = Router();
  router.post('/:id/certificate', requireApprover, async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    if (req.body && Object.keys(req.body).length > 0) {
      // Everything on a certificate comes from the approved record; nothing is client-supplied.
      parse(z.object({}).strict(), req.body);
    }
    res.status(201).json({ data: await service.issue(viewerOf(req), id) });
  });
  return router;
}
