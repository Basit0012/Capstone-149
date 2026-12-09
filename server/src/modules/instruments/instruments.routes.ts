import { Router } from 'express';
import { z } from 'zod';
import type { InstrumentRepository } from '../../deps.js';
import { requireRole } from '../../middleware/auth.js';
import { notFound } from '../../lib/errors.js';
import { paginationQuery, parse, text, uuidParam, viewerOf } from '../../lib/validate.js';
import { INSTRUMENT_STATUSES, INSTRUMENT_TYPES } from '../../types/domain.js';

const required = (max: number, label: string) => text(max).min(1, `${label} is required`);

const instrumentFields = {
  instrumentType: z.enum(INSTRUMENT_TYPES, 'Select the instrument type'),
  manufacturer: required(120, 'Manufacturer'),
  model: required(120, 'Model'),
  serialNumber: required(80, 'Serial number').regex(
    /^[A-Za-z0-9][A-Za-z0-9 ./_-]*$/,
    'Use letters, digits, spaces and . / _ - only'
  ),
  capacity: required(60, 'Capacity'),
  accuracyClass: text(40).default('Class III'),
  location: required(240, 'Location'),
  jurisdictionId: z.uuid('Select a jurisdiction'),
};

const createSchema = z.object(instrumentFields).strict();

// No defaults here: an omitted field must mean "unchanged", never "reset".
const updateSchema = z
  .object({ ...instrumentFields, accuracyClass: required(40, 'Accuracy class') })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'Provide at least one field to update');

const listQuery = paginationQuery.extend({
  status: z.enum(INSTRUMENT_STATUSES).optional(),
  jurisdictionId: z.uuid().optional(),
  q: text(80).optional(),
  sort: z.enum(['newest', 'oldest', 'serial']).default('newest'),
});

/**
 * Instrument registry. Merchants register and edit their own instruments;
 * other roles see only what RLS lets them see (admins all, officers/labs
 * instruments on their cases).
 */
export function instrumentsRouter(instruments: InstrumentRepository): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const q = parse(listQuery, req.query);
    res.json(
      await instruments.list(viewerOf(req), {
        status: q.status,
        jurisdictionId: q.jurisdictionId,
        search: q.q || undefined,
        sort: q.sort,
        page: q.page,
        pageSize: q.pageSize,
      })
    );
  });

  router.get('/:id', async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const instrument = await instruments.getById(viewerOf(req), id);
    if (!instrument) throw notFound('Instrument not found');
    res.json({ data: instrument });
  });

  router.post('/', requireRole('merchant'), async (req, res) => {
    const body = parse(createSchema, req.body);
    const created = await instruments.register(viewerOf(req), body);
    res.status(201).location(`/api/v1/instruments/${created.id}`).json({ data: created });
  });

  router.patch('/:id', requireRole('merchant'), async (req, res) => {
    const { id } = parse(uuidParam, req.params);
    const patch = parse(updateSchema, req.body);
    res.json({ data: await instruments.update(viewerOf(req), id, patch) });
  });

  return router;
}
