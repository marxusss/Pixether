// Forecast chambers are cavities in the original cell field, not secondary renderers.
import { WIDTH, HEIGHT } from './cells.ts';
import type { Mode } from '../weather/forecast.ts';
export type Diorama = {
  x: number;
  y: number;
  w: number;
  h: number;
  angle: number;
  mode: Mode;
  day: boolean;
  kind: string;
  strength: number;
  direction?: number;
  terrain?: number;
  seed?: number;
  sunX?: number;
  sunY?: number;
  solar?: number;
};
export const Chamber = {
  air: 1,
  rain: 2,
  snow: 3,
  fog: 4,
  cloud: 5,
  drain: 6,
  sun: 7,
  city: 8,
  sign: 9,
  moon: 10,
};
export function carveDioramas(
  mask: Uint32Array,
  world: DOMRect,
  chambers: Diorama[],
  climate: Uint32Array,
) {
  const field = new Uint32Array(WIDTH * HEIGHT),
    ratio = WIDTH / world.width;
  for (const d of chambers) {
    const cx = (d.x - world.left) * ratio,
      cy = (d.y - world.top) * ratio,
      w = d.w * ratio,
      h = d.h * ratio,
      c = Math.cos(d.angle),
      s = Math.sin(d.angle);
    if (w < 5 || h < 5) continue;
    const hx = (Math.abs(c) * w + Math.abs(s) * h) / 2,
      hy = (Math.abs(s) * w + Math.abs(c) * h) / 2;
    const rain = d.mode === 'rainy' || d.mode === 'thunderstorm',
      snow = d.mode === 'snowy',
      fog = d.mode === 'foggy',
      cloud = d.mode === 'cloudy';
    const strength = Math.max(0, Math.min(1, Math.abs(d.strength)));
    const level = Math.min(9, Math.floor(strength * 10));
    const weather =
      d.mode === 'clear'
        ? d.day
          ? 1
          : 2
        : d.mode === 'cloudy'
          ? 3
          : d.mode === 'rainy'
            ? 4
            : d.mode === 'snowy'
              ? 5
              : d.mode === 'foggy'
                ? 6
                : 7;
    const heading = (((d.direction ?? 0) + 180) * Math.PI) / 180;
    const north = Math.cos(heading),
      east = Math.sin(heading);
    const x0 = Math.max(0, Math.floor(cx - hx)),
      x1 = Math.min(WIDTH - 1, Math.ceil(cx + hx)),
      y0 = Math.max(0, Math.floor(cy - hy)),
      y1 = Math.min(HEIGHT - 1, Math.ceil(cy + hy));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx,
          dy = y + 0.5 - cy,
          u = dx * c + dy * s + w / 2,
          v = -dx * s + dy * c + h / 2;
        if (u < 0 || u >= w || v < 0 || v >= h) continue;
        const k = y * WIDTH + x;
        // Carve only inside the original tablet. Two or more cells of frame surround each chamber.
        if (!mask[k]) continue;
        mask[k] = 0;
        let code = 1;
        const q = u / w,
          t = v / h;
        climate[k] =
          (d.kind === 'weather' || d.kind === 'current'
            ? weather
            : d.kind === 'precip'
              ? 9
              : d.kind === 'humidity'
                ? 10
                : 8) |
          (Math.round(t * 255) << 8) |
          (Math.round(q * 255) << 16) |
          ((d.terrain ?? 0) << 24) |
          (!d.day ? 1 << 26 : 0) |
          (d.kind === 'weather' ? 1 << 27 : 0) |
          (Math.round(Math.max(0, Math.min(1, d.solar ?? 0.8)) * 15) << 28);
        // Short inset lamps read as intentional hardware instead of a dotted roof.
        if (
          v < 1.2 &&
          (d.day || (d.kind !== 'weather' && d.kind !== 'current')) &&
          (Math.abs(q - 0.22) < 0.045 || Math.abs(q - 0.78) < 0.045)
        )
          code = 11;
        else if (d.kind === 'wind') {
          code = d.strength < 0 ? 13 : 12;
          // Compass direction is downwind. The separate lane shows the
          // east/west component using physical gas cells.
          const radius = Math.min(w * 0.18, h * 0.25);
          const px = u - w * 0.82,
            py = v - h * 0.46;
          const dist = Math.hypot(px, py),
            along = px * east - py * north,
            across = px * north + py * east;
          if (Math.abs(dist - radius) < 0.8) code = 27;
          if (dist < radius * 0.91) {
            if (Math.abs(across) < 0.7 && along > -radius * 0.62 && along < radius * 0.78)
              code = 27;
            if (
              along > radius * 0.05 &&
              along < radius * 0.82 &&
              Math.abs(across) < (radius * 0.85 - along) * 0.46
            )
              code = 29;
            if (Math.abs(px) < 0.6 && Math.abs(py) < 0.6) code = 29;
          }
          const left = w * (w > h * 2 ? 0.28 : 0.4),
            right = w * 0.65;
          if (u >= left && u <= right && Math.abs(t - 0.66) * h < 0.6) code = 27;
          const src = Math.abs(u - (d.strength < 0 ? right - 1 : left + 1)) < 0.7;
          if (src && t > 0.33 && t < 0.59 && strength > 0.02 && code !== 27 && code !== 29)
            code = (d.strength < 0 ? 70 : 60) + level;
          if (v > h - 1.2) code = 6;
        } else if (d.kind === 'humidity') {
          // Read-only hygrometer: a continuous fill and an explicit pointer.
          // No vapour emitters or artificial humidity physics.
          code = 16;
          const left = 0.49,
            right = 0.94,
            top = 0.35,
            bottom = 0.6;
          const levelX = left + (right - left) * strength;
          if (q >= left && q <= right && t >= top && t <= bottom) {
            const edge =
              Math.min((q - left) * w, (right - q) * w, (t - top) * h, (bottom - t) * h) < 0.65;
            if (edge) code = 27;
            else if (q <= levelX) code = 29;
          }
          if (Math.abs(q - levelX) * w < 1.2 && t >= top - 0.07 && t <= bottom + 0.07) code = 9;
          if (
            q >= left &&
            q <= right &&
            t > bottom + 0.05 &&
            t < bottom + 0.1 &&
            Math.abs(
              ((q - left) / (right - left)) * 4 - Math.round(((q - left) / (right - left)) * 4),
            ) *
              w <
              1
          )
            code = 27;
          if (v > h - 1.2) code = 6;
        } else if (d.kind === 'precip') {
          // Calibrated physical water sample and a bright arrow at the exact level.
          const left = 0.43,
            right = 0.6,
            top = 0.22,
            bottom = 0.76,
            fill = bottom - (bottom - top) * strength;
          const inside = q > left && q < right;
          if (inside && t > top && t < top + 0.05 && strength > 0 && Math.floor(u) % 4 === 0)
            code = 30 + level;
          if (t >= top && t < bottom && Math.min(Math.abs(q - left), Math.abs(q - right)) * w < 0.9)
            code = t >= Math.max(top, fill - 0.04) && t < fill + 0.04 && q < 0.5 ? 6 : 27;
          if (inside && t >= fill && t < bottom && strength > 0) code = 112;
          if (q >= left && q <= right && Math.abs(t - bottom) * h < 0.9) code = 27;
          if (
            q > right &&
            q < right + 0.025 &&
            t >= top &&
            t <= bottom &&
            Math.abs(
              ((t - top) / (bottom - top)) * 5 - Math.round(((t - top) / (bottom - top)) * 5),
            ) *
              h <
              1.2
          )
            code = 27;
          const arrowX = (q - right) * w,
            arrowY = Math.abs(t - fill) * h;
          if (arrowX >= 2 && arrowX < 9 && (arrowY < 0.8 || (arrowX < 5 && arrowY < arrowX - 1)))
            code = 29;
          if (v > h - 1.2) code = 6;
        } else {
          // Fit complete buildings into each chamber. Never clip a building
          // or its windows at the edge of a tablet or lake.
          const current = d.kind === 'current',
            lake = current && q > 0.62 && q < 0.97;
          const terrain = d.terrain ?? 0;
          const cityWidth = w * (current ? 0.55 : 1),
            margin = 2;
          const bw = Math.max(8, Math.min(17, Math.floor(h * 0.24)));
          const count = Math.max(0, Math.floor((cityWidth - 2 * margin) / bw));
          const left = (cityWidth - count * bw) / 2,
            localX = u - left;
          const block = Math.floor(localX / bw),
            bx = Math.floor(localX) - block * bw;
          const slot = block >= 0 && block < count;
          const variation =
            ((Math.max(0, block) * 37 + 13 + terrain * 19 + (d.seed ?? 0) * 17) % 29) / 28;
          const high = h < 70 ? 0.27 : 0.34;
          const bh = Math.max(6, Math.floor(h * (0.075 + high * 0.75 * variation)));
          const inset = block % 4 === 0 ? 2 : 1,
            faceEnd = bw - 3 - (block % 3 === 0 ? 1 : 0);
          const row = Math.floor(h - v);
          const setback = bh >= 10 && block % 3 === 1 && row >= bh - 3 ? 1 : 0;
          const wallLeft = inset + setback,
            wallRight = faceEnd - setback;
          if (v >= h - 1.2) code = lake ? 27 : 6;
          else if (
            lake &&
            t > 0.84 &&
            (Math.abs(q - 0.64) * w < 1.1 || Math.abs(q - 0.95) * w < 1.1)
          )
            code = 27;
          else if (lake && q > 0.65 && q < 0.94 && t > 0.91 && t < 0.96) code = 111;
          else if (
            lake &&
            q > 0.65 &&
            q < 0.94 &&
            Math.abs(t - 0.85) * h < 0.8 &&
            Math.floor(u) % 4 === 0
          )
            code = 17;
          else if (
            slot &&
            (terrain === 0 || current || (terrain === 2 && block % 4 === 2)) &&
            h >= 15 &&
            row < bh &&
            bx >= wallLeft &&
            bx <= wallRight
          ) {
            const roof = row === bh - 1;
            const lit = (block * 11 + row * 7 + bx * 13 + (d.seed ?? 0)) % 9 > 1;
            const window =
              !roof &&
              row >= 2 &&
              row % 3 === 2 &&
              bx > wallLeft &&
              bx < wallRight &&
              (bx - wallLeft) % 3 === 1;
            code =
              window && lit
                ? d.day
                  ? 28
                  : 20
                : roof || bx === wallLeft
                  ? 114
                  : bx === wallRight
                    ? 115
                    : 8;
          } else if (
            terrain !== 0 &&
            !current &&
            slot &&
            (terrain === 1 || block % 4 !== 2 || h < 15)
          ) {
            const treeH = Math.max(3, Math.min(h * 0.24, bw * (0.75 + variation * 0.85)));
            const tx = Math.abs(bx - bw * 0.48),
              branch = (treeH - row) * (0.22 + 0.15 * (row % 3));
            if (row < treeH && (tx < 0.8 || (row > 1 && tx < branch))) code = 113;
          }
          // Clouds use approximately isotropic lobes even in wide weekly strips.
          // Rain is born at their undersides, never at unrelated roof cells.
          const center = current
            ? w < h * 2
              ? 0.84
              : 0.79
            : w > h * 5
              ? 0.68
              : w > h * 3
                ? 0.36
                : 0.76;
          const radius = Math.max(
            3,
            Math.min(
              w * (current ? (w < h * 2 ? 0.095 : 0.135) : 0.29),
              h * (current ? 0.3 : 0.38),
            ),
          );
          const x = (u - w * center) / radius,
            y = (v - h * 0.27) / Math.max(2, h * 0.145);
          const inside =
            x * x + y * y < 1 ||
            (x + 0.72) * (x + 0.72) + (y - 0.1) * (y - 0.1) < 0.48 ||
            (x - 0.28) * (x - 0.28) + (y + 0.46) * (y + 0.46) < 0.7 ||
            (x - 0.8) * (x - 0.8) + (y - 0.14) * (y - 0.14) < 0.42;
          const x2 = (u - w * (w < h * 2 ? 0.55 : 0.51)) / (radius * 0.9),
            y2 = (v - h * 0.21) / Math.max(2, h * 0.13);
          const second =
            current &&
            (x2 * x2 + y2 * y2 < 1 ||
              (x2 + 0.65) * (x2 + 0.65) + y2 * y2 < 0.45 ||
              (x2 - 0.6) * (x2 - 0.6) + (y2 + 0.2) * (y2 + 0.2) < 0.55);
          if ((cloud || rain || snow) && code === 1) {
            if (inside || second) code = 18;
            if (((inside && y > 0.15) || (second && y2 > 0.15)) && rain) code = 80 + level;
            if (((inside && y > 0.15) || (second && y2 > 0.15)) && snow) code = 90 + level;
          }
          // Ground-hugging fog bank: fewer emitters in the sky, heavier near ground.
          if (fog && t > 0.81 + 0.045 * Math.sin(q * 10) && code === 1 && Math.floor(u) % 4 === 0)
            code = 19;
          if (
            d.mode === 'thunderstorm' &&
            t > 0.3 &&
            t < 0.81 &&
            code === 1 &&
            Math.abs(u - (w * center + Math.sin(v * 0.6) * 2 + (t - 0.3) * w * 0.07)) < 0.75
          )
            code = 110;
          const solarX = d.sunX ?? center,
            solarY = d.sunY ?? 0.32;
          // The miniature uses the same daylight arc in its available sky area;
          // keep the disk away from the header text and temperature.
          const sx = current ? 0.46 + 0.48 * solarX : 0.08 + 0.84 * solarX;
          const sy = current ? Math.max(0.18, solarY) : Math.max(0.29, solarY);
          const sunRadius = Math.max(1.5, Math.min(8, h * (current ? 0.13 : 0.095), w * 0.105));
          if (
            d.mode === 'clear' &&
            code === 1 &&
            h >= 9 &&
            Math.hypot(u - w * (d.day ? sx : center), v - h * (d.day ? sy : 0.32)) < sunRadius
          )
            code = d.day ? 7 : 10;
        }
        field[k] = code;
      }
  }
  return field;
}
