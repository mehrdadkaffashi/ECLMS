import { test, expect } from '@playwright/test';

test.describe('ECLMS authentication', () => {
  test('logs in with seeded admin and reaches the dashboard', async ({ page }) => {
    await page.goto('/');

    await page.getByLabel('Username').fill('admin');
    await page.getByLabel('Password').fill('admin');
    await page.getByRole('button', { name: 'Sign In' }).click();

    // Sidebar / navigation header should appear after login.
    await expect(page.getByText('System Administrator')).toBeVisible({ timeout: 15_000 });
  });

  test('shows an error for invalid credentials', async ({ page }) => {
    await page.goto('/');

    await page.getByLabel('Username').fill('admin');
    await page.getByLabel('Password').fill('wrong-password');
    await page.getByRole('button', { name: 'Sign In' }).click();

    await expect(page.getByText(/Invalid credentials|Incorrect/)).toBeVisible({ timeout: 15_000 });
  });
});