import { ACCOUNTS, expect, PNG_1PX, sessionAs, test } from './fixtures';

/**
 * The full verification journey across four roles, each in its own browser
 * session: register → apply → assign → inspect (with a photo) → approve →
 * issue → anyone verifies the QR link.
 */
test('merchant to public verification, end to end', async ({ browser }) => {
  // Merchant registers an instrument and applies.
  const merchant = await sessionAs(browser, 'merchant');
  await merchant.getByRole('link', { name: 'Instruments' }).first().click();
  await merchant.getByRole('link', { name: /Register/ }).first().click();
  await merchant.getByLabel('Instrument type').selectOption('weighing_scale');
  await merchant.getByLabel('Jurisdiction').selectOption({ label: 'Jalandhar Central (PB-JAL-C)' });
  await merchant.getByLabel('Manufacturer').fill('Essae Teraoka');
  await merchant.getByLabel('Model').fill('DS-852');
  await merchant.getByLabel('Serial number').fill('ET-E2E-0001');
  await merchant.getByLabel('Capacity').fill('30 kg');
  await merchant.getByLabel('Accuracy class').fill('Class III');
  await merchant.getByLabel('Location').fill('Shop 14, Model Town Market');
  await merchant.getByRole('button', { name: 'Register instrument' }).click();
  await expect(merchant.getByRole('heading', { name: 'Essae Teraoka DS-852' })).toBeVisible();

  await merchant.getByRole('button', { name: 'Apply for verification' }).click();
  await merchant.getByRole('button', { name: 'Submit application' }).click();
  await expect(merchant).toHaveURL(/\/applications\/[0-9a-f-]{36}$/);
  const caseUrl = new URL(merchant.url()).pathname;
  await expect(merchant.getByText('Submitted').first()).toBeVisible();

  // Admin assigns the field officer.
  const admin = await sessionAs(browser, 'admin');
  await admin.goto(caseUrl);
  await admin.getByRole('button', { name: 'Assign officer' }).click();
  await admin.locator(`input[name="assignee"][value="${ACCOUNTS.officer}"]`).check();
  await admin.getByRole('dialog').getByRole('button', { name: 'Assign' }).click();
  await expect(admin.getByText('Officer assigned')).toBeVisible();

  // Officer records the inspection with a photograph and submits.
  const officer = await sessionAs(browser, 'officer');
  await officer.goto(caseUrl);
  await officer.getByRole('link', { name: 'Record inspection' }).click();
  await expect(officer.getByRole('heading', { name: 'Record inspection' })).toBeVisible();
  await officer.getByRole('group', { name: 'Overall result' }).getByText('Pass').click();
  await expect(officer.locator('input[value="PASS"]')).toBeChecked();
  for (const label of await officer.locator('label:has(input[value="pass"])').all()) await label.click();
  await expect(officer.locator('input[value="pass"]:checked')).toHaveCount(8);
  await officer.getByLabel('Reference standards used').fill('F1 set #4471');
  await officer.getByLabel('MPE applied').fill('±5 g');
  await officer.getByTestId('photo-input').setInputFiles({ name: 'scale.png', mimeType: 'image/png', buffer: PNG_1PX });
  await expect(officer.getByRole('button', { name: 'Remove photo' })).toHaveCount(1);
  await officer.getByRole('button', { name: 'Submit inspection' }).click();
  await expect(officer).toHaveURL(new RegExp(`${caseUrl}$`));
  await expect(officer.getByText('Inspected').first()).toBeVisible();

  // The inspecting officer cannot decide their own case.
  await expect(officer.getByRole('link', { name: 'Review and decide' })).toHaveCount(0);

  // A different officer with approval authority approves and issues.
  const approver = await sessionAs(browser, 'approver');
  await approver.goto(caseUrl);
  await approver.getByRole('link', { name: 'Review and decide' }).click();
  await approver.getByRole('button', { name: 'Approve' }).click();
  await approver.getByRole('button', { name: 'Record decision' }).click();
  await expect(approver).toHaveURL(new RegExp(`${caseUrl}$`));
  await approver.getByRole('button', { name: 'Issue certificate' }).click();
  await expect(approver).toHaveURL(/\/certificates\/[0-9a-f-]{36}$/);
  await expect(approver.getByRole('img', { name: /QR code to verify MV-/ })).toBeVisible();
  const verifyHref = await approver.getByRole('link', { name: 'Open verification page' }).getAttribute('href');
  expect(verifyHref).toMatch(/\/verify\/MV-\d{4}-\d{6,}\?s=/);

  // Anyone (no session) scans the QR link and sees a valid certificate.
  const anon = await browser.newPage();
  await anon.goto(verifyHref!);
  await expect(anon.getByTestId('verify-result')).toContainText(/valid/i);
  await expect(anon.getByText('ET-E2E-0001')).toBeVisible();

  // A tampered signature is rejected.
  await anon.goto(verifyHref!.replace(/s=([^&]{4})/, 's=AAAA'));
  await expect(anon.getByTestId('verify-result')).not.toContainText(/^valid/i);

  // The merchant sees the certificate in their list.
  await merchant.goto('/certificates');
  await expect(merchant.getByRole('link', { name: /MV-\d{4}-\d{6,}/ })).toBeVisible();
});
