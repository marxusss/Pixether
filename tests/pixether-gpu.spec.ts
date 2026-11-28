import { test, expect } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { showcaseForecast } from './fixtures/weather.ts';
import { Matter } from '../src/simulation/materials.ts';
test('scene-native weather instrument on WebGPU', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => {
    errors.push(String(e));
    console.log('PAGE ERROR', e);
  });
  page.on('console', (m) => {
    if (m.type() === 'error') console.log('BROWSER ERROR', m.text());
  });
  mkdirSync('test-results/captures', { recursive: true });
  const report: any = {};
  const state = () => page.evaluate(() => (window as any).__pixetherUI());
  const inspect = () => page.evaluate(async () => await (window as any).__pixetherInspect());
  const count = (s: any, m: number) =>
    s.cells.filter((x: number, i: number) => x === m && !s.chambers[i]).length;
  const click = async (id: string) => {
    let h = (await state()).hits.find((h: any) => h.id === id);
    if (id.startsWith('weather:')) {
      await page.evaluate((mode) => (window as any).__pixetherPreview(mode), id.slice(8));
      return;
    }
    if (!h) throw Error('Missing control ' + id);
    await page.mouse.click(h.rect.x + h.rect.w / 2, h.rect.y + h.rect.h / 2);
  };
  const drag = async () => {
    const p = (await state()).panels.find((p: any) => p.id === 'current');
    await page.mouse.move(p.x + p.w / 2 - 32, p.y - p.h / 2 + 25);
    await page.mouse.down();
    await page.mouse.move(p.x + p.w / 2 - 112, p.y - p.h / 2 - 85, { steps: 28 });
    await page.waitForTimeout(450);
    await page.mouse.up();
    await page.waitForTimeout(300);
  };
  const capture = (name: string) =>
    page.screenshot({
      path: 'test-results/captures/weather-' + name + '.jpg',
      type: 'jpeg',
      quality: 92,
    });
  try {
    await page.route('https://api.open-meteo.com/v1/forecast?**', (route) =>
      route.fulfill({ json: showcaseForecast() }),
    );
    await page.route('https://geocoding-api.open-meteo.com/v1/search?**', (route) => {
      const q = new URL(route.request().url()).searchParams.get('name');
      if (q === 'unavailable') return route.fulfill({ status: 503 });
      return route.fulfill({
        json: {
          results:
            q === 'Portland'
              ? [
                  {
                    name: 'Portland',
                    latitude: 45.52,
                    longitude: -122.68,
                    admin1: 'Oregon',
                    country: 'United States',
                  },
                ]
              : [],
        },
      });
    });
    await page.goto('/');
    await expect
      .poll(
        async () => {
          const s = await state();
          if (s?.error) throw Error(s.error);
          return s?.frames ?? 0;
        },
        { timeout: 60000 },
      )
      .toBeGreaterThan(20);
    await expect
      .poll(async () => (await state()).condition, { timeout: 15000 })
      .not.toBe('Loading forecast');
    report.live = (await state()).condition;
    report.dom = await page.locator('body > *').evaluateAll((es) => es.map((e) => e.tagName));
    expect(report.dom).toEqual(['CANVAS', 'INPUT', 'OUTPUT', 'ASIDE', 'SCRIPT']);
    await expect(page.locator('#attribution')).toContainText('Open-Meteo');
    await click('weather:rainy');
    await page.waitForTimeout(5000);
    const snap = await inspect();
    report.water = count(snap, Matter.water);
    report.inlay = count(snap, Matter.inlay);
    // Native lettering also occupies protected surfaces over forecast chambers.
    // The exterior-material counter intentionally excludes those chambers.
    report.nativeText = snap.cells.filter(
      (m: number) => m === Matter.lettering || m === Matter.accent,
    ).length;
    report.resolution = [snap.width, snap.height];
    expect(report.resolution).toEqual([640, 640]);
    expect(report.nativeText).toBeGreaterThan(1500);
    report.glyphs = snap.glyphs;
    report.bitmapPixels = snap.bitmapPixels;
    expect(report.bitmapPixels).toBeGreaterThan(1000);
    expect(report.water).toBeGreaterThan(100);
    expect(report.inlay).toBeGreaterThan(200);
    expect(report.glyphs).toBeGreaterThan(50);
    report.waterInside = snap.cells.filter(
      (n: number, i: number) => n === 3 && snap.mask[i] !== 0,
    ).length;
    expect(report.waterInside).toBe(0);
    report.tones = [...new Set(snap.mask.filter(Boolean))];
    expect(report.tones.length).toBe(4);
    await capture('rain');
    await page.waitForTimeout(18000);
    const sustained = await inspect();
    report.sustainedRain = count(sustained, Matter.water);
    expect(report.sustainedRain).toBeLessThan(34000);
    await capture('sustained-rain');
    await drag();
    const moving = await inspect();
    report.changedObstacleCells = snap.mask.filter(
      (n: number, i: number) => n !== moving.mask[i],
    ).length;
    expect(report.changedObstacleCells).toBeGreaterThan(100);
    const s = await state();
    const a = s.arena;
    report.cardProtected = s.panels.every((p: any) =>
      p.vertices.every(
        (v: any) =>
          v.x >= a.x - 1 && v.x <= a.x + a.w + 1 && v.y >= a.y - 1 && v.y <= a.y + a.h + 1,
      ),
    );
    report.minVertex = Math.min(
      ...s.panels.flatMap((p: any) =>
        p.vertices.map((v: any) => Math.min(v.x, v.y, 1440 - v.x, 900 - v.y)),
      ),
    );
    expect(report.cardProtected).toBe(true);
    await capture('drag');
    await click('reset');
    const d0 = (await state()).panels.find((p: any) => p.id === 'daily');
    await page.mouse.move(d0.x + d0.w / 2 - 25, d0.y - d0.h / 2 + 22);
    await page.mouse.down();
    await page.mouse.move(d0.x + d0.w / 2 - 85, d0.y + d0.h / 2 + 95, { steps: 35 });
    await page.waitForTimeout(650);
    await page.mouse.up();
    await page.waitForTimeout(450);
    const d1 = (await state()).panels.find((p: any) => p.id === 'daily');
    report.weekRotation = d1.angle;
    report.weekVerticalTravel = d1.y - d0.y;
    expect(Math.abs(d1.angle)).toBeGreaterThan(0.025);
    expect(Math.hypot(d1.x - d0.x, d1.y - d0.y)).toBeGreaterThan(10);
    await capture('weekly-rotation');
    await click('reset');
    await click('weather:snowy');
    await page.waitForTimeout(5500);
    await capture('snow');
    await page.evaluate(() => (window as any).__pixetherHold(true));
    await page.waitForTimeout(300);
    const before = await inspect();
    await drag();
    const after = await inspect();
    report.snowConservation = {
      before: count(before, Matter.sand),
      after: count(after, Matter.sand),
      ...after.displacement,
    };
    expect(report.snowConservation.before).toBeGreaterThan(100);
    expect(after.displacement.overflow).toBe(0);
    expect(after.displacement.queued).toBe(0);
    expect(report.snowConservation.after).toBe(report.snowConservation.before);
    await capture('snow-drag');
    await click('reset');
    await page.evaluate(() => (window as any).__pixetherHold(false));
    await click('weather:foggy');
    await page.waitForTimeout(4000);
    report.fog = count(await inspect(), Matter.mist);
    expect(report.fog).toBeGreaterThan(100);
    await capture('fog');
    await click('weather:clear');
    await page.waitForTimeout(1500);
    await capture('clear');
    const loc0 = (await state()).panels.find((p: any) => p.id === 'location');
    await page.mouse.move(loc0.x, loc0.y);
    await page.mouse.down();
    await page.mouse.move(loc0.x + 240, loc0.y + 30, { steps: 32 });
    await page.waitForTimeout(900);
    await page.mouse.up();
    await page.waitForTimeout(300);
    const loc1 = (await state()).panels.find((p: any) => p.id === 'location');
    report.locationTravel = Math.hypot(loc1.x - loc0.x, loc1.y - loc0.y);
    expect(report.locationTravel).toBeGreaterThan(40);
    await drag();
    const clean = await inspect();
    const stray = clean.cells.filter(
      (n: number, k: number) =>
        clean.mask[k] === 0 &&
        !clean.chambers[k] &&
        [1, 5, 6, 7, 8, 9, 11, 12, 15, 16, 18, 19].includes(n),
    ).length;
    report.straySolidCells = stray;
    expect(stray).toBe(0);
    report.maxPenetration = (await state()).maxPenetration;
    report.maxStep = (await state()).maxStep;
    expect(report.maxPenetration).toBeLessThanOrEqual(0.55);
    await capture('location-drag');
    await click('reset');
    const ctrl0 = (await state()).panels.find((p: any) => p.id === 'controls');
    await page.mouse.move(ctrl0.x, ctrl0.y - ctrl0.h / 2 + 3);
    await page.mouse.down();
    await page.mouse.move(ctrl0.x + 180, ctrl0.y - ctrl0.h / 2 - 40, { steps: 20 });
    await page.waitForTimeout(500);
    await page.mouse.up();
    await page.waitForTimeout(300);
    const ctrl1 = (await state()).panels.find((p: any) => p.id === 'controls');
    report.controlsTravel = Math.hypot(ctrl1.x - ctrl0.x, ctrl1.y - ctrl0.y);
    expect(report.controlsTravel).toBeGreaterThan(20);
    await capture('controls-drag');
    await click('reset');
    await click('weather:night');
    await page.waitForTimeout(1500);
    await capture('night');
    await click('brush:1');
    await page.mouse.move(45, 300);
    await page.mouse.down();
    await page.mouse.move(45, 510, { steps: 24 });
    await page.mouse.up();
    await page.waitForTimeout(400);
    const region = (s: any) =>
      s.cells.reduce((sum: number, n: number, i: number) => {
        const x = s.view.left + (((i % s.width) + 0.5) * s.view.width) / s.width,
          y = s.view.top + ((Math.floor(i / s.width) + 0.5) * s.view.height) / s.height;
        return sum + (n === 1 && x >= 25 && x <= 65 && y >= 280 && y <= 530 ? 1 : 0);
      }, 0);
    report.paintedRock = region(await inspect());
    expect(report.paintedRock).toBeGreaterThan(30);
    await capture('paint');
    await click('brush:21');
    await page.mouse.move(45, 330);
    await page.mouse.down();
    await page.mouse.move(45, 480, { steps: 16 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    const smashed = await inspect();
    report.rockAfterSmash = region(smashed);
    report.rubble = count(smashed, Matter.obsidian);
    expect(report.rockAfterSmash).toBeLessThan(report.paintedRock);
    expect(report.rubble).toBeGreaterThan(0);
    await capture('smash');
    await click('brush:0');
    await page.mouse.move(45, 285);
    await page.mouse.down();
    await page.mouse.move(45, 525, { steps: 28 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    report.remainingPaintedRock = region(await inspect());
    expect(report.remainingPaintedRock).toBeLessThan(5);
    await click('weather:clear');
    await click('brush:1');
    const lp = (await state()).panels.find((p: any) => p.id === 'location');
    await page.mouse.move(lp.x + lp.w / 2 + 40, lp.y);
    await page.mouse.down();
    await page.mouse.move(lp.x + lp.w / 2 + 95, lp.y, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(150);
    const solidBefore = count(await inspect(), Matter.rock);
    await page.mouse.move(lp.x, lp.y);
    await page.mouse.down();
    await page.mouse.move(lp.x + 175, lp.y, { steps: 25 });
    await page.waitForTimeout(700);
    await page.mouse.up();
    await page.waitForTimeout(300);
    const solidAfter = count(await inspect(), Matter.rock);
    report.rockSweep = { before: solidBefore, after: solidAfter };
    expect(solidBefore).toBeGreaterThan(0);
    expect(solidAfter).toBeLessThan(solidBefore);
    await capture('solid-sweep');
    await click('reset');
    await click('unit');
    await click('search');
    await page.locator('#search').fill('nonexistent');
    await expect.poll(async () => (await state()).searchStatus).toBe('NO RESULTS');
    await page.locator('#search').fill('unavailable');
    await expect.poll(async () => (await state()).searchStatus).toBe('SEARCH UNAVAILABLE');
    await page.locator('#search').fill('Portland');
    await expect
      .poll(async () => (await state()).results.length, { timeout: 15000 })
      .toBeGreaterThan(0);
    report.searchInputOpacity = await page
      .locator('#search')
      .evaluate((e) => getComputedStyle(e).opacity);
    expect(report.searchInputOpacity).toBe('0');
    await capture('search');
    await click('result:0');
    await expect.poll(async () => (await state()).place).toContain('Portland');
    report.search = (await state()).place;
    await expect
      .poll(async () => (await state()).condition, { timeout: 15000 })
      .not.toBe('Loading forecast');
    report.fps = (await state()).averageFps;
    expect(report.fps).toBeGreaterThan(20);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(800);
    const portrait = await inspect();
    report.portraitCellAspect =
      portrait.view.width / portrait.width / (portrait.view.height / portrait.height);
    expect(report.portraitCellAspect).toBeCloseTo(1, 5);
    await capture('mobile');
    await page.mouse.move(180, 400);
    await page.mouse.wheel(0, 500);
    await expect.poll(async () => (await state()).page).toBe(1);
    await page.waitForTimeout(400);
    await capture('mobile-hourly');
    await click('page:0');
    await click('page:2');
    await page.waitForTimeout(300);
    await capture('mobile-daily');
    expect((await state()).error).toBe('');
    expect(errors).toEqual([]);
  } finally {
    report.errors = errors;
    writeFileSync('test-results/captures/weather.json', JSON.stringify(report, null, 2));
    console.log('WEATHER RESULTS', JSON.stringify(report));
    await capture('last').catch(() => {});
  }
});

test('forecast dioramas and pickaxe', async ({ page }) => {
  mkdirSync('test-results/captures', { recursive: true });
  await page.addInitScript(() => {
    // The desktop GPU runner has no motion hardware. Model the mobile permission
    // response, then send real DOM orientation events through the production handler.
    Object.defineProperty(window.DeviceOrientationEvent, 'requestPermission', {
      configurable: true,
      value: async () => 'granted',
    });
  });
  await page.context().grantPermissions(['geolocation']);
  await page.context().setGeolocation({ latitude: 47.6, longitude: -122.3 });
  const high = showcaseForecast();
  // Complete multi-day hourly data for the selected-day forecast strip.
  const initial = high.hourly.time.length;
  for (let day = 0; day < 7; day++)
    for (let hour = 0; hour < 24; hour++) {
      const time = high.daily.time[day] + 'T' + String(hour).padStart(2, '0') + ':00';
      if (high.hourly.time.includes(time)) continue;
      for (const key of Object.keys(high.hourly))
        high.hourly[key].push(
          key === 'time'
            ? time
            : key === 'is_day'
              ? hour >= 8 && hour < 17
                ? 1
                : 0
              : high.hourly[key][(hour + day) % initial],
        );
    }
  const order = high.hourly.time
    .map((_, j) => j)
    .sort((a, b) => String(high.hourly.time[a]).localeCompare(String(high.hourly.time[b])));
  for (const key of Object.keys(high.hourly))
    high.hourly[key] = order.map((j) => high.hourly[key][j]);
  high.current.wind_speed_10m = 95;
  high.current.wind_gusts_10m = 130;
  high.current.wind_direction_10m = 270;
  await page.route('https://api.open-meteo.com/v1/forecast?**', (route) =>
    route.fulfill({ json: high }),
  );
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const state = () => page.evaluate(() => (window as any).__pixetherUI());
  const inspect = () => page.evaluate(async () => await (window as any).__pixetherInspect());
  const click = async (id: string) => {
    let h = (await state()).hits.find((h: any) => h.id === id);
    if (id.startsWith('weather:')) {
      await page.evaluate((mode) => (window as any).__pixetherPreview(mode), id.slice(8));
      return;
    }
    if (!h) throw Error('Missing ' + id);
    await page.mouse.click(h.rect.x + h.rect.w / 2, h.rect.y + h.rect.h / 2);
  };
  await page.goto('/');
  await expect
    .poll(
      async () => {
        const s = await state();
        if (s?.error) throw Error(s.error);
        return s?.frames ?? 0;
      },
      { timeout: 60000 },
    )
    .toBeGreaterThan(20);
  await expect.poll(async () => (await state()).dioramas, { timeout: 15000 }).toBe(23);
  await page.waitForTimeout(2400);
  await expect.poll(async () => (await state()).place).toBe('Current location');
  const before = await inspect();
  const fastTraces = before.cells.filter((m: number) => m === 26).length;
  expect(fastTraces).toBeGreaterThan(5);
  expect((await state()).mph).toBe(true);
  await click('wind-unit');
  expect((await state()).mph).toBe(false);
  await page.screenshot({
    path: 'test-results/captures/weather-high-wind-kmh.jpg',
    type: 'jpeg',
    quality: 92,
  });
  await click('wind-unit');
  expect((await state()).mph).toBe(true);
  console.log('HIGH WIND', JSON.stringify({ kmh: 95, mph: 59, fastTraces }));
  expect(before.chambers.filter(Boolean).length).toBeGreaterThan(500);
  expect(before.chambers.filter((m: number) => m === 6).length).toBeGreaterThan(50);
  expect(
    before.cells.filter((m: number, i: number) => before.chambers[i] === 8 && m === 1).length,
  ).toBeGreaterThan(50);
  expect(
    before.cells.filter(
      (m: number, i: number) => before.chambers[i] !== 0 && [16, 18, 19].includes(m),
    ).length,
  ).toBeGreaterThan(300);
  expect(before.cells.filter((m: number) => m === 21).length).toBeGreaterThan(40);
  expect(before.cells.filter((m: number) => m === 27 || m === 29).length).toBeGreaterThan(20);
  await page.screenshot({
    path: 'test-results/captures/weather-dioramas.jpg',
    type: 'jpeg',
    quality: 92,
  });
  expect((await state()).hits.filter((h: any) => ['showcase', 'sky-menu'].includes(h.id))).toEqual(
    [],
  );
  expect((await state()).panels.some((p: any) => p.id === 'status' || p.id === 'search')).toBe(
    false,
  );
  expect((await state()).hits.filter((h: any) => h.id.startsWith('design:'))).toEqual([]);
  expect(
    (await state()).hits.filter((h: any) => h.id.startsWith('brush:')).map((h: any) => h.label),
  ).toEqual(['ROCK', 'WATER', 'SNOW', 'LAVA', 'PICKAXE', 'BOLT', 'ERASE']);
  await page.waitForTimeout(900);
  await page.screenshot({
    path: 'test-results/captures/weather-design-1.jpg',
    type: 'jpeg',
    quality: 92,
  });
  await click('weather:thunderstorm');
  await page.waitForTimeout(700);
  expect((await state()).error).toBe('');
  await page.screenshot({
    path: 'test-results/captures/weather-landscape-storm.jpg',
    type: 'jpeg',
    quality: 92,
  });
  for (const mode of ['clear', 'snowy', 'foggy', 'night']) {
    await click('weather:' + mode);
    await page.waitForTimeout(800);
    await page.screenshot({
      path: 'test-results/captures/weather-landscape-' + mode + '.jpg',
      type: 'jpeg',
      quality: 92,
    });
  }
  await click('weather:clear');
  await page.waitForTimeout(700);
  const sunny = await inspect();
  expect(
    sunny.cells.filter((m: number, k: number) => m === 22 && !sunny.chambers[k]).length,
  ).toBeGreaterThan(10);
  await click('weather:live');
  await click('weather:rainy');
  await page.waitForTimeout(4500);
  const rain = await inspect();
  const current = (await state()).panels.find((p: any) => p.id === 'current');
  const inCurrent = (k: number) => {
    const x = rain.view.left + (((k % rain.width) + 0.5) * rain.view.width) / rain.width,
      y = rain.view.top + ((Math.floor(k / rain.width) + 0.5) * rain.view.height) / rain.height;
    return Math.abs(x - current.x) < current.w / 2 && Math.abs(y - current.y) < current.h / 2;
  };
  const buildings = rain.chambers
    .map((m: number, k: number) => (m === 8 && inCurrent(k) ? k : -1))
    .filter((k: number) => k >= 0);
  expect(buildings.length).toBeGreaterThan(10);
  expect(
    buildings.every(
      (k: number) =>
        rain.view.left + (((k % rain.width) + 0.5) * rain.view.width) / rain.width <
        current.x + current.w * 0.08,
    ),
  ).toBe(true);
  expect(
    rain.chambers.filter((m: number, k: number) => m === 17 && inCurrent(k)).length,
  ).toBeGreaterThan(0);
  const humid = (k: number) => k === 16 || (k >= 50 && k <= 59);
  const wind = (k: number) => k === 12 || k === 13 || (k >= 60 && k <= 79);
  const humidityWater = rain.cells.filter(
    (m: number, k: number) => m === 3 && humid(rain.chambers[k]),
  ).length;
  const windWater = rain.cells.filter(
    (m: number, k: number) => m === 3 && wind(rain.chambers[k]),
  ).length;
  const humidityMist = rain.cells.filter(
    (m: number, k: number) => m === 24 && humid(rain.chambers[k]),
  ).length;
  const windTraces = rain.cells.filter(
    (m: number, k: number) => m === 26 && wind(rain.chambers[k]),
  ).length;
  const rainCells = rain.cells.filter(
    (m: number, k: number) => m === 3 && rain.chambers[k] !== 0,
  ).length;
  const cloudSources = rain.chambers.filter((m: number) => m >= 80 && m <= 89).length;
  expect(cloudSources).toBeGreaterThan(20);
  console.log(
    'ATMOSPHERE METRICS',
    JSON.stringify({ humidityWater, windWater, humidityMist, windTraces, rainCells }),
  );
  expect(humidityWater).toBeLessThan(5);
  expect(windWater).toBeLessThan(5);
  expect(humidityMist).toBe(0);
  expect(windTraces).toBeGreaterThan(0);
  expect(rainCells).toBeGreaterThan(10);
  await page.screenshot({
    path: 'test-results/captures/weather-natural-rain.jpg',
    type: 'jpeg',
    quality: 92,
  });
  await click('brush:1');
  const hourly = (await state()).panels.find((p: any) => p.id === 'hourly');
  const rockBefore = await inspect();
  await page.mouse.move(hourly.x - hourly.w / 2 - 12, hourly.y);
  await page.mouse.down();
  await page.mouse.move(hourly.x + hourly.w / 2 + 12, hourly.y, { steps: 12 });
  await page.mouse.up();
  await page.waitForTimeout(250);
  const rockAfter = await inspect();
  expect(
    rockAfter.cells.filter((m: number, k: number) => m === 1 && rockAfter.chambers[k] === 1).length,
  ).toBeLessThanOrEqual(
    rockBefore.cells.filter((m: number, k: number) => m === 1 && rockBefore.chambers[k] === 1)
      .length,
  );
  await click('brush:1');
  await click('weather:cloudy');
  await page.waitForTimeout(3500);
  const clouds = await inspect();
  expect(clouds.cells.filter((m: number) => m === 25).length).toBeGreaterThan(10);
  await page.screenshot({
    path: 'test-results/captures/weather-clouds.jpg',
    type: 'jpeg',
    quality: 92,
  });
  await click('weather:live');
  await page.waitForTimeout(500);
  await click('brush:21');
  const card = (await state()).panels.find((p: any) => p.id === 'current');
  const undamaged = await inspect();
  await page.mouse.click(card.x - card.w / 2 + 8, card.y);
  await expect.poll(async () => (await state()).chips).toBe(1);
  const chipped = (await state()).panels.find((p: any) => p.id === 'current');
  expect(chipped.collisionParts).toBeGreaterThan(1);
  expect(chipped.collisionArea).toBeLessThan(card.collisionArea);
  expect((await state()).panels.some((p: any) => p.id === 'current')).toBe(true);
  await expect
    .poll(async () => {
      const s = await inspect();
      return s.mask.filter((m: number, k: number) => !m && undamaged.mask[k]).length;
    })
    .toBeGreaterThan(5);
  await page.mouse.move(card.x - card.w / 2 + 8, card.y);
  await page.mouse.down();
  await page.mouse.move(card.x - card.w / 2 + 110, card.y + 25, { steps: 8 });
  await page.mouse.up();
  expect((await state()).chips).toBeGreaterThan(2);
  await click('brush:100');
  await page.mouse.move(card.x - card.w / 2 + 8, card.y + 30);
  await page.mouse.down();
  await expect.poll(async () => (await state()).chips).toBeGreaterThan(9);
  await expect
    .poll(
      async () => {
        const s = await inspect();
        return s.cells.filter((m: number) => m === 30).length;
      },
      { timeout: 6000, intervals: [50, 100, 150] },
    )
    .toBeGreaterThan(5);
  await expect
    .poll(
      async () => {
        const s = await inspect();
        return s.cells.filter((m: number) => m === 4).length;
      },
      { timeout: 6000, intervals: [50, 100, 150] },
    )
    .toBeGreaterThan(0);
  await page.screenshot({
    path: 'test-results/captures/weather-lightning-impact.jpg',
    type: 'jpeg',
    quality: 92,
  });
  await page.mouse.up();
  await page.screenshot({
    path: 'test-results/captures/weather-pickaxe.jpg',
    type: 'jpeg',
    quality: 92,
  });
  await page.keyboard.press('r');
  await expect.poll(async () => (await state()).dioramas).toBe(23);
  await click('page:1');
  await expect.poll(async () => (await state()).page).toBe(1);
  await expect.poll(async () => (await state()).dioramas).toBe(13);
  await page.waitForTimeout(1000);
  await page.screenshot({
    path: 'test-results/captures/weather-hourly-dioramas.jpg',
    type: 'jpeg',
    quality: 92,
  });
  await click('hour:2');
  expect((await state()).selected).toBe(2);
  await click('play');
  await expect.poll(async () => (await state()).selected, { timeout: 8000 }).toBeGreaterThan(2);
  await click('play');
  const paused = (await state()).selected;
  await page.waitForTimeout(1800);
  expect((await state()).selected).toBe(paused);
  await click('live');
  expect((await state()).playback).toBe(false);
  await click('page:0');
  await click('page:2');
  await expect.poll(async () => (await state()).page).toBe(2);
  await expect.poll(async () => (await state()).dioramas).toBe(13);
  await page.waitForTimeout(1000);
  await page.screenshot({
    path: 'test-results/captures/weather-weekly-dioramas.jpg',
    type: 'jpeg',
    quality: 92,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(500);
  await click('page:0');
  await page.waitForTimeout(1200);
  await page.screenshot({
    path: 'test-results/captures/weather-mobile-dioramas.jpg',
    type: 'jpeg',
    quality: 92,
  });
  await click('search');
  expect((await state()).searching).toBe(true);
  await page.keyboard.press('Escape');
  await click('page:1');
  await expect.poll(async () => (await state()).page).toBe(1);
  await page.waitForTimeout(400);
  await page.screenshot({
    path: 'test-results/captures/weather-mobile-hour-detail.jpg',
    type: 'jpeg',
    quality: 92,
  });
  await click('page:0');
  await click('page:2');
  await click('day:2');
  expect((await state()).selected).toBe(2);
  await page.waitForTimeout(400);
  await page.screenshot({
    path: 'test-results/captures/weather-mobile-day-detail.jpg',
    type: 'jpeg',
    quality: 92,
  });
  await click('page:0');
  await click('tilt');
  await expect.poll(async () => (await state()).tiltEnabled).toBe(true);
  const tiltStart = (await state()).panels.find((p: any) => p.id === 'location');
  await page.evaluate(() => {
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta: 0, gamma: 0 }));
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta: 0, gamma: 22 }));
  });
  await expect
    .poll(
      async () => {
        const p = (await state()).panels.find((p: any) => p.id === 'location');
        return Math.hypot(p.x - tiltStart.x, p.y - tiltStart.y);
      },
      { timeout: 5000 },
    )
    .toBeGreaterThan(1);
  await page.evaluate(() =>
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { beta: 0, gamma: 0 })),
  );
  await click('tilt');
  expect((await state()).tiltEnabled).toBe(false);
  expect((await state()).error).toBe('');
  expect(errors).toEqual([]);
});
