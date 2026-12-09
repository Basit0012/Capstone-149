import { test as base, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';

export const API = 'http://localhost:4100';
const SUPABASE = 'https://e2e.supabase.test';

/** Accounts known to the e2e API (backend/tests/helpers/fakes.ts). */
export const ACCOUNTS = {
  merchant: 'aaaaaaaa-0000-4000-8000-000000000001',
  admin: 'aaaaaaaa-0000-4000-8000-000000000002',
  officer: 'aaaaaaaa-0000-4000-8000-000000000003',
  lab: 'aaaaaaaa-0000-4000-8000-000000000006',
  approver: 'aaaaaaaa-0000-4000-8000-000000000009',
} as const;
export type AccountKey = keyof typeof ACCOUNTS;

const emailFor = (k: AccountKey) => `${k}@e2e.test`;

/**
 * Stands in for Supabase Auth and Storage. Signing in as "<key>@e2e.test"
 * yields the access token "t-<key>", which the e2e API accepts. Uploads to
 * signed URLs are forwarded to the e2e API's object store.
 */
export async function fakeSupabase(context: BrowserContext): Promise<void> {
  await context.route(`${SUPABASE}/auth/v1/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/token')) {
      const body = route.request().postDataJSON() as { email?: string; password?: string };
      const key = (body.email ?? '').split('@')[0] as AccountKey;
      if (!(key in ACCOUNTS) || body.password !== 'correct-horse-battery') {
        return route.fulfill({ status: 400, json: { error: 'invalid_grant', error_description: 'Invalid login credentials', code: 'invalid_credentials', msg: 'Invalid login credentials' } });
      }
      const now = Math.floor(Date.now() / 1000);
      return route.fulfill({
        json: {
          access_token: `t-${key}`,
          token_type: 'bearer',
          expires_in: 3600,
          expires_at: now + 3600,
          refresh_token: `r-${key}`,
          user: { id: ACCOUNTS[key], aud: 'authenticated', role: 'authenticated', email: emailFor(key), app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() },
        },
      });
    }
    if (url.pathname.endsWith('/logout')) return route.fulfill({ status: 204, body: '' });
    return route.fulfill({ status: 404, json: { msg: 'not mocked' } });
  });

  await context.route(`${SUPABASE}/storage/v1/object/upload/sign/**`, async (route) => {
    const url = new URL(route.request().url());
    const [, objectPath] = url.pathname.split('/storage/v1/object/upload/sign/inspection-photos/');
    const res = await fetch(`${API}/__e2e/objects?path=${encodeURIComponent(decodeURIComponent(objectPath ?? ''))}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/octet-stream' },
      body: new Uint8Array(route.request().postDataBuffer() ?? Buffer.alloc(0)),
    });
    return route.fulfill({ status: res.status, json: await res.json() });
  });
}

export async function signIn(page: Page, who: AccountKey): Promise<void> {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(emailFor(who));
  await page.getByLabel('Password').fill('correct-horse-battery');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: /^Welcome/ })).toBeVisible();
}

/** A separate browser session (own storage) signed in as one account. */
export async function sessionAs(browser: Browser, who: AccountKey): Promise<Page> {
  const context = await browser.newContext();
  await fakeSupabase(context);
  const page = await context.newPage();
  await signIn(page, who);
  return page;
}

export const test = base.extend<{ resetApi: void }>({
  resetApi: [
    async ({}, use) => {
      await fetch(`${API}/__e2e/reset`, { method: 'POST' });
      await use();
    },
    { auto: true },
  ],
  context: async ({ context }, use) => {
    await fakeSupabase(context);
    await use(context);
  },
});

export { expect };

/** A tiny valid PNG (1x1), enough to pass the API's file-signature check. */
export const PNG_1PX = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);
