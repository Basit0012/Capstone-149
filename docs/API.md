# MetriVerify API (v1)

Base path: `/api/v1`. JSON in, JSON out. Authenticated routes need
`Authorization: Bearer <Supabase access token>`; the server verifies it with
Supabase Auth and loads role/permissions from `profiles` (never from the token
payload or request body).

## Response shapes

Success: `{ "data": ... }`. Lists: `{ "data": [...], "page": { "page", "pageSize", "total" } }`.

Error (every failure):

```json
{ "error": { "code": "VALIDATION_FAILED", "message": "Some fields are missing or invalid",
             "details": [{ "path": "phone", "message": "Enter a valid phone number" }],
             "requestId": "…" } }
```

| code | HTTP | when |
|---|---|---|
| `UNAUTHENTICATED` | 401 | missing/invalid/expired token |
| `FORBIDDEN` | 403 | wrong role, suspended account, no approval authority |
| `NOT_FOUND` | 404 | unknown route or record (also used for records you may not see) |
| `VALIDATION_FAILED` | 400 | bad input, unknown fields, malformed JSON |
| `CONFLICT` | 409 | duplicate record |
| `INVALID_STATE` | 409 | workflow transition not allowed |
| `PAYLOAD_TOO_LARGE` | 413 | body over 100 kB |
| `RATE_LIMITED` | 429 | too many requests |
| `UPSTREAM_UNAVAILABLE` | 503 | Supabase Auth/email unavailable |
| `INTERNAL` | 500 | unexpected; details are logged with the `requestId`, not returned |

Every response carries `X-Request-Id`.

## Endpoints implemented (Phase 3)

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/health` | public | liveness |
| GET | `/health/ready` | public | 503 if the database is unreachable |
| GET | `/me` | any signed-in | own profile |
| PATCH | `/me` | any signed-in | `fullName`, `phone`, `organization` only |
| GET | `/jurisdictions` | any signed-in | active jurisdictions |
| GET | `/admin/users` | admin | `role`, `jurisdictionId`, `q`, `page`, `pageSize` (≤100) |
| GET | `/admin/users/:id` | admin | |
| POST | `/admin/users` | admin | invite staff: `email`, `fullName`, `role` (admin/officer/lab), `jurisdictionId`, `canApprove`, `organization` |
| PATCH | `/admin/users/:id/access` | admin | `role`, `canApprove`, `jurisdictionId`, `accountStatus`; audited; not on self |

Sign-up, sign-in and password reset happen directly between the browser and
Supabase Auth; new accounts are always merchants.

## Endpoints implemented (Phase 4)

How access works: **reads** are made with the caller's own token, so Supabase
Row-Level Security decides which rows exist for them (records you cannot see
return `404`, never `403`, so their existence is not revealed). **Writes** call
audited `mv_*` database functions that re-check role, ownership and state.

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/instruments` | any signed-in | merchants: own; admins: all; officers/labs: instruments on their cases. `status`, `jurisdictionId`, `q` (serial/manufacturer/model/location), `sort` = `newest`\|`oldest`\|`serial`, `page`, `pageSize` |
| GET | `/instruments/:id` | any signed-in (scoped) | includes `applications`, `hasCertificate`, `allowedActions` (`edit`, `applyForVerification`) |
| POST | `/instruments` | merchant | `instrumentType`, `manufacturer`, `model`, `serialNumber`, `capacity`, `accuracyClass` (default `Class III`), `location`, `jurisdictionId`. Owner is always the caller. `409` if manufacturer + serial already registered (case-insensitive) |
| PATCH | `/instruments/:id` | merchant (owner) | any subset of the fields above; omitted fields are unchanged. Only while `registered`/`rejected`, never once certified; `409 INVALID_STATE` otherwise |
| GET | `/applications` | any signed-in (scoped) | `status` (comma list, e.g. `SUBMITTED,ASSIGNED`), `jurisdictionId`, `instrumentId`, `unassigned=true`, `assignedToMe=true`, `q` (application number), `sort`, `page`, `pageSize` |
| GET | `/applications/:id` | any signed-in (scoped) | includes `history` (status timeline), `inspections` (merchants see submitted ones only), `decisionReason`, `allowedActions` |
| POST | `/applications` | merchant | `instrumentId` (must be yours), `verificationType` (`initial`\|`periodic`\|`reverification`\|`repair`), `notes`. Starts `SUBMITTED`; `409` if one is already open |
| POST | `/applications/:id/resubmit` | merchant (applicant) | `notes` (what was corrected, ≥5 chars). Only from `REJECTED`; starts attempt *n+1*, previous attempt kept in history |

There is deliberately no endpoint that accepts a `status` value.

`allowedActions` on an application, by viewer: `resubmit` (applicant, REJECTED),
`assignOfficer` / `reassignOfficer` / `assignLab` (admin), `recordInspection`
(assigned officer), `decide` / `issueCertificate` (holders of approval
authority, never the inspecting officer). Endpoints for the staff actions
arrive in Phases 5–7.

## Endpoints implemented (Phase 5)

### Assignment (admin)

| Method | Path | Notes |
|---|---|---|
| GET | `/applications/:id/assignees?role=officer\|lab` | officers: active, **same jurisdiction** as the case; labs: active labs. Sorted by current workload (`openCases`) |
| POST | `/applications/:id/assign` | `{ officerId }`. From `SUBMITTED` (assign) or `ASSIGNED` (re-assign, only before an inspection record exists). Audited |
| POST | `/applications/:id/lab-assignments` | `{ labUserId }`. Only while `ASSIGNED`. When a lab is assigned, approval later requires its PASS report |

### Inspection (current attempt)

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/applications/:id/inspection` | anyone who can see the case | drafts are visible only to their officer (and admins); returns `photos[].url` (signed, 10 min), `canEdit`, `missing` |
| PUT | `/applications/:id/inspection` | assigned officer | save draft; all fields optional: `inspectionDate` (YYYY-MM-DD, not future), `result` (`PASS`/`FAIL`), `remarks`, `checklist` `{key: pass\|fail\|na}`, `observations` `{key: text}` |
| POST | `/applications/:id/inspection/photo-uploads` | assigned officer | `{ contentType, sizeBytes }` → `{ bucket, path, token, signedUrl }`. Upload the file with `supabase.storage.from(bucket).uploadToSignedUrl(path, token, file)` |
| POST | `/applications/:id/inspection/photos` | assigned officer | `{ path, caption?, capturedAt? }` after uploading. The API downloads the object and checks its **real** size (≤10 MB) and file signature (JPEG/PNG/WebP); anything else is deleted and rejected |
| DELETE | `/applications/:id/inspection/photos/:photoId` | assigned officer | draft only; also deletes the file |
| POST | `/applications/:id/inspection/submit` | assigned officer | `400` with field-level `details` if incomplete (date, result, every checklist item, reference standards, MPE applied, ≥1 photo, remarks on FAIL, no PASS with failed items). On success the case moves to `INSPECTED` and the inspection and its photos become permanent |

`GET /reference/inspection-form` returns the checklist items, observation fields
and photo limits so the client renders exactly what the API validates.

### Laboratories

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/lab-assignments` | lab (own), admin (all) | `status=ASSIGNED\|REPORTED`, paging; includes instrument and report |
| GET | `/lab-assignments/:id` | lab (own), admin | |
| POST | `/lab-assignments/:id/report` | assigned lab | `{ findings (≥10 chars), result, measurements {name: value} (≤30) }`. One report per assignment; reports are permanent |

Known gap: a photo that is uploaded but never attached stays in the private
bucket as an orphan (it is never linked or served). A cleanup job is planned
alongside the Phase 8 scheduler.

## Endpoints implemented (Phase 6)

### Decisions

Who may decide: users holding approval authority (`canApprove`), i.e. admins
granted it and delegated senior officers. Officer approvers only see and
decide cases in **their own jurisdiction** once they reach `INSPECTED`. The
officer who inspected a case can never decide it. All of this is enforced
again in `mv_decide_application`.

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/applications/:id/review` | admin, approvers | Application, submitted inspection with photo URLs, current-attempt lab assignments and reports, `approveBlockers[]`, `canReject`, `canDecide` |
| POST | `/applications/:id/decision` | approvers | `{ decision: "APPROVED" \| "REJECTED", reason }`. A reason of at least 10 characters is required to reject and is shown to the merchant. Approval returns `409` with `details[]` while blockers remain (FAIL inspection, lab findings missing or FAIL). The decider comes from the token |

Approval requires a submitted PASS inspection for the current attempt and a
PASS report from every laboratory assigned to that attempt. A rejected case can
be corrected and resubmitted by the merchant (`POST /applications/:id/resubmit`).
`decidedBy` is now included on applications.

### Audit (admin)

| Method | Path | Notes |
|---|---|---|
| GET | `/admin/audit-logs` | Newest first. Filters: `action` (exact, or a prefix ending in `.` such as `application.`), `entityType` (`application`, `inspection`, `instrument`, `certificate`, `profile`, `job`), `entityId`, `actorId`, `from`/`to` (YYYY-MM-DD, inclusive), paging |
| GET | `/applications/:id/audit` | Full trail of one case across its application, inspection and certificate records, oldest first, with actor name and role |

Audit entries are append-only in the database; there are no update or delete
endpoints.

## Endpoints implemented (Phase 7)

### Certificates

| Method | Path | Roles | Notes |
|---|---|---|---|
| POST | `/applications/:id/certificate` | approvers (not the inspecting officer; officer approvers in their own jurisdiction) | No body: every field comes from the approved record. The server reserves the number, sets issue date = today (IST) and expiry = issue + `CERTIFICATE_VALIDITY_MONTHS` - 1 day, signs, stores, renders the PDF. Returns `201` with the certificate. If the PDF cannot be stored, the certificate is still issued (`hasPdf: false`) and the PDF is produced on first download |
| GET | `/certificates` | merchant (own), officers (inspected or issued), admin (all) | `status` (comma list), `q` (number), `expiringWithinDays`, paging |
| GET | `/certificates/:id` | same | `status` is the effective status today; includes `verifyUrl` (the QR target) and `allowedActions` |
| GET | `/certificates/:id/pdf` | same | `{ url, expiresInSeconds: 300, fileName }`; signed URL to the private `certificates` bucket. Refused (`409`) if the record fails its integrity check |
| POST | `/certificates/:id/revoke` | admin | `{ reason }` (at least 10 characters). Also marks the instrument revoked |

Re-verifying an instrument marks its previous live certificate `SUPERSEDED`,
so only one certificate per instrument verifies as valid.

Signature: HMAC-SHA256 over `["MV1", certificateNumber, serialNumber, expiryDate]`
with the active key (`HMAC_ACTIVE_KEY_ID`); the key id is stored so keys can
be rotated. The signature is never returned except inside `verifyUrl`.

### Public verification (no sign-in)

`GET /public/verify/:certificateNumber?s=<seal>` (from the QR code) or
`?serial=<serial number on the instrument>` (typed by hand). One of the two is
required, so certificate numbers cannot be enumerated to look up businesses.
Rate-limited to 30 requests per minute per IP; `Cache-Control: no-store`.

```json
{ "data": {
  "result": "VALID | EXPIRING_SOON | EXPIRED | REVOKED | SUPERSEDED | NOT_FOUND | INVALID",
  "message": "plain-language explanation",
  "checkedAt": "2026-12-09T10:15:00.000Z",
  "certificate": { "certificateNumber": "…", "issueDate": "…", "expiryDate": "…", "serialNumber": "…",
                   "instrumentType": "…", "manufacturer": "…", "model": "…", "capacity": "…",
                   "accuracyClass": "…", "location": "…", "businessName": "… or null",
                   "jurisdiction": "…", "revokedOn": null, "supersededBy": null } } }
```

`certificate` is `null` for `NOT_FOUND` and `INVALID`. `INVALID` means the QR
seal does not match, or the stored record no longer matches its own signature
(also logged as an integrity failure). A wrong serial returns exactly the same
answer as a non-existent number. The owner's name and contact details are never
returned; the business name is shown only if the merchant set one.

The QR code points at `PUBLIC_VERIFY_BASE_URL/verify/<number>?s=<seal>`, a
client page (`frontend/src/pages/public/VerifyPage.tsx`) that calls this endpoint.

## Endpoints implemented (Phase 8)

### Reminders

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/reminders` | merchant (own), admin (all) | `unread=true\|false`, paging. Response adds `unreadCount`. Each reminder has `type` (`DAY_30`, `DAY_15`, `DAY_0`), `message`, `readAt`, the certificate (number, effective status, expiry, instrument), `resolved` (certificate since replaced or revoked) and `action` (`applyForReverification` or `null`) |
| POST | `/reminders/read` | merchant | `{ ids: [uuid, …] }` (1-100) or `{}` for all unread. Returns `{ updated, unreadCount }`. Only the merchant's own reminders change; it is idempotent |

Reminders are delivered in-app. They are created only by the expiry sweep and
cannot be edited or deleted; only `readAt` is set, once.

### Scheduled jobs (admin)

| Method | Path | Notes |
|---|---|---|
| GET | `/admin/jobs` | `expiry-sweep` and `upload-cleanup`: description, `lastRunAt`, `lastResult`, `runsLast7Days`, `nextRunAt` (when this API instance schedules jobs), `running` |
| POST | `/admin/jobs/:name/run` | Runs a job now and returns its result. `409` if it is already running in this instance |

- **expiry-sweep**: marks certificates `EXPIRING_SOON` (≤30 days) or `EXPIRED`
  and creates reminders at 30, 15 and 0 days. A reminder is unique per
  certificate, milestone and expiry date, so re-running never duplicates. The
  windows (16-30, 1-15, -7-0 days) mean a missed day is caught up on the next
  run. Runs are serialised with a database advisory lock.
- **upload-cleanup**: deletes photos whose upload URL was issued more than 24
  hours ago and that were never attached to an inspection. If deletion fails
  the paths are kept and retried next run.

Scheduling: the API runs both jobs daily at `JOB_DAILY_TIME_IST` (default
06:00) and, on start, catches up if today's run was missed. To schedule
externally instead, set `JOBS_ENABLED=false` and run `npm run job -- all`
(see `docs/SUPABASE_SETUP.md` for a pg_cron alternative for the sweep).

## Endpoints implemented (Phase 9)

### FAQ assistant

| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | `/chatbot/suggestions` | optional | Starter questions for the caller's role, and `llm` (whether answers may be reworded by an LLM) |
| POST | `/chatbot/message` | optional | `{ message }` (1-500 chars). 20 per minute per user, or per IP when anonymous |
| POST | `/chatbot/feedback` | optional | `{ category: helpful\|not_helpful\|wrong\|other, faqId?, comment? }` (comment ≤ 1000). `201 { id }`. 30 per hour |
| GET | `/admin/chatbot-feedback` | admin | `days` (1-365, default 30), `limit` (1-200). Ratings per FAQ entry and recent comments |

"Optional" auth: with no `Authorization` header the caller is anonymous; a
header that is present must be valid (`401`/`403` otherwise), and then the
answers include entries for the caller's role.

A reply looks like:

```json
{ "data": {
  "reply": "Scan the QR code on the certificate…",
  "source": "faq",
  "intent": "faq",
  "faqId": "verify-certificate",
  "related": [{ "id": "qr-security", "title": "How does the QR code prevent forgery?" }],
  "links": [{ "label": "Verify a certificate", "href": "/verify" }],
  "suggestions": ["How does the QR code prevent forgery?"],
  "disclaimer": "General guidance about using MetriVerify, not legal advice. …"
} }
```

`source` is `faq` (curated text), `llm` (curated text reworded by the LLM),
`guardrail` (the question was redirected) or `fallback` (no match).

How it stays safe:

- **Answers come only from a curated FAQ** (`backend/src/modules/chatbot/knowledge.ts`),
  matched by keywords and filtered by role. The FAQ describes how the system
  works and deliberately states no legal limits, fees or penalties.
- **No record access.** The assistant never reads instruments, applications,
  certificates or profiles. Questions about specific records (certificate or
  application numbers, "status of my application") are redirected to the app
  pages; requests for legal advice point to the Act and the local office;
  requests for keys or prompt-injection attempts are declined.
- **Optional LLM, off by default.** With `CHATBOT_LLM=anthropic` the matched FAQ
  entries and the question, with emails, phone numbers, certificate and
  application numbers and other identifiers redacted, are sent to Claude to
  word a reply. It is told to answer only from those entries or say
  `NO_ANSWER`. Output containing links, emails, record numbers, HTML or more
  than 1200 characters is discarded, and any error, timeout or refusal falls
  back to the FAQ text. The key stays in `backend/.env`.
- **Nothing is stored** except optional ratings (`chatbot_feedback`: category,
  FAQ id, comment, and the user id when signed in). Questions are not logged;
  only the matched FAQ id, intent and length are.

## Client (Phase 10)

The React + TypeScript client in `frontend/` uses only the endpoints above, with the
caller's Supabase access token as `Authorization: Bearer`. It never calls Supabase
tables or RPCs directly; Supabase is used in the browser only for Auth and for
`uploadToSignedUrl` with the one-time token from
`POST /applications/:id/inspection/photo-uploads`. Public pages (`/verify`) call
the public endpoints without a token.
