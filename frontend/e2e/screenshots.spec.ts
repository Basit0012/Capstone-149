import type { Browser, Page } from '@playwright/test';
import { ACCOUNTS, expect, fakeSupabase, PNG_1PX, signIn, test, type AccountKey } from './fixtures';

/**
 * Captures the README screenshots in docs/screenshots/ by replaying the full
 * certification journey against the in-memory test API. Uses test accounts
 * and sample data only. Skipped unless SCREENSHOTS=1:
 *
 *   SCREENSHOTS=1 npx playwright test e2e/screenshots.spec.ts
 */
test.skip(!process.env.SCREENSHOTS, 'Set SCREENSHOTS=1 to capture README screenshots');
test.setTimeout(180_000);

const OUT = '../docs/screenshots';
const VIEWPORT = { width: 1440, height: 900 };

async function shot(page: Page, name: string, fullPage = false) {
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready);
  // Hide transient notifications so they don't cover the page.
  const hide = await page.addStyleTag({ content: '[data-sonner-toaster] { display: none !important; }' });
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage });
  await hide.evaluate((el) => (el as Element).remove());
}

async function open(browser: Browser, theme: 'light' | 'dark' = 'light', who?: AccountKey, viewport = VIEWPORT): Promise<Page> {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  await context.addInitScript((t) => localStorage.setItem('mv-theme', t), theme);
  await fakeSupabase(context);
  const page = await context.newPage();
  if (who) await signIn(page, who);
  return page;
}

test('capture README screenshots', async ({ browser }) => {
  // Public pages.
  const visitor = await open(browser);
  await visitor.goto('/');
  await shot(visitor, '01-home');
  await visitor.goto('/sign-in');
  await shot(visitor, '04-sign-in');
  const dark = await open(browser, 'dark');
  await dark.goto('/');
  await shot(dark, '02-home-dark');
  const phone = await open(browser, 'light', undefined, { width: 390, height: 844 });
  await phone.goto('/');
  await shot(phone, '03-home-mobile');

  // Merchant registers an instrument and applies.
  const merchant = await open(browser, 'light', 'merchant');
  await shot(merchant, '05-merchant-dashboard');
  await merchant.goto('/instruments/new');
  await merchant.getByLabel('Instrument type').selectOption('weighing_scale');
  await merchant.getByLabel('Jurisdiction').selectOption({ label: 'Jalandhar Central (PB-JAL-C)' });
  await merchant.getByLabel('Manufacturer').fill('Essae Teraoka');
  await merchant.getByLabel('Model').fill('DS-852');
  await merchant.getByLabel('Serial number').fill('ET-2026-04417');
  await merchant.getByLabel('Capacity').fill('30 kg');
  await merchant.getByLabel('Accuracy class').fill('Class III');
  await merchant.getByLabel('Location').fill('Shop 14, Model Town Market');
  await shot(merchant, '06-register-instrument');
  await merchant.getByRole('button', { name: 'Register instrument' }).click();
  await expect(merchant.getByRole('heading', { name: 'Essae Teraoka DS-852' })).toBeVisible();
  await merchant.getByRole('button', { name: 'Apply for verification' }).click();
  await merchant.getByRole('button', { name: 'Submit application' }).click();
  await expect(merchant).toHaveURL(/\/applications\/[0-9a-f-]{36}$/);
  const caseUrl = new URL(merchant.url()).pathname;

  // Admin assigns the field officer.
  const admin = await open(browser, 'light', 'admin');
  await admin.goto(caseUrl);
  await admin.getByRole('button', { name: 'Assign officer' }).click();
  await admin.locator(`input[name="assignee"][value="${ACCOUNTS.officer}"]`).check();
  await shot(admin, '07-assign-officer');
  await admin.getByRole('dialog').getByRole('button', { name: 'Assign' }).click();
  await expect(admin.getByText('Officer assigned')).toBeVisible();

  // Officer records the inspection.
  const officer = await open(browser, 'light', 'officer');
  await officer.goto(caseUrl);
  await officer.getByRole('link', { name: 'Record inspection' }).click();
  await officer.getByRole('group', { name: 'Overall result' }).getByText('Pass').click();
  for (const label of await officer.locator('label:has(input[value="pass"])').all()) await label.click();
  await officer.getByLabel('Reference standards used').fill('F1 set #4471');
  await officer.getByLabel('MPE applied').fill('±5 g');
  await officer.getByTestId('photo-input').setInputFiles({ name: 'scale.png', mimeType: 'image/png', buffer: PNG_1PX });
  await expect(officer.getByRole('button', { name: 'Remove photo' })).toHaveCount(1);
  await officer.getByRole('button', { name: 'Save draft' }).click();
  await expect(officer.getByText('Before you can submit')).toHaveCount(0);
  await officer.evaluate(() => window.scrollTo(0, 0));
  await shot(officer, '08-record-inspection');
  await officer.getByRole('button', { name: 'Submit inspection' }).click();
  await expect(officer.getByText('Inspected').first()).toBeVisible();

  // A different officer with approval authority reviews, approves and issues.
  const approver = await open(browser, 'light', 'approver');
  await approver.goto(caseUrl);
  await approver.getByRole('link', { name: 'Review and decide' }).click();
  await approver.getByRole('button', { name: 'Approve' }).click();
  await shot(approver, '09-review-and-decide');
  await approver.getByRole('button', { name: 'Record decision' }).click();
  await expect(approver).toHaveURL(new RegExp(`${caseUrl}$`));
  await approver.getByRole('button', { name: 'Issue certificate' }).click();
  await expect(approver).toHaveURL(/\/certificates\/[0-9a-f-]{36}$/);
  await expect(approver.getByRole('img', { name: /QR code to verify MV-/ })).toBeVisible();
  await shot(approver, '10-certificate');
  const verifyHref = (await approver.getByRole('link', { name: 'Open verification page' }).getAttribute('href'))!;

  // Anyone scans the QR code.
  await visitor.goto(verifyHref);
  await expect(visitor.getByTestId('verify-result')).toContainText(/valid/i);
  await shot(visitor, '11-public-verify-valid');
  await visitor.goto(verifyHref.replace(/s=([^&]{4})/, 's=AAAA'));
  await expect(visitor.getByTestId('verify-result')).not.toContainText(/^valid/i);
  await shot(visitor, '12-public-verify-tampered');

  // Administration.
  await admin.goto('/admin/users');
  await expect(admin.getByRole('table')).toBeVisible();
  await shot(admin, '13-admin-users');
  await admin.goto('/admin/audit');
  await shot(admin, '14-admin-audit-log');
  await admin.goto('/dashboard');
  await shot(admin, '15-admin-dashboard');

  // Merchant view after issue, in the dark theme.
  const merchantDark = await open(browser, 'dark', 'merchant');
  await merchantDark.goto('/certificates');
  await shot(merchantDark, '16-merchant-certificates-dark');
});
