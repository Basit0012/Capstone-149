# Supabase Setup (Hosted Project)

## 1. Create the project

1. Sign in at supabase.com → **New project**.
2. Pick region **South Asia (Mumbai)** for lowest latency in India.
3. Save the database password in a password manager (not in the repo).
4. Note the **Project ref** (Settings → General) — the `xxxx` in `https://xxxx.supabase.co`.

## 2. Apply migrations

Option A — Supabase CLI (recommended, repeatable):

```powershell
npx supabase login
```

```powershell
npx supabase link --project-ref <your-project-ref>
```

```powershell
npx supabase db push --include-seed
```

Option B — SQL editor: paste and run, in order, the files in `supabase/migrations/` and then `supabase/seed.sql`.

Do **not** run `supabase/tests/supabase-stubs.sql` against a real project; it is for local tests only.

## 3. Auth settings (Dashboard → Authentication)

- Email provider: enabled, **Confirm email** on.
- Sign-ups may stay enabled: every new user becomes a `merchant`; role metadata sent by a client is ignored by the `on_auth_user_created` trigger.
- Officer, lab and admin accounts are created by an admin via the API (Phase 3), never by public sign-up.
- Site URL / redirect URLs: `http://localhost:5173` for development, plus the deployed client URL later.

## 4. Keys and where they go

| Value | Where | Exposure |
|---|---|---|
| Project URL | `frontend/.env`, `backend/.env` | public |
| Publishable/anon key | `frontend/.env`, `backend/.env` (`SUPABASE_ANON_KEY`) | public (RLS protects data) |
| Secret/service-role key | `backend/.env` only | **never** in client code, git, chat or screenshots |
| JWT verification | server uses the project's JWKS / `auth.getUser` | — |

`.env` files are git-ignored. `.env.example` files will contain placeholder names only (added in Phase 3).

## 5. What the migrations create

| Migration | Contents |
|---|---|
| `…0001_core_schema.sql` | Enums, tables, sequences (`APP-YYYY-NNNNNN`, `MV-YYYY-NNNNNN`), constraints, indexes, profile-on-signup trigger, append-only audit log |
| `…0002_workflow.sql` | Status-machine and certificate guard triggers, status history, `mv_*` workflow RPCs (service role only), idempotent expiry sweep |
| `…0003_rls.sql` | RLS on every table; browser roles get scoped SELECT only, no writes |
| `…0004_storage.sql` | Private buckets `inspection-photos` (10 MB, jpeg/png/webp) and `certificates` (5 MB, pdf) |
| `…0009_jobs_reminders.sql` | Serialised daily expiry run, reminder read state (otherwise immutable), upload intents for abandoned-photo cleanup, job status |
| `…0010_chatbot.sql` | Append-only chatbot feedback with FAQ id; admin-only summary and recent comments |
| `…0008_certificates.sql` | Issuing authority scoped like decisions, date checks, `SUPERSEDED` status, PDF path set once, `mv_public_certificate` for verification |
| `…0007_decisions_audit.sql` | Officer approvers limited to their jurisdiction, case participants visible to anyone who can see the case, `mv_case_audit` trail |
| `…0006_assignment_inspection.sql` | Eligible-assignee lookup with workload, draft photo removal, permanent evidence and lab reports |
| `…0005_instruments_applications.sql` | Instrument register/edit functions, instrument guard (owner immutable, identity frozen once certified), clearer duplicate errors, profile visibility between case counterparts |

## 6. Verify locally without Supabase

```powershell
npm install
```

```powershell
npm run test:db
```

This runs the migrations in PGlite (in-process Postgres) with stubbed `auth`/`storage` schemas and checks the workflow, RLS scoping, tamper guards and reminder idempotency. It does not exercise Supabase Auth, PostgREST or Storage themselves.

## Scheduled jobs

By default the API runs the daily jobs itself (06:00 IST, with catch-up on
start). That needs the API to be running at least once a day. If your host
sleeps idle services, either call `npm run job -- all` from an external
scheduler with `JOBS_ENABLED=false`, or let the database run the expiry sweep
with pg_cron (Dashboard -> Database -> Extensions -> enable `pg_cron`, then in
the SQL editor):

```sql
select cron.schedule(
  'metriverify-expiry-sweep',
  '30 0 * * *',                       -- 00:30 UTC = 06:00 IST
  $$select public.mv_run_daily_expiry()$$
);
```

pg_cron covers only the expiry sweep; the upload cleanup deletes Storage
objects and needs the API or `npm run job -- upload-cleanup`. Running both
pg_cron and the API scheduler is safe: the sweep is serialised and idempotent.
