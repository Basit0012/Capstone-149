# Deploying MetriVerify

| Part | Host | Folder | Config |
|---|---|---|---|
| Database, Auth, Storage | Supabase | `supabase/` | migrations |
| API (Express) | Railway | `server/` | [`server/railway.json`](../server/railway.json) |
| Web client (React) | Vercel | `client/` | [`client/vercel.json`](../client/vercel.json) |

Both Railway and Vercel deploy from the GitHub repository and redeploy on every push to `main`.

Do it in this order, because each step needs an address from the one before:
1. Supabase.
2. Railway, which gives you the API URL.
3. Vercel, which gives you the client URL.
4. Back to Railway and Supabase to add the client URL.

---

## 1. Supabase (database)

Follow [SUPABASE_SETUP.md](SUPABASE_SETUP.md) to create the project and apply every migration:

```powershell
npx supabase link --project-ref <your-project-ref>
npx supabase db push --include-seed
```

From **Project Settings → API**, note:
- the project URL;
- the anon (publishable) key;
- the service-role (secret) key. It goes to Railway only, never to Vercel.

## 2. Railway (API)

1. Railway → **New Project → Deploy from GitHub repo**, then pick this repository.
2. Open the service, then **Settings → Source → Root Directory**, and set it to `server`.
   Railway then reads `server/railway.json`. That file builds with `npm run build`, starts with `npm start`, and checks `/api/v1/health`.
3. Under **Variables**, add the variables below. Railway sets `PORT` itself.

   | Variable | Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `SUPABASE_URL` | your project URL |
   | `SUPABASE_SERVICE_ROLE_KEY` | service-role key (secret) |
   | `SUPABASE_ANON_KEY` | anon key |
   | `HMAC_ACTIVE_KEY_ID` | `k1` |
   | `HMAC_KEYS_JSON` | `{"k1":"<secret>"}` (see below) |
   | `CERTIFICATE_VALIDITY_MONTHS` | `12` |
   | `JOBS_ENABLED` | `true` |
   | `JOB_DAILY_TIME_IST` | `06:00` |
   | `TRUST_PROXY` | `1` |
   | `CHATBOT_LLM` | `off` |
   | `CLIENT_ORIGINS` | `http://localhost:5173` for now; replaced in step 4 |
   | `PUBLIC_VERIFY_BASE_URL` | `http://localhost:5173` for now; replaced in step 4 |

   Generate the HMAC secret on your own machine, and keep it safe. Changing or losing it breaks the seal on every certificate already issued.
   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```
4. **Settings → Networking → Generate Domain**. Then open `https://<your-api>.up.railway.app/api/v1/health`. It should answer `"status":"ok"`.

## 3. Vercel (web client)

1. Vercel → **Add New → Project**, then import this repository.
2. Set **Root Directory** to `client`. The framework, build command and output come from `client/vercel.json`.
3. Under **Environment Variables**, add the variables below. These are public values only: never put the service-role key or HMAC secrets here.

   | Variable | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | your project URL |
   | `VITE_SUPABASE_ANON_KEY` | anon key |
   | `VITE_API_URL` | `https://<your-api>.up.railway.app/api/v1` |

4. Deploy, and note the address, for example `https://metriverify.vercel.app`.

## 4. Connect them

1. **Railway → Variables**: set both `CLIENT_ORIGINS` and `PUBLIC_VERIFY_BASE_URL` to the Vercel address, with no trailing slash. Railway redeploys by itself.
   `PUBLIC_VERIFY_BASE_URL` is encoded in every certificate QR code. Set it to the address you will keep, such as your own domain, before issuing real certificates.
2. **Supabase → Authentication → URL Configuration**:
   - set **Site URL** to the Vercel address;
   - add `https://<vercel-address>/**` under **Redirect URLs**.

   Sign-up confirmation, password reset and staff invite emails then link back to the live site.
3. Create the first admin, as described in [SUPABASE_SETUP.md](SUPABASE_SETUP.md).

## 5. Check the deployment

From your machine, with `server/.env` pointing at the same Supabase project:

```powershell
npm run smoke
```

In the browser:
1. Open the Vercel site, then sign up and sign in.
2. Register an instrument and apply.
3. Take the case through assignment, inspection and approval.
4. Scan the certificate QR code. It should open the Vercel site and show it as **Valid**.

## Troubleshooting

| Symptom | Cause |
|---|---|
| Client shows "Could not reach the server" | `VITE_API_URL` is wrong, or `CLIENT_ORIGINS` on Railway doesn't exactly match the Vercel address. |
| Railway deploy fails health check | A required variable is missing. The deploy log names it ("Invalid server configuration"). |
| Refreshing a page on Vercel gives 404 | Root Directory isn't `client`, so `vercel.json` wasn't used. |
| Emails link to localhost | Supabase Site URL wasn't updated in step 4. |
| Changed `VITE_*` values have no effect | Vite bakes them in at build time. Redeploy on Vercel after changing them. |
