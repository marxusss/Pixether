// Scene-native, integer-sized bitmap glyphs. No Canvas text, antialiasing, or DOM rasterization.
import { d, type TgpuRoot } from 'typegpu';
import { WIDTH, HEIGHT } from './cells.ts';
import type { Glyph } from '../instrument/types.ts';
import { glyph } from './bitmap-font.ts';
export const INK_SCALE = 2;
const W = WIDTH * INK_SCALE,
  H = HEIGHT * INK_SCALE;
export function createInk(root: TgpuRoot) {
  const texture = root.createTexture({ size: [W, H], format: 'rg8unorm' }).$usage('sampled');
  const view = texture.createView(d.texture2d(d.f32));
  const alpha = new Uint8Array(W * H * 2),
    cells = new Uint32Array(WIDTH * HEIGHT);
  let last = -1,
    glyphs = 0,
    litPixels = 0;
  function render(
    world: DOMRect,
    mask: Uint32Array,
    owners: Uint32Array,
    commands: Glyph[],
    revision: number,
    geometryChanged: boolean,
  ) {
    if (last === revision && !geometryChanged) return false;
    last = revision;
    glyphs = commands.length;
    alpha.fill(0);
    cells.fill(0);
    litPixels = 0;
    for (const g of commands) {
      const native = !!g.native && world.width / WIDTH <= 2.65;
      const w = native ? WIDTH : W,
        h = native ? HEIGHT : H;
      const ratio = w / world.width;
      const cx = Math.round((g.x - world.left) * ratio),
        cy = Math.round((g.y - world.top) * ratio);
      const c = Math.cos(g.angle),
        s = Math.sin(g.angle);
      if (g.text === '') continue;
      const characters =
        g.text === undefined
          ? []
          : Array.from(g.text.normalize('NFD').replace(/[\u0300-\u036f]/g, '')).map(glyph);
      // Small text uses 1 physical texel per bitmap dot; larger text uses integral magnification.
      const step = Math.max(1, Math.round((g.size * ratio) / 8));
      const bw =
        g.text === undefined
          ? Math.max(1, Math.round((g.width ?? 0) * ratio))
          : characters.reduce((n, b) => n + b.w + 1, 0) * step - step;
      const bh = g.text === undefined ? Math.max(1, Math.round((g.height ?? 0) * ratio)) : 8 * step;
      const left = g.align === 'left' ? 0 : g.align === 'right' ? -bw : -Math.floor(bw / 2),
        top = -Math.floor(bh / 2);
      const bits = g.text === undefined ? null : new Uint8Array(Math.max(1, bw * bh));
      if (bits) {
        let ox = 0;
        for (const b of characters) {
          for (let y = 0; y < 8; y++)
            for (let x = 0; x < b.w; x++)
              if (b.rows[y] & (1 << (x + b.lo))) {
                for (let yy = 0; yy < step; yy++)
                  bits.fill(
                    1,
                    (y * step + yy) * bw + ox + x * step,
                    (y * step + yy) * bw + ox + (x + 1) * step,
                  );
              }
          ox += (b.w + 1) * step;
        }
      }
      const corners = [
        [left, top],
        [left + bw, top],
        [left, top + bh],
        [left + bw, top + bh],
      ].map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
      const x0 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p[0])))),
        x1 = Math.min(w - 1, Math.ceil(Math.max(...corners.map((p) => p[0]))));
      const y0 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p[1])))),
        y1 = Math.min(h - 1, Math.ceil(Math.max(...corners.map((p) => p[1]))));
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const dx = x + 0.5 - cx,
            dy = y + 0.5 - cy,
            u = Math.floor(dx * c + dy * s - left),
            v = Math.floor(-dx * s + dy * c - top);
          if (u < 0 || v < 0 || u >= bw || v >= bh || (bits && !bits[v * bw + u])) continue;
          const cell = native
            ? y * WIDTH + x
            : Math.floor(y / INK_SCALE) * WIDTH + Math.floor(x / INK_SCALE);
          if (!mask[cell] || owners[cell] !== g.owner) continue;
          if (native) {
            cells[cell] = g.accent ? 3 : 2;
            continue;
          }
          if (cells[cell] >= 2) continue;
          const i = (y * W + x) * 2;
          if (!alpha[i]) litPixels++;
          alpha[i] = 255;
          alpha[i + 1] = g.accent ? 255 : 0;
          cells[cell] = 1;
        }
    }
    texture.write(alpha);
    return true;
  }
  return {
    view,
    cells,
    render,
    get glyphs() {
      return glyphs;
    },
    get litPixels() {
      return litPixels;
    },
    destroy() {
      texture.destroy();
    },
  };
}
export type Ink = ReturnType<typeof createInk>;
