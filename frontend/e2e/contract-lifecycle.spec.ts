import { test, expect } from '@playwright/test';

test.describe('ECLMS contract lifecycle navigation', () => {
  test('admin signs in and navigates contracts, obligations, and finances', async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('Username').fill('admin');
    await page.getByLabel('Password').fill('admin');
    await page.getByRole('button', { name: 'Sign In' }).click();
    await expect(page.getByText('System Administrator')).toBeVisible({ timeout: 15_000 });

    await page.goto('/#/contracts');
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 15_000 });

    await page.goto('/#/obligations');
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 15_000 });

    await page.goto('/#/finances');
    await expect(page.getByRole('heading').first()).toBeVisible({ timeout: 15_000 });
  });
});
