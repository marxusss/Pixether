import { test, expect } from '@playwright/test';
import { layoutPanels } from '../../src/instrument/layout.ts';
import type { Rect } from '../../src/instrument/types.ts';

for (const mobile of [false, true]) {
  for (const page of [1, 2]) {
    test(`expanded page ${page} has separate non-overlapping cards (mobile=${mobile})`, () => {
      const panels: { id: string; rect: Rect }[] = [];
      layoutPanels(mobile, page, (id, rect) => panels.push({ id, rect }));
      const ids = panels.map(({ id }) => id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.filter((id) => id.startsWith('hour-card:'))).toHaveLength(page === 1 ? 12 : 0);
      expect(ids.filter((id) => id.startsWith('day-hour-card:'))).toHaveLength(page === 2 ? 6 : 0);
      expect(ids.filter((id) => id.startsWith('day-card:'))).toHaveLength(page === 2 ? 7 : 0);
      for (const { rect: a } of panels) {
        expect(a.w).toBeGreaterThan(0);
        expect(a.h).toBeGreaterThan(0);
        expect(a.x).toBeGreaterThanOrEqual(0);
        expect(a.y).toBeGreaterThanOrEqual(0);
        expect(a.x + a.w).toBeLessThanOrEqual(mobile ? 390 : 1440);
        expect(a.y + a.h).toBeLessThanOrEqual(mobile ? 844 : 900);
      }
      for (let i = 0; i < panels.length; i++) {
        const a = panels[i].rect;
        for (const { rect: b } of panels.slice(i + 1)) {
          const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
          const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
          expect(overlapX <= 0 || overlapY <= 0).toBe(true);
        }
      }
    });
  }
}
