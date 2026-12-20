import { test, expect } from '@playwright/test';

test.describe('ECLMS enterprise flows', () => {
  test('admin verifies audit hash chain and views reporting charts', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Username').fill('admin');
    await page.getByLabel('Password').fill('admin');
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByText('System Administrator')).toBeVisible({ timeout: 15_000 });

    await page.goto('/#/audit');
    await page.getByRole('button', { name: /Verify Hash Chain/i }).click();
    await expect(page.getByText(/Audit hash chain verified/i)).toBeVisible({ timeout: 15_000 });

    await page.goto('/#/reporting');
    await expect(page.getByText(/Financial Exposure Breakdown/i)).toBeVisible({ timeout: 15_000 });
  });
});
