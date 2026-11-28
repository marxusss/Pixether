import { test, expect } from '@playwright/test';
import { rasterize, type Polygon } from '../../src/simulation/cave.ts';
import { WIDTH, HEIGHT } from '../../src/simulation/cells.ts';

const rect = { left: 0, top: 0, width: WIDTH, height: HEIGHT } as DOMRect;
const bounds = { left: 0, right: WIDTH - 1, top: 0, bottom: HEIGHT - 1 };
function rectangle(
  owner: number,
  cx: number,
  cy: number,
  w: number,
  h: number,
  angle = 0,
): Polygon {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return Object.assign(
    [
      [-w / 2, -h / 2],
      [w / 2, -h / 2],
      [w / 2, h / 2],
      [-w / 2, h / 2],
    ].map(([x, y]) => ({ x: cx + x * c - y * s, y: cy + x * s + y * c })),
    { owner, tone: 3, center: { x: cx, y: cy }, angle },
  );
}
test('a moving damaged card cannot cut a neighboring card with the same surface tone', () => {
  const neighbor = rectangle(2, 320, 300, 100, 100);
  for (const angle of [0, 0.35, -0.4]) {
    const card = rectangle(1, 215, 300, 100, 100, angle);
    const chip = rectangle(1, 265, 300, 80, 15, angle);
    const owners = new Uint32Array(WIDTH * HEIGHT);
    const mask = rasterize([card, neighbor], rect, { owners, bounds });
    const oldDamage = rasterize([chip], rect, { bounds });
    const clipped = rasterize([chip], rect, { clipTo: owners, bounds });
    let neighborThreatened = 0,
      damage = 0;
    for (let k = 0; k < mask.length; k++) {
      if (owners[k] === 2 && oldDamage[k]) neighborThreatened++;
      if (clipped[k]) {
        damage++;
        expect(owners[k]).toBe(1);
      }
    }
    expect(neighborThreatened).toBeGreaterThan(0);
    expect(damage).toBeGreaterThan(0);
    expect(clipped.some((value, k) => value !== 0 && owners[k] === 2)).toBe(false);
  }
});
test('fractures cannot turn another card into debris, even when the original card disappears', () => {
  const owners = new Uint32Array(WIDTH * HEIGHT);
  const card = rectangle(11, 215, 300, 100, 100),
    neighbor = rectangle(12, 320, 300, 100, 100);
  rasterize([card, neighbor], rect, { owners, bounds });
  const fracture = rectangle(11, 265, 300, 80, 15);
  const result = rasterize([fracture], rect, { clipTo: owners, bounds });
  expect(result.some(Boolean)).toBe(true);
  expect(result.some((value, k) => value !== 0 && owners[k] !== 11)).toBe(false);
});
