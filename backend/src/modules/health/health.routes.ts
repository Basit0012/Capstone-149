import { Router } from 'express';
import type { HealthProbe } from '../../deps.js';

export function healthRouter(health: HealthProbe): Router {
  const router = Router();

  /** Liveness: the process is up. No dependencies checked. */
  router.get('/', (_req, res) => {
    res.json({ data: { status: 'ok', service: 'metriverify-api', time: new Date().toISOString() } });
  });

  /** Readiness: the database is reachable. */
  router.get('/ready', async (_req, res) => {
    const database = await health.database().catch(() => false);
    res.status(database ? 200 : 503).json({ data: { status: database ? 'ready' : 'degraded', checks: { database } } });
  });

  return router;
}
