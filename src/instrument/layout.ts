import type { Rect } from './types.ts';

export function layoutPanels(
  mobile: boolean,
  page: number,
  panel: (id: string, rect: Rect, tone?: number) => unknown,
) {
  const rect = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });
  function expanded(x: number, y: number, w: number, h: number) {
    const gap = mobile ? 4 : 6;
    const grid = (
      prefix: string,
      top: number,
      height: number,
      count: number,
      cols: number,
      tone: number,
    ) => {
      const rows = Math.ceil(count / cols);
      const cw = (w - gap * (cols - 1)) / cols;
      const rh = (height - gap * (rows - 1)) / rows;
      for (let j = 0; j < count; j++)
        panel(
          prefix + j,
          rect(x + (j % cols) * (cw + gap), y + top + Math.floor(j / cols) * (rh + gap), cw, rh),
          tone,
        );
    };
    if (page === 1) {
      const detail = mobile ? 234 : 268;
      panel('hourly', rect(x, y, w, detail), 3);
      grid('hour-card:', detail + gap, h - detail - gap, 12, mobile ? 3 : 6, 3);
    } else {
      const header = 56;
      const samples = mobile ? 112 : 120;
      const stats = mobile ? 46 : 58;
      panel('daily-header', rect(x, y, w, header), 4);
      grid('day-hour-card:', header + gap, samples, 6, mobile ? 3 : 6, 4);
      const statsY = header + samples + 2 * gap;
      panel('daily-stats', rect(x, y + statsY, w, stats), 4);
      const top = statsY + stats + gap;
      const available = h - top;
      if (mobile) grid('day-card:', top, available, 7, 1, 4);
      else {
        const large = (available - gap) * 0.57;
        grid('day-card:', top, large, 3, 3, 4);
        const cw = (w - 3 * gap) / 4;
        for (let j = 0; j < 4; j++)
          panel(
            'day-card:' + (j + 3),
            rect(x + j * (cw + gap), y + top + large + gap, cw, available - large - gap),
            4,
          );
      }
    }
  }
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
    } else expanded(14, 141, 362, 574);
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
    } else expanded(120, 150, 1200, 585);
    panel('controls', rect(120, 750, 1200, 76), 3);
  }
}
