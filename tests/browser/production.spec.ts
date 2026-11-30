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
  await expect(page.locator('#text-forecast')).not.toHaveAttribute('open', '');
  await page.getByText('Text forecast', { exact: true }).click();
  await expect(page.locator('#text-current')).toContainText('Rain');
  await expect(page.locator('#text-hourly tr')).toHaveCount(12);
  await expect(page.locator('#text-daily tr')).toHaveCount(7);
  await page.getByText('Text forecast', { exact: true }).click();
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
  await expect(page.locator('#graphics-retry')).toBeVisible();
  await expect(page.locator('#text-current')).toContainText('Rain');
  await expect(page.locator('#text-daily tr')).toHaveCount(7);
  await page.route('https://geocoding-api.open-meteo.com/v1/search?**', (route) =>
    route.fulfill({
      json: {
        results: [
          {
            name: 'Portland',
            latitude: 45.52,
            longitude: -122.68,
            admin1: 'Oregon',
            country: 'United States',
          },
        ],
      },
    }),
  );
  await page.getByLabel('Search city').fill('Portland');
  await page.getByRole('button', { name: 'Portland, Oregon, United States' }).press('Enter');
  await expect(page.locator('#text-location')).toContainText('Portland');
  await expect(page.locator('#text-current')).toContainText('Rain');
});

test('graphics device loss leaves the text forecast usable', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.geolocation, 'getCurrentPosition', {
      value: () => {},
      configurable: true,
    });
    const original = GPUAdapter.prototype.requestDevice;
    GPUAdapter.prototype.requestDevice = async function (descriptor) {
      const device = await original.call(this, descriptor);
      let reportLoss: (info: { reason: string; message: string }) => void = () => {};
      const lost = new Promise((resolve) => {
        reportLoss = resolve;
      });
      Object.defineProperty(device, 'lost', { value: lost, configurable: true });
      window.addEventListener(
        'pixether-test-device-loss',
        () => reportLoss({ reason: 'unknown', message: 'Simulated device loss' }),
        { once: true },
      );
      return device;
    };
  });
  await page.route('https://api.open-meteo.com/v1/forecast?**', (route) =>
    route.fulfill({ json: showcaseForecast() }),
  );
  await page.goto('/');
  await expect(page.locator('#world')).toHaveAttribute('aria-busy', 'false', { timeout: 60000 });
  await expect(page.locator('#error')).toBeHidden();
  await page.evaluate(() => window.dispatchEvent(new Event('pixether-test-device-loss')));
  await expect(page.locator('#error')).toBeVisible();
  await expect(page.locator('#graphics-retry')).toBeVisible();
  await expect(page.locator('#text-current')).toContainText('Rain');
});

test('disabled JavaScript shows an explicit requirement instead of a stalled forecast', async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto('http://127.0.0.1:4173/');
    await expect(page.locator('body noscript p')).toBeVisible();
    await expect(page.locator('#world')).toBeHidden();
  } finally {
    await context.close();
  }
});

test('production forecast loads when opened in a background tab', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    Object.defineProperty(navigator.geolocation, 'getCurrentPosition', {
      value: () => {},
      configurable: true,
    });
  });
  await page.route('https://api.open-meteo.com/v1/forecast?**', (route) =>
    route.fulfill({ json: showcaseForecast() }),
  );
  await page.goto('/');
  await expect(page.locator('#forecast-status')).toContainText('Updated', { timeout: 30000 });
  await expect(page.locator('#text-hourly tr')).toHaveCount(12);
  await expect(page.locator('#text-daily tr')).toHaveCount(7);
});

test('production forecast recovers after reconnect', async ({ page }) => {
  let offline = true;
  await page.addInitScript(() => {
    Object.defineProperty(navigator.geolocation, 'getCurrentPosition', {
      value: () => {},
      configurable: true,
    });
  });
  await page.route('https://api.open-meteo.com/v1/forecast?**', (route) =>
    offline ? route.abort('internetdisconnected') : route.fulfill({ json: showcaseForecast() }),
  );
  await page.goto('/');
  await expect(page.locator('#forecast-status')).toContainText('Forecast unavailable');
  offline = false;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('#forecast-status')).toContainText('Updated');
  await expect(page.locator('#text-hourly tr')).toHaveCount(12);
});

test('mobile forecast retries a transient failure and keeps the credits compact', async ({
  page,
}) => {
  await page.setViewportSize({ width: 393, height: 700 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator.geolocation, 'getCurrentPosition', {
      value: () => {},
      configurable: true,
    });
  });
  let calls = 0;
  await page.route('https://api.open-meteo.com/v1/forecast?**', (route) => {
    calls++;
    return calls === 1 ? route.abort('failed') : route.fulfill({ json: showcaseForecast() });
  });
  await page.goto('/');
  await expect(page.locator('#forecast-status')).toContainText('Updated', { timeout: 30000 });
  expect(calls).toBe(2);
  await expect(page.locator('#forecast-retry')).toBeHidden();
  await expect(page.locator('#world')).toHaveAttribute('aria-busy', 'false', { timeout: 60000 });
  await page.locator('#text-forecast').evaluate((el) => el.removeAttribute('open'));
  const credits = await page.locator('#attribution').boundingBox();
  expect(credits!.width).toBeLessThan(200);
  expect(credits!.height).toBeLessThan(40);
  await page.getByText('Text forecast', { exact: true }).click();
  await expect(page.locator('#text-hourly tr')).toHaveCount(12);
  await expect(page.locator('#text-daily tr')).toHaveCount(7);
  await expect(page.getByRole('link', { name: 'Licenses' })).toBeVisible();
});
