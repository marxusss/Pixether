import { expect, type Page } from '@playwright/test';
export type Inspection = Awaited<ReturnType<NonNullable<Window['__pixetherInspect']>>>;

export function browserControls(page: Page) {
  async function state() {
    const value = await page.evaluate(() => window.__pixetherUI?.());
    if (!value) throw Error('Pixether debug state is unavailable');
    return value;
  }
  const inspect = () =>
    page.evaluate(() => {
      if (!window.__pixetherInspect) throw Error('Pixether GPU inspection is unavailable');
      return window.__pixetherInspect();
    });
  async function panel(id: string) {
    const result = (await state()).panels.find((panel) => panel.id === id);
    if (!result) throw Error('Missing panel ' + id);
    return result;
  }
  async function click(id: string) {
    if (id.startsWith('weather:')) {
      await page.evaluate((mode) => window.__pixetherPreview!(mode), id.slice(8));
      return;
    }
    const hit = (await state()).hits.find((hit) => hit.id === id);
    if (!hit) throw Error('Missing control ' + id);
    await page.mouse.click(hit.rect.x + hit.rect.w / 2, hit.rect.y + hit.rect.h / 2);
  }
  const capture = (name: string) =>
    page.screenshot({
      path: 'test-results/captures/weather-' + name + '.jpg',
      type: 'jpeg',
      quality: 92,
    });
  const waitForScene = () =>
    expect
      .poll(
        async () => {
          const value = await page.evaluate(() => window.__pixetherUI?.());
          if (value?.error) throw Error(value.error);
          return value?.frames ?? 0;
        },
        { timeout: 60000 },
      )
      .toBeGreaterThan(20);
  return { state, inspect, panel, click, capture, waitForScene };
}
