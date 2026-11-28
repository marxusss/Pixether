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
