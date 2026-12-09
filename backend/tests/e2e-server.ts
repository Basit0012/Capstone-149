/**
 * API server for the client's Playwright tests (frontend/e2e).
 *
 * Runs the real Express app with the in-memory test doubles from
 * tests/helpers, so browser tests exercise real routing, validation, RBAC and
 * workflow rules without a Supabase project. Test-only; refuses production.
 *
 * Tokens: "t-<user key>" authenticates as USERS[key] (see helpers/fakes.ts).
 * Extra test hooks (never part of the real API):
 *   POST /__e2e/reset           fresh in-memory state
 *   PUT  /__e2e/objects?path=   store bytes as if uploaded to Storage
 */
import express from 'express';
import type { Express } from 'express';
import { parseConfig } from '../src/config/env.js';
import { buildTestApp, TEST_ENV } from './helpers/fakes.js';

if (process.env.NODE_ENV === 'production') {
  console.error('e2e-server is a test tool and must not run in production.');
  process.exit(1);
}

const port = Number(process.env.E2E_API_PORT ?? 4100);
const verifyBase = process.env.E2E_CLIENT_URL ?? 'http://localhost:5174';

type Built = ReturnType<typeof buildTestApp>;
let current: Built;
let app: Express;

function reset(): void {
  current = buildTestApp({ config: parseConfig({ ...TEST_ENV, PUBLIC_VERIFY_BASE_URL: verifyBase, CLIENT_ORIGINS: verifyBase }) });
  app = current.app;
}
reset();

const outer = express();
outer.post('/__e2e/reset', (_req, res) => {
  // Rebuilt outside the request's call stack: express-rate-limit warns
  // about limiters created while handling a request.
  setImmediate(() => {
    reset();
    res.json({ ok: true });
  });
});
outer.put('/__e2e/objects', express.raw({ type: '*/*', limit: '12mb' }), (req, res) => {
  const path = String(req.query.path ?? '');
  if (!path) {
    res.status(400).json({ error: 'path required' });
    return;
  }
  current.workflow.putObject(path, new Uint8Array(req.body as Buffer));
  res.json({ Key: `inspection-photos/${path}` });
});
outer.use((req, res, next) => app(req, res, next));

outer.listen(port, () => console.log(`e2e API listening on http://localhost:${port}`));
