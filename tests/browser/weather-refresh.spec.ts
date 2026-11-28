import { test, expect } from '@playwright/test';
import { showcaseForecast } from '../fixtures/weather.ts';

declare global {
  interface Window {
    __weatherVisibility?: (hidden: boolean, advance?: number) => void;
    __weatherDelays?: number[];
  }
}

test('weather refresh policy', async ({ page }) => {
  let calls = 0;
  await page.addInitScript(() => {
    let hidden = false,
      offset = 0;
    const now = Date.now.bind(Date);
    Date.now = () => now() + offset;
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    Object.defineProperty(navigator.geolocation, 'getCurrentPosition', {
      configurable: true,
      value: () => {},
    });
    window.__weatherVisibility = (value: boolean, advance = 0) => {
      hidden = value;
      offset += advance;
      document.dispatchEvent(new Event('visibilitychange'));
    };
    const schedule = window.setTimeout.bind(window);
    const delays: number[] = [];
    window.__weatherDelays = delays;
    window.setTimeout = ((fn: TimerHandler, delay?: number, ...args: unknown[]) => {
      if (delay && delay > 60000) delays.push(delay);
      return schedule(fn, delay, ...args);
    }) as typeof window.setTimeout;
  });
  await page.route('https://api.open-meteo.com/v1/forecast?**', (route) => {
    calls++;
    return route.fulfill({ json: showcaseForecast() });
  });
  const loaded = () => page.evaluate(() => window.__pixetherUI?.()?.condition);
  await page.goto('/');
  await expect.poll(loaded).toBe('Rain');
  expect(calls).toBe(1);
  await expect
    .poll(() =>
      page.evaluate(() => window.__weatherDelays!.some((v: number) => v > 899000 && v <= 900000)),
    )
    .toBe(true);
  await page.reload();
  await expect.poll(loaded).toBe('Rain');
  expect(calls).toBe(1);
  await page.evaluate(() => window.__weatherVisibility!(true, 16 * 60 * 1000));
  await page.waitForTimeout(300);
  expect(calls).toBe(1);
  await page.evaluate(() => window.__weatherVisibility!(false));
  await expect.poll(() => calls).toBe(2);
  await page.evaluate(() => window.__weatherVisibility!(true));
  await page.evaluate(() => window.__weatherVisibility!(false));
  await page.waitForTimeout(300);
  expect(calls).toBe(2);
});

test('expired cached forecast survives an offline reload', async ({ page }) => {
  let offline = false;
  await page.addInitScript(() => {
    Object.defineProperty(navigator.geolocation, 'getCurrentPosition', {
      value: () => {},
      configurable: true,
    });
    // Exercise older-browser compatibility without the newer static AbortSignal helpers.
    Object.defineProperty(AbortSignal, 'any', { value: undefined, configurable: true });
    Object.defineProperty(AbortSignal, 'timeout', { value: undefined, configurable: true });
  });
  await page.route('https://api.open-meteo.com/v1/forecast?**', (route) =>
    offline ? route.abort('internetdisconnected') : route.fulfill({ json: showcaseForecast() }),
  );
  await page.goto('/');
  await expect(page.locator('#forecast-status')).toContainText('Updated');
  await page.evaluate(() => {
    const key = 'pixether:forecasts:v1';
    const entries = JSON.parse(localStorage.getItem(key) ?? '[]') as [string, { at: number }][];
    if (!entries.length) throw Error('Forecast was not cached');
    for (const [, entry] of entries) entry.at -= 16 * 60 * 1000;
    localStorage.setItem(key, JSON.stringify(entries));
  });
  offline = true;
  await page.reload();
  await expect(page.locator('#forecast-status')).toContainText('Stale');
  await page.getByText('Text forecast', { exact: true }).click();
  await expect(page.locator('#text-current')).toContainText('Rain');
  await expect(page.locator('#text-hourly tr')).toHaveCount(12);
});
