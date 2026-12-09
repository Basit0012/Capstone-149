import { Router } from 'express';
import { z } from 'zod';
import type { ApplicationRepository, AssignmentRepository } from '../../deps.js';
import { requireRole } from '../../middleware/auth.js';
import { notFound } from '../../lib/errors.js';
import { parse, uuidParam, viewerOf } from '../../lib/validate.js';

const assigneeQuery = z.object({ role: z.enum(['officer', 'lab']).default('officer') });
const assignOfficerSchema = z.object({ officerId: z.uuid('Select an officer') }).strict();
const assignLabSchema = z.object({ labUserId: z.uuid('Select a laboratory') }).strict();

/**
 * Admin case assignment, mounted under /applications. Officers must match the
 * application's jurisdiction (checked in mv_assign_officer); every assignment
 * and re-assignment is audited.
 */
export function assignmentsRouter(assignments: AssignmentRepository, applications: ApplicationRepository): Router {
  const router = Router();
  router.use('/:id/assignees', requireRole('admin'));
  router.use('/:id/assign', requireRole('admin'));
  router.use('/:id/lab-assignments', requireRole('admin'));

  /** Eligible officers (same jurisdiction) or labs, least busy first. */
  router.get('/:id/assignees', async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const { role } = parse(assigneeQuery, req.query);
    // Confirms the application exists and is visible before listing staff.
    if (!(await applications.getById(viewerOf(req), id))) throw notFound('Application not found');
    res.json({ data: await assignments.eligibleAssignees(id, role) });
  });

  router.post('/:id/assign', async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const { officerId } = parse(assignOfficerSchema, req.body);
    const viewer = viewerOf(req);
    await assignments.assignOfficer(viewer.userId, id, officerId);
    res.json({ data: await applications.getById(viewer, id) });
  });

  router.post('/:id/lab-assignments', async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const { labUserId } = parse(assignLabSchema, req.body);
    const viewer = viewerOf(req);
    await assignments.assignLab(viewer.userId, id, labUserId);
    res.status(201).json({ data: await applications.getById(viewer, id) });
  });

  return router;
}
