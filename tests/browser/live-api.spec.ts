import { test, expect } from '@playwright/test';

test('live Open-Meteo forecast loads in the production bundle', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.geolocation, 'getCurrentPosition', {
      value: () => {},
      configurable: true,
    });
  });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(page.locator('#forecast-status')).toContainText('Updated', { timeout: 30000 });
  await expect(page.locator('#world')).toHaveAttribute('aria-busy', 'false', { timeout: 60000 });
  await expect(page.locator('#error')).toBeHidden();
  expect(errors).toEqual([]);
});
