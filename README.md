# MetriVerify

**A Web-Based Verification and Tamper-Evident Certification System for Weighing and Measuring Instruments** *(Legal Metrology Act, 2009 & General Rules, 2011 — SIH26036)*

## Architecture
- **Frontend (`client/`)**: React 18 + Tailwind CSS SPA with four role-specific portals (`Merchant`, `Officer`, `Lab`, `Admin`) and a public `/verify/:certNumber` endpoint.
- **Backend (`server/`)**: Node.js + Express REST API secured with `helmet`, `cors`, `express-rate-limit` (100 req/15 min on `/api/verify`), `bcryptjs` (cost factor 12), JWT auth, and `authorizeRoles` RBAC guard.
- **Database**: MongoDB + Mongoose schemas (`Users`, `Instruments`, `Applications`, `Inspections`, `Certificates`, `ReminderLog`) with 1:1 `applicationId` inspection uniqueness and unique `serialNumber`/`certNumber`/`appNumber` constraints.
- **Cryptography & PDF**: HMAC-SHA256 (`base64url`) over `certNumber | serialNumber | expiryDate` with key rotation (`kid`) and `crypto.timingSafeEqual`, embedded in Error-Correction Level `H` QR codes inside PDFKit certificates.
- **Expiry Service**: `node-cron` daily midnight sweep transitioning certificates to `EXPIRING_SOON` (≤30 days) and `EXPIRED`, queueing deduplicated reminders at 30, 15, and 0 days before expiry.

## Quick Start (Zero External Dependencies via In-Memory MongoDB)

```bash
# 1. Install dependencies
npm run install:all

# 2. Start API server (in-memory MongoDB + auto-seeded demo records)
npm run dev:memory

# 3. Start React frontend (in another terminal)
npm run dev:client
```

Open `http://localhost:5173`. Use the **1-Click Role Demo Sign-In** buttons on `/login` (password: `MetriVerify@2026`):
- Merchant: `merchant@metriverify.in`
- LMO Field Officer: `officer@metriverify.in`
- Accredited Lab: `lab@metriverify.in`
- Admin Directorate: `admin@metriverify.in`

To connect to an external MongoDB instance instead, set `USE_IN_MEMORY_DB=false` and `MONGODB_URI` in `server/.env`, then run `npm --prefix server run seed` and `npm run dev:server`.

## Verification & Evaluation Suite (Table IV)

```bash
# Run security, RBAC, BOLA, state machine, tamper detection & expiry tests
npm test

# Run Table IV latency & PDF/QR build benchmarks
npm run eval

# Build frontend production bundle
npm run build:client
```
