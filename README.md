# MetriVerify

Digital verification and tamper-evident certification for weighing and measuring
instruments (SIH26036). The project is being migrated from a MongoDB prototype to
the stack in the SRS: React + TypeScript, Node.js/Express + TypeScript, Supabase
(PostgreSQL, Auth, Storage).

## Migration status

| Phase | Scope | State |
|---|---|---|
| 1 | Repository audit and plan | done — [docs/AUDIT_AND_MIGRATION_PLAN.md](docs/AUDIT_AND_MIGRATION_PLAN.md) |
| 2 | Supabase schema, workflow rules, RLS, storage | done — `supabase/` |
| 3 | TypeScript API foundation: config, auth, RBAC, validation, errors, health, user admin | done — `server/` |
| 4 | Instrument registry, applications, resubmission (RLS-scoped reads, audited writes) | done |
| 5 | Jurisdiction-based assignment, on-site inspection with verified photo evidence, lab findings | done |
| 6 | Approval decisions with readiness checks and separation of duties, admin audit log and case trail | done |
| 7 | HMAC-signed certificates, PDF with QR code, revocation, supersession, public verification | done |
| 8 | Daily expiry job with 30/15/0-day reminders, in-app reminder inbox, abandoned upload cleanup, admin job control | done |
| 9 | FAQ assistant with guardrails (no record access), optional Claude wording of curated answers, feedback | done |
| 10 | TypeScript client with new design system, unit and Playwright E2E tests | done — `client/` |

The original prototype (MongoDB API and JS client) is kept runnable in `legacy/`
for reference; nothing in the new stack depends on it.

## Layout

```
client/               React + TypeScript client (Vite, Tailwind, Radix, TanStack Query)
client/e2e/           Playwright end-to-end tests
server/               Express + TypeScript API on Supabase (new)
supabase/migrations/  SQL schema, workflow functions, RLS, storage
supabase/tests/       Migration tests (PGlite)
legacy/server-mongo/  Original MongoDB API (reference only)
legacy/client-js/     Original JS client (talks to the legacy API)
docs/                 Audit, setup, API, deployment
```

## Deployment

Supabase for the database, Render (free plan) for the API and Vercel for the client. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## Getting started (new stack)

1. Create a hosted Supabase project and apply migrations — [docs/SUPABASE_SETUP.md](docs/SUPABASE_SETUP.md).
2. Configure the API: copy `server/.env.example` to `server/.env` and fill in values.
   Configure the client: copy `client/.env.example` to `client/.env` and set
   `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the public anon key only;
   the service-role key, HMAC keys and LLM key never go in the client).
3. Install and run:

```powershell
npm run install:all
```

```powershell
npm run dev:server
```

```powershell
npm run dev:client
```

The client runs on http://localhost:5173 and proxies `/api` to the API on port 4000.
The browser uses Supabase only for sign-in and for uploading inspection photos to
one-time signed URLs; every read and write goes through the API.

4. Optional demo accounts (non-production only): set `DEMO_PASSWORD` in `server/.env`, then:

```powershell
npm run seed:demo
```

## Tests

```powershell
npm test
```

Runs the API unit/integration tests (Vitest + Supertest, Supabase faked), the
migration tests (PGlite) and the client unit tests (Vitest + Testing Library).
None of them touches a real Supabase project.

End-to-end tests (Playwright, Chromium). The first time, install the browser:

```powershell
npm --prefix client run e2e:install
```

```powershell
npm run test:e2e
```

These start the real client and the real Express API (with in-memory data, from
`server/tests/e2e-server.ts`) and stand in for Supabase Auth and Storage in the
browser, so they need no project or secrets. They cover the full journey across
roles (register, apply, assign, inspect with a photo, approve, issue, verify the QR
link, tampered link rejected), sign-in redirects, role access, and the assistant's
guardrails.

Live check against your Supabase project (after `seed:demo`, with the API running):

```powershell
npm run smoke
```

API reference: [docs/API.md](docs/API.md).

## Legacy prototype

```powershell
npm run legacy:install
```

```powershell
npm run legacy:dev
```

Starts the old MongoDB API with an in-memory database on port 5000. The old client:

```powershell
npm run legacy:client:install
```

```powershell
npm run legacy:client
```
