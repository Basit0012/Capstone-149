# MetriVerify — Repository Audit and Migration Plan (Phase 1)

> Note: the folders were later renamed. `client/` is now `frontend/` and `server/` is now `backend/`. Paths in this historical plan keep their original names.

Date: 2026-12-09 · Baseline: SRS v1.0 (React + TS, Express + TS, Supabase)

## 1. What exists today

| Area | Current implementation |
|---|---|
| Client | React 18 + Vite + Tailwind, **JavaScript (JSX)**, React Router, Lucide. No TypeScript, React Hook Form, Zod, TanStack Query or shadcn/Radix. 5 pages + 6 components (~3.3k lines). |
| Server | Express 4, **JavaScript ESM**, controller/route/service split, helmet, cors, express-rate-limit. |
| Database | **MongoDB / Mongoose** (in-memory server for dev/tests). Models: User, Instrument, Application, Inspection, Certificate, ReminderLog. |
| Auth | Custom bcrypt + JWT (8h), token stored in `localStorage`. Self-registration forced to `merchant`. |
| Crypto | HMAC-SHA256 over `certNumber|serial|expiryISO`, base64url, key map with `kid`, `timingSafeEqual`. |
| Certificates | PDFKit PDF generated on demand, QR (ECC level H) → `/verify/:certNumber?sig&kid`. |
| Expiry | node-cron daily sweep → `EXPIRING_SOON` / `EXPIRED`, reminders at 30/15/0 with unique index (cert, milestone). |
| Chatbot | Keyword FAQ + role-scoped DB summary, optional Gemini call. |
| Tests | `node:test` + Supertest: 7 API tests (RBAC, BOLA, state machine, tamper, expiry, chatbot leakage, approval→cert) + unit tests + latency benchmark. Deps are **not installed** locally; tests were not run during this audit. |
| Repo | The folder is **not a git repository**. |

## 2. What works and is worth preserving (port, don't reinvent)

- HMAC signing/verification logic and key rotation (`server/src/services/cryptoService.js`).
- Server-side status guards in `applicationController` / `inspectionController` (submitted → assigned → inspected → approved/rejected).
- Ownership scoping for merchants (owner id from token, never body).
- PASS-required check before certificate issuance (`certificateService.issueCertificateForApplication`).
- Expiry sweep rules and reminder dedup approach (`expiryService.js`).
- Test scenarios in `server/tests/api.test.js` — they map directly to AC-02, AC-08, AC-10, AC-11, AC-12, AC-14.
- PDF layout and QR generation (`certificateService.js`).
- Seed data (`seed/seedData.js`) as the basis for demo users/records.

## 3. Gaps and defects against the SRS

### Stack (mandatory changes)
1. MongoDB → Supabase PostgreSQL (migrations, FKs, RLS). 2. Custom JWT/bcrypt → Supabase Auth with backend token verification. 3. JS → TypeScript on both sides. 4. Missing: Zod, React Hook Form, TanStack Query, shadcn/Radix, Vitest, Playwright, Supabase Storage. 5. No `/api/v1` prefix, no pagination.

### Workflow / correctness
6. **No audit trail** (FR-25) — no `audit_logs` or status history.
7. **No transactions**: `decideApplication` saves `approved` and *then* issues the certificate; a failure leaves an approved app with no certificate.
8. **No resubmission path** (FR-13): `rejected` is terminal; Inspection is `unique` per application, so a second attempt cannot be recorded; history is not preserved.
9. **No `CERTIFICATE_ISSUED` state**; approval and issuance are coupled.
10. **Officers can approve their own inspection** (`/decision` allows `officer`). SRS says approval authority must be explicitly assigned.
11. **Lab users are assigned via `assignedOfficer`** — no lab assignment/report model.
12. **Assignment ignores jurisdiction** — any officer/lab can be assigned to any case.
13. App/certificate numbers use `Math.random()` — collision possible; should come from a DB sequence.

### Authorization / data exposure
14. `GET /instruments` and `/instruments/:id`: officers and labs can list **all** instruments incl. owner email/phone (should be assigned-only, AC-03).
15. `GET /certificates/:no/pdf`: officers/labs can download **any** certificate (only merchants are scoped).
16. Public verify returns merchant name/organization, manufacturer, model, accuracy class — wider than the SRS public field list (AC-13).
17. Verification by certificate number alone fails (no `sig`), and the signature is not stored in the DB — FR-19 manual lookup needs a design decision (see §5).

### Security hygiene
18. Hard-coded fallback JWT and HMAC secrets in `config/env.js` and realistic-looking values in `.env.example`; server should fail fast without secrets.
19. Inspection photos stored as base64 in the DB with a 10 MB JSON body limit → move to private Supabase Storage + signed URLs, type/size checks.
20. Access token in `localStorage` (XSS exposure) — move to Supabase's session handling.
21. Chatbot: Gemini key sent as a URL query param; user's private records are put into the third-party LLM prompt; FAQ text states specific legal tolerances (legal-advice risk); no disclaimer.

### UI/UX
22. Heavy gradients, `rounded-3xl`, glow shadows, hover-scale — the patterns §17.1 asks to avoid.
23. No public landing page; `/` redirects to login.
24. Officer and Lab share one 689-line component; no instrument list/detail page, no application wizard, no tracking timeline page.
25. Footer and PDF header cite the Legal Metrology Act in a way that may read as official endorsement.

## 4. Requirements coverage

| Status | Requirement IDs |
|---|---|
| Implemented, needs port | FR-04, 05, 06, 07, 09, 10, 14, 15, 16, 17, 18, 20, 21, 22, 23, 26 |
| Partial | FR-01/02 (custom auth), 03 (gaps #14–15), 08 (no jurisdiction), 11 (no lab model), 12 (no separate approver), 19 (manual lookup), 24, 27 (LLM gets private data), 28 |
| Missing | FR-13 resubmission, FR-25 audit trail; RLS; Storage; Playwright E2E |

## 5. Proposed target design decisions

- **Supabase role model**: `profiles.role` ∈ merchant/admin/officer/lab plus a separate `can_approve` permission flag. Express reads role from `profiles` (service client), never from the token claims sent by the client.
- **Statuses**: `SUBMITTED → ASSIGNED → INSPECTED → APPROVED → CERTIFICATE_ISSUED`, `INSPECTED → REJECTED → SUBMITTED (resubmit, attempt+1)`. Enforced in a TS state-machine module and by a Postgres function called inside a transaction; every transition writes `application_status_history` + `audit_logs`.
- **Inspections**: many per application (`attempt_no`), unique (application_id, attempt_no).
- **Approval + issuance**: one Postgres RPC/transaction; HMAC computed in Node and passed in, so the secret never leaves the server.
- **Signature storage**: store `signature` and `key_id` on the certificate row. QR URL carries `cert_no` + `sig`; manual lookup by number recomputes the HMAC over stored fields and compares with the stored tag (detects DB-field tampering); QR path additionally compares the URL tag.
- **Numbers**: Postgres sequences, e.g. `APP-2026-000123`, `MV-2026-000045`.
- **Chatbot**: curated FAQ retrieval only by default; optional LLM gets FAQ snippets only, never user records; key in header.

## 6. Migration sequence

Repository layout target: `client/` (TS), `server/` (TS), `supabase/migrations`, `docs/`. Old JS kept until each module reaches parity, then removed.

| Phase | Work | Files touched |
|---|---|---|
| 0 | `git init`, first commit of current code as a baseline | — |
| 2 | Supabase migrations: tables, enums, sequences, indexes, RLS, storage buckets, seed | new `supabase/` |
| 3 | Server → TS: config (fail-fast secrets), Supabase token verify middleware, RBAC, Zod validation, error format, `/api/v1`, health | all of `server/src/config`, `middleware`, `app.js`, `server.js` |
| 4 | Instruments + applications on Postgres | instrument/application controllers → `modules/` |
| 5 | Assignment (jurisdiction check), inspections with Storage uploads | admin/inspection modules |
| 6 | Approval role, rejection/resubmission, audit log | application module, new audit module |
| 7 | Certificates (transactional issue), PDF, QR, public verify (narrow fields) | certificate/verify modules, `cryptoService` port |
| 8 | Expiry job on Postgres + reminder UI | `jobs/expiry.ts` |
| 9 | Chatbot rework with guardrails | chatbot module |
| 10 | Client → TS with new design system, Playwright E2E, docs | all of `client/src` |

Mongoose models, `config/db.js`, `mongodb-memory-server`, `bcryptjs` and `jsonwebtoken` are removed once phases 3–7 land.
