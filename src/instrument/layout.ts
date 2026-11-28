import type { Rect } from './types.ts';

export function layoutPanels(
  mobile: boolean,
  page: number,
  panel: (id: string, rect: Rect, tone?: number) => unknown,
) {
  const rect = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });
  if (mobile) {
    panel('location', rect(14, 15, 362, 72), 2);
    panel('tools', rect(14, 96, 362, 36), 3);
    if (page === 0) {
      panel('current', rect(14, 141, 362, 218), 2);
      panel('hourly', rect(14, 368, 362, 74), 3);
      panel('daily', rect(14, 451, 362, 74), 4);
      panel('wind', rect(14, 534, 171, 93), 3);
      panel('humidity', rect(205, 534, 171, 93), 4);
      panel('precip', rect(14, 636, 362, 79), 1);
    } else panel(page === 1 ? 'hourly' : 'daily', rect(14, 141, 362, 574), page === 1 ? 3 : 4);
    panel('controls', rect(14, 724, 362, 88), 3);
  } else {
    panel('tools', rect(956, 24, 364, 48), 3);
    panel('location', rect(120, 24, 420, 100), 2);
    if (page === 0) {
      panel('current', rect(120, 150, 1200, 210), 2);
      panel('hourly', rect(120, 374, 596, 242), 3);
      panel('daily', rect(732, 374, 588, 242), 4);
      panel('wind', rect(120, 630, 384, 105), 3);
      panel('humidity', rect(520, 630, 384, 105), 4);
      panel('precip', rect(920, 630, 400, 105), 1);
    } else panel(page === 1 ? 'hourly' : 'daily', rect(120, 150, 1200, 585), page === 1 ? 3 : 4);
    panel('controls', rect(120, 750, 1200, 76), 3);
  }
}
