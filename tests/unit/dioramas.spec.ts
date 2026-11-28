import { test, expect } from '@playwright/test';
import { carveDioramas, type Diorama } from '../../src/simulation/dioramas.ts';
import { WIDTH, HEIGHT } from '../../src/simulation/cells.ts';
const rect = { left: 0, top: 0, width: WIDTH, height: HEIGHT } as DOMRect;
const raster = (d: Diorama) =>
  carveDioramas(
    new Uint32Array(WIDTH * HEIGHT).fill(1),
    rect,
    [d],
    new Uint32Array(WIDTH * HEIGHT),
  );
const base: Diorama = {
  owner: 1,
  x: 320,
  y: 320,
  w: 280,
  h: 110,
  angle: 0,
  mode: 'clear',
  day: true,
  kind: 'humidity',
  strength: 0.6,
};
test('humidity conserves the fill fraction and settles downwards at different card rotations', () => {
  for (const angle of [0, 0.25, -0.35, 0.8]) {
    const field = raster({ ...base, angle });
    const water: number[] = [],
      air: number[] = [];
    field.forEach((code, k) => {
      if (code === 116) water.push(Math.floor(k / WIDTH));
      if (code === 117) air.push(Math.floor(k / WIDTH));
    });
    expect(water.length / (water.length + air.length)).toBeCloseTo(0.6, 2);
    expect(Math.min(...water)).toBeGreaterThanOrEqual(Math.max(...air));
  }
  const empty = raster({ ...base, strength: 0 });
  expect(empty.includes(116)).toBe(false);
});
test('a dry current chamber never seeds water or a rain collector', () => {
  for (const mode of ['clear', 'cloudy', 'rainy'] as const) {
    const field = raster({ ...base, kind: 'current', mode, strength: 0 });
    expect(field.includes(111)).toBe(false);
    expect(field.includes(17)).toBe(false);
    expect(field.some((code) => code >= 80 && code <= 89)).toBe(false);
  }
});

test('precipitation shares the sealed gravity-oriented reservoir and has no dry-weather water', () => {
  for (const strength of [0, 0.1, 0.45, 0.9, 1]) {
    for (const angle of [0, 0.35, -0.5, 0.8]) {
      const field = raster({ ...base, kind: 'precip', strength, angle });
      let water = 0,
        air = 0,
        highestWater = Infinity,
        lowestAir = -Infinity;
      for (let k = 0; k < field.length; k++) {
        const y = Math.floor(k / WIDTH);
        if (field[k] === 116) {
          water++;
          highestWater = Math.min(highestWater, y);
        }
        if (field[k] === 117) {
          air++;
          lowestAir = Math.max(lowestAir, y);
        }
      }
      expect(water + air).toBeGreaterThan(0);
      expect(water / (water + air)).toBeCloseTo(strength, 2);
      expect(highestWater).toBeGreaterThanOrEqual(lowestAir);
      expect(field.includes(112)).toBe(false);
      expect(field.some((code) => code >= 30 && code <= 39)).toBe(false);
    }
  }
});

test('dry current weather includes evergreen foreground on the right without extra buildings', () => {
  const field = raster({ ...base, kind: 'current', mode: 'clear', strength: 0 });
  let trees = 0,
    buildings = 0;
  for (let y = 0; y < HEIGHT; y++)
    for (let x = 0; x < WIDTH; x++) {
      if (x < base.x + base.w * 0.07) continue;
      const code = field[y * WIDTH + x];
      if (code === 113) trees++;
      if (code === 8 || code === 114 || code === 115 || code === 20 || code === 28) buildings++;
    }
  expect(trees).toBeGreaterThan(20);
  expect(buildings).toBe(0);
});

test('dioramas cannot carve another card even if their bounds overlap', () => {
  const owners = new Uint32Array(WIDTH * HEIGHT).fill(2);
  const mask = new Uint32Array(WIDTH * HEIGHT).fill(1);
  const climate = new Uint32Array(WIDTH * HEIGHT);
  const field = carveDioramas(mask, rect, [base], climate, owners);
  expect(field.some(Boolean)).toBe(false);
  expect(mask.every((v) => v === 1)).toBe(true);
});
