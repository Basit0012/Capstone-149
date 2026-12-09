import { Router } from 'express';
import type { JurisdictionRepository } from '../../deps.js';

export function jurisdictionsRouter(jurisdictions: JurisdictionRepository): Router {
  const router = Router();
  router.get('/', async (_req, res) => {
    res.json({ data: await jurisdictions.listActive() });
  });
  return router;
}
