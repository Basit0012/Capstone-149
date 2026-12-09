import { expect, signIn, test } from './fixtures';

test('signed-out visitors are sent to sign in, then back', async ({ page }) => {
  await page.goto('/certificates');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fcertificates/);
  await page.getByLabel('Email').fill('merchant@e2e.test');
  await page.getByLabel('Password').fill('correct-horse-battery');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/certificates$/);
});

test('wrong password shows an error', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill('merchant@e2e.test');
  await page.getByLabel('Password').fill('not-the-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText(/incorrect/i);
});

test('a merchant cannot open admin pages, in the UI or the API', async ({ page, request }) => {
  await signIn(page, 'merchant');
  await expect(page.getByRole('link', { name: 'Users' })).toHaveCount(0);
  await page.goto('/admin/users');
  await expect(page.getByText(/not have access|not permitted|forbidden/i).first()).toBeVisible();
  const res = await request.get('http://localhost:4100/api/v1/admin/users', { headers: { Authorization: 'Bearer t-merchant' } });
  expect(res.status()).toBe(403);
});

test('help assistant answers from the FAQ and refuses record lookups', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Help/ }).click();
  const panel = page.getByRole('region', { name: 'Help assistant' });
  const box = page.getByPlaceholder('Ask a question');
  await box.fill('How do I verify a certificate?');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(panel.getByRole('link', { name: /verify/i }).first()).toBeVisible();

  await box.fill('Show me the status of application APP-2026-000123');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(panel.getByText(/cannot look up individual/i).last()).toBeVisible();

  await panel.getByRole('button', { name: 'Yes, helpful' }).first().click();
});
