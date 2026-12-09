import { Router } from 'express';
import { z } from 'zod';
import type { ProfileRepository } from '../../deps.js';
import { notFound } from '../../lib/errors.js';
import { authOf, parse, text } from '../../lib/validate.js';

const selfUpdateSchema = z
  .object({
    fullName: text(120).min(2, 'Enter your full name').optional(),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9 -]{7,20}$/, 'Enter a valid phone number')
      .nullable()
      .optional(),
    organization: text(160).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');

/** The signed-in user's own profile. Role/permission fields are read-only here. */
export function meRouter(profiles: ProfileRepository): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const profile = await profiles.getById(authOf(req).userId);
    if (!profile) throw notFound('Profile not found');
    res.json({ data: profile });
  });

  router.patch('/', async (req, res) => {
    const patch = parse(selfUpdateSchema, req.body);
    const profile = await profiles.updateSelf(authOf(req).userId, patch);
    res.json({ data: profile });
  });

  return router;
}
