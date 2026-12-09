import { Router } from 'express';
import { z } from 'zod';
import type { ReminderRepository, ReminderRow } from '../../deps.js';
import { effectiveStatus, todayInAppZone } from '../../domain/certificate.js';
import { requireRole } from '../../middleware/auth.js';
import { paginationQuery, parse, viewerOf } from '../../lib/validate.js';
import type { Reminder } from '../../types/domain.js';

const listQuery = paginationQuery
  .extend({ unread: z.enum(['true', 'false']).transform((v) => v === 'true').optional() })
  .strict();

const readSchema = z
  .object({ ids: z.array(z.uuid()).min(1).max(100).optional() })
  .strict();

export function toReminder(r: ReminderRow, today: string): Reminder {
  const cert = r.certificate
    ? (({ storedStatus, ...c }) => ({ ...c, status: effectiveStatus(storedStatus, c.expiryDate, today) }))(r.certificate)
    : null;
  const resolved = !cert || cert.status === 'SUPERSEDED' || cert.status === 'REVOKED';
  return { ...r, certificate: cert, resolved, action: resolved ? null : 'applyForReverification' };
}

/** Certificate expiry reminders: merchants see their own, admins all. */
export function remindersRouter(reminders: ReminderRepository): Router {
  const router = Router();
  router.use(requireRole('merchant', 'admin'));

  router.get('/', async (req, res) => {
    const q = parse(listQuery, req.query);
    const page = await reminders.list(viewerOf(req), q);
    const today = todayInAppZone();
    res.json({ data: page.data.map((r) => toReminder(r, today)), page: page.page, unreadCount: page.unreadCount });
  });

  /** Mark the given reminders (or, without ids, all unread ones) as read. */
  router.post('/read', requireRole('merchant'), async (req, res) => {
    const { ids } = parse(readSchema, req.body ?? {});
    const viewer = viewerOf(req);
    const updated = await reminders.markRead(viewer.userId, ids ?? null);
    const { unreadCount } = await reminders.list(viewer, { unread: true, page: 1, pageSize: 1 });
    res.json({ data: { updated, unreadCount } });
  });

  return router;
}
