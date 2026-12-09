import { Router } from 'express';
import { z } from 'zod';
import { CERTIFICATE_NUMBER } from '../../domain/certificate.js';
import { parse } from '../../lib/validate.js';
import { rateLimiters } from '../../middleware/rate-limit.js';
import type { CertificateService } from '../certificates/certificate.service.js';

const params = z.object({
  certificateNumber: z
    .string()
    .trim()
    .toUpperCase()
    .regex(CERTIFICATE_NUMBER, 'Certificate numbers look like MV-2026-000123'),
});

const query = z
  .object({
    // Seal from the QR code, or the serial number read off the instrument.
    s: z.string().max(64).optional(),
    serial: z.string().trim().min(1).max(80).optional(),
  })
  .strict()
  .refine((q) => q.s !== undefined || q.serial !== undefined, {
    message: 'Scan the QR code, or enter the serial number printed on the instrument',
    path: ['serial'],
  });

/** Unauthenticated certificate verification (SRS 6.9). */
export function publicVerifyRouter(service: CertificateService): Router {
  const router = Router();
  router.get('/verify/:certificateNumber', rateLimiters.publicVerify(), async (req, res) => {
    const { certificateNumber } = parse(params, req.params);
    const { s, serial } = parse(query, req.query);
    res.set('Cache-Control', 'no-store');
    res.set('X-Robots-Tag', 'noindex');
    res.json({ data: await service.verify(certificateNumber, { signature: s, serial }) });
  });
  return router;
}
