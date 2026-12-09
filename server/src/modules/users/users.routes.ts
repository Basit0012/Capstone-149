import { Router } from 'express';
import { z } from 'zod';
import type { JurisdictionRepository, ProfileRepository, UserAdminService } from '../../deps.js';
import { AppError, forbidden, notFound } from '../../lib/errors.js';
import { authOf, paginationQuery, parse, text, uuidParam } from '../../lib/validate.js';
import { ACCOUNT_STATUSES, STAFF_ROLES, USER_ROLES } from '../../types/domain.js';

const listQuery = paginationQuery.extend({
  role: z.enum(USER_ROLES).optional(),
  jurisdictionId: z.uuid().optional(),
  q: text(80).optional(),
});

const inviteSchema = z
  .object({
    email: z.string().trim().toLowerCase().max(254).pipe(z.email('Enter a valid email address')),
    fullName: text(120).min(2, 'Enter the full name'),
    role: z.enum(STAFF_ROLES),
    canApprove: z.boolean().default(false),
    jurisdictionId: z.uuid('Select a jurisdiction'),
    organization: text(160).default(''),
  })
  .strict()
  .refine((v) => !v.canApprove || v.role === 'admin' || v.role === 'officer', {
    message: 'Only administrators or officers can hold approval authority',
    path: ['canApprove'],
  });

const accessSchema = z
  .object({
    role: z.enum(USER_ROLES),
    canApprove: z.boolean(),
    jurisdictionId: z.uuid().nullable(),
    accountStatus: z.enum(ACCOUNT_STATUSES),
  })
  .strict()
  .refine((v) => !v.canApprove || v.role === 'admin' || v.role === 'officer', {
    message: 'Only administrators or officers can hold approval authority',
    path: ['canApprove'],
  })
  .refine((v) => !(v.role === 'officer' || v.role === 'lab') || v.jurisdictionId !== null, {
    message: 'Officers and laboratories must have a jurisdiction',
    path: ['jurisdictionId'],
  });

type Deps = {
  profiles: ProfileRepository;
  users: UserAdminService;
  jurisdictions: JurisdictionRepository;
  setPasswordUrl: string;
};

/** Admin-only user and role administration. Mounted behind requireRole('admin'). */
export function usersRouter({ profiles, users, jurisdictions, setPasswordUrl }: Deps): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const q = parse(listQuery, req.query);
    const result = await profiles.list({
      role: q.role,
      jurisdictionId: q.jurisdictionId,
      search: q.q || undefined,
      page: q.page,
      pageSize: q.pageSize,
    });
    res.json(result);
  });

  router.get('/:id', async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const profile = await profiles.getById(id);
    if (!profile) throw notFound('User not found');
    res.json({ data: profile });
  });

  /** Invite a staff member (officer, lab, admin). Merchants self-register instead. */
  router.post('/', async (req, res) => {
    const body = parse(inviteSchema, req.body);
    if (!(await jurisdictions.exists(body.jurisdictionId))) {
      throw new AppError('VALIDATION_FAILED', 'Unknown or inactive jurisdiction', [
        { path: 'jurisdictionId', message: 'Select an active jurisdiction' },
      ]);
    }
    const profile = await users.inviteStaff(authOf(req).userId, { ...body, redirectTo: setPasswordUrl });
    res.status(201).json({ data: profile });
  });

  router.patch('/:id/access', async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const body = parse(accessSchema, req.body);
    const actor = authOf(req);
    if (id === actor.userId) throw forbidden('Administrators cannot change their own access');
    if (body.jurisdictionId && !(await jurisdictions.exists(body.jurisdictionId))) {
      throw new AppError('VALIDATION_FAILED', 'Unknown or inactive jurisdiction', [
        { path: 'jurisdictionId', message: 'Select an active jurisdiction' },
      ]);
    }
    const profile = await profiles.updateAccess(actor.userId, id, body);
    res.json({ data: profile });
  });

  return router;
}
