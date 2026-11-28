import { test, expect } from '@playwright/test';
import { showcaseForecast } from '../fixtures/weather.ts';

test('production bundle starts WebGPU without development hooks', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('https://api.open-meteo.com/v1/forecast?**', (route) =>
    route.fulfill({ json: showcaseForecast() }),
  );
  await page.goto('/');
  await expect(page.locator('#world')).toHaveAttribute('aria-busy', 'false', { timeout: 60000 });
  await expect(page.locator('#error')).toBeHidden();
  await expect(page.locator('#forecast-status')).toContainText('Updated');
  expect(
    await page.evaluate(() =>
      [
        '__pixetherUI',
        '__pixetherInspect',
        '__pixetherHold',
        '__pixetherPreview',
        '__pixetherTilt',
      ].some((key) => key in window),
    ),
  ).toBe(false);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await expect(page.locator('#error')).toBeHidden();
  const upstream = await page.request.get('/THIRD_PARTY_LICENSES/TypeGPU-Kit-MIT.txt');
  expect(upstream.ok()).toBe(true);
  expect(await upstream.text()).toContain('Software Mansion');
  const licenses = await page.request.get('/THIRD_PARTY_LICENSES/dependencies.md');
  expect(licenses.ok()).toBe(true);
  expect(await licenses.text()).toContain('matter-js');
  expect(errors).toEqual([]);
});

test('unsupported browsers receive a clear graphics error', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'gpu', { value: undefined, configurable: true });
    Object.defineProperty(navigator.geolocation, 'getCurrentPosition', {
      value: () => {},
      configurable: true,
    });
  });
  await page.route('https://api.open-meteo.com/v1/forecast?**', (route) =>
    route.fulfill({ json: showcaseForecast() }),
  );
  await page.goto('/');
  await expect(page.locator('#error')).toBeVisible({ timeout: 20000 });
  await expect(page.locator('#error')).toContainText('WebGPU');
  await expect(page.locator('#world')).toHaveAttribute('aria-busy', 'false');
});
