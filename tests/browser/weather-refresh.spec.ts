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
