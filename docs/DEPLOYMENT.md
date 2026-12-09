# Deploying MetriVerify

| Part | Host | Folder | Config |
|---|---|---|---|
| Database, Auth, Storage | Supabase | `supabase/` | migrations |
| API (Express) | Render (free) | `server/` | [`render.yaml`](../render.yaml) |
| Web client (React) | Vercel | `client/` | [`client/vercel.json`](../client/vercel.json) |

Both Render and Vercel deploy from the GitHub repository and redeploy on every push to `main`.

Do it in this order, because each step needs an address from the one before:
1. Supabase.
2. Render, which gives you the API URL.
3. Vercel, which gives you the client URL.
4. Back to Render and Supabase to add the client URL.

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
- the service-role (secret) key. It goes to Render only, never to Vercel.

## 2. Render (API, free plan)

The repository has a Render Blueprint, [`render.yaml`](../render.yaml). It sets:
- the `server` folder as the service root;
- the build (`npm ci --include=dev && npm run build`) and start (`npm start`) commands;
- the health check at `/api/v1/health`;
- every non-secret variable.

1. Render → **New → Blueprint**, connect GitHub, and pick this repository.
2. Render asks for the three secrets marked `sync: false`:

   | Variable | Value |
   |---|---|
   | `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API Keys → secret key (`sb_secret_…`) |
   | `SUPABASE_ANON_KEY` | same page → publishable key (`sb_publishable_…`) |
   | `HMAC_KEYS_JSON` | `{"k1":"<secret>"}`, with a secret you generate (see below) |

   Generate the HMAC secret on your own machine, and keep a copy somewhere safe. Changing or losing it breaks the seal on every certificate already issued.
   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```
3. Click **Apply**. When the deploy finishes, open `https://<service>.onrender.com/api/v1/health`. It should answer `"status":"ok"`.

**Free plan limits:**
- The service sleeps after 15 minutes without requests, and the next request takes about 30–60 seconds while it wakes.
- The daily certificate-expiry job catches up whenever the service starts, so a sleeping service still runs it, only later.

## 3. Vercel (web client)

1. Vercel → **Add New → Project**, then import this repository.
2. Set **Root Directory** to `client`. The framework, build command and output come from `client/vercel.json`.
3. Under **Environment Variables**, add the variables below. These are public values only: never put the service-role key or HMAC secrets here.

   | Variable | Value |
   |---|---|
   | `VITE_SUPABASE_URL` | your project URL |
   | `VITE_SUPABASE_ANON_KEY` | anon key |
   | `VITE_API_URL` | `https://<service>.onrender.com/api/v1` |

4. Deploy, and note the address, for example `https://metriverify.vercel.app`.

## 4. Connect them

1. **Render → the service → Environment**: set both `CLIENT_ORIGINS` and `PUBLIC_VERIFY_BASE_URL` to the Vercel address, with no trailing slash, then save. Render redeploys by itself.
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
| Client shows "Could not reach the server" | `VITE_API_URL` is wrong, or `CLIENT_ORIGINS` on Render doesn't exactly match the Vercel address. |
| Render deploy fails health check | A required variable is missing. The deploy log names it ("Invalid server configuration"). |
| First request after a pause is slow | The free Render service was asleep. It wakes in about 30–60 seconds. |
| Refreshing a page on Vercel gives 404 | Root Directory isn't `client`, so `vercel.json` wasn't used. |
| Emails link to localhost | Supabase Site URL wasn't updated in step 4. |
| Changed `VITE_*` values have no effect | Vite bakes them in at build time. Redeploy on Vercel after changing them. |
