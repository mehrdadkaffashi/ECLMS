import { test, expect } from '@playwright/test';

test.describe('Admin Workspace - Offboarding', () => {
  test('navigates to admin and accesses the offboarding panel', async ({ page }) => {
    await page.goto('/');

    // Login as admin
    await page.getByLabel('Username').fill('admin');
    await page.getByLabel('Password').fill('admin');
    await page.getByRole('button', { name: 'Sign In' }).click();

    // Verify logged in
    await expect(page.getByText('System Administrator')).toBeVisible({ timeout: 15_000 });

    // Navigate to Admin workspace
    await page.getByRole('link', { name: 'Administration' }).click();

    // The overview should be visible
    await expect(page.getByText('Keep the workspace governed and ready.')).toBeVisible();

    // Click Offboarding sub-panel
    await page.getByRole('button', { name: 'Tenant offboarding' }).click();

    // Verify Offboarding console renders
    await expect(page.getByText('Tenant offboarding console')).toBeVisible();
    await expect(page.getByPlaceholder('Organization UUID')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Load status' })).toBeVisible();
  });
});