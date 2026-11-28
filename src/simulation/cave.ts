// SPDX-License-Identifier: MPL-2.0
// Contains or derives from TypeGPU Kit Falling Sand (MIT), Copyright (c) 2026 Software Mansion.
// Upstream license: public/THIRD_PARTY_LICENSES/TypeGPU-Kit-MIT.txt.
// Adapted cave inputs only. The upstream material movement, density and HRC remain the solver.
import { pipelines } from '@typegpu/kit';
import { randf } from '@typegpu/noise';
import { d, std, tgpu, type TgpuCommandEncoder, type TgpuRoot } from 'typegpu';
import {
  cellOf,
  FLOW_BIT,
  drainOf,
  gridKernel,
  GROUPS,
  HEIGHT,
  Kind,
  Matter,
  matterOf,
  panelOf,
  inlayOf,
  letteringOf,
  rockOf,
  WIDTH,
  type Cells,
} from './cells.ts';
import { carveDioramas, type Diorama } from './dioramas.ts';
import { createInk } from './ink.ts';
import { createBrush, type BrushStroke } from './brush.ts';
import type { Glyph } from '../instrument/types.ts';
import type { Conditions } from '../weather/forecast.ts';

export type Polygon = readonly { x: number; y: number }[] & {
  tone?: number;
  owner: number;
  center?: { x: number; y: number };
  angle?: number;
};
export type WeatherInputs = {
  advance(dt: number): void;
  polygons(): Polygon[];
  conditions(): Conditions;
  epoch(): number;
  hold(): boolean;
  strokes(): BrushStroke[];
  glyphs(): Glyph[];
  revision(): number;
  dioramas(): Diorama[];
  takeBroken(): Polygon[];
  damage(): Polygon[];
};
const N = WIDTH * HEIGHT;
const CAPACITY = N * 4;
const Controls = d.struct({
  rain: d.f32,
  snow: d.f32,
  fog: d.f32,
  cloud: d.f32,
  day: d.f32,
  sunX: d.f32,
  sunY: d.f32,
  clear: d.u32,
  seed: d.u32,
  reset: d.u32,
  dt: d.f32,
  left: d.u32,
  right: d.u32,
  top: d.u32,
  bottom: d.u32,
  hold: d.u32,
  layoutChanged: d.u32,
});
const worldRect = () =>
  document.querySelector<HTMLCanvasElement>('#world')!.getBoundingClientRect();
const visibleBounds = (rect: DOMRect) => ({
  left: Math.max(3, Math.floor((-rect.left / rect.width) * WIDTH)),
  right: Math.min(WIDTH - 4, Math.ceil(((innerWidth - rect.left) / rect.width) * WIDTH) - 1),
  top: Math.max(4, Math.floor((-rect.top / rect.height) * HEIGHT)),
  bottom: Math.min(HEIGHT - 5, Math.ceil(((innerHeight - rect.top) / rect.height) * HEIGHT) - 1),
});
export function rasterize(
  polygons: Polygon[],
  rect: DOMRect,
  options: {
    owners?: Uint32Array;
    clipTo?: Uint32Array;
    bounds?: ReturnType<typeof visibleBounds>;
  } = {},
) {
  const result = new Uint32Array(N);
  const bounds = options.bounds ?? visibleBounds(rect);
  for (const poly of polygons) {
    const vs = poly.map((p) => ({
      x: ((p.x - rect.left) / rect.width) * WIDTH,
      y: ((p.y - rect.top) / rect.height) * HEIGHT,
    }));
    const angle = poly.angle ?? 0,
      c = Math.cos(angle),
      s = Math.sin(angle);
    const center = poly.center ?? { x: 0, y: 0 },
      cx = ((center.x - rect.left) / rect.width) * WIDTH,
      cy = ((center.y - rect.top) / rect.height) * HEIGHT;
    const low = Math.max(bounds.top, Math.floor(Math.min(...vs.map((p) => p.y))));
    const high = Math.min(bounds.bottom, Math.ceil(Math.max(...vs.map((p) => p.y))));
    for (let y = low; y <= high; y++) {
      const cross: number[] = [];
      for (let i = 0; i < vs.length; i++) {
        const a = vs[i],
          b = vs[(i + 1) % vs.length],
          line = y + 0.5;
        if ((a.y <= line && b.y > line) || (b.y <= line && a.y > line))
          cross.push(a.x + ((line - a.y) * (b.x - a.x)) / (b.y - a.y));
      }
      cross.sort((a, b) => a - b);
      for (let k = 0; k + 1 < cross.length; k += 2) {
        const x0 = Math.max(bounds.left, Math.ceil(cross[k] - 0.5)),
          x1 = Math.min(bounds.right, Math.floor(cross[k + 1] - 0.5));
        for (let x = x0; x <= x1; x++) {
          const index = y * WIDTH + x;
          if (options.clipTo && options.clipTo[index] !== poly.owner) continue;
          if (options.owners) options.owners[index] = poly.owner;
          const dx = x + 0.5 - cx,
            dy = y + 0.5 - cy;
          const u = Math.round(dx * c + dy * s + 128) & 255,
            v = Math.round(-dx * s + dy * c + 128) & 255;
          result[index] = (poly.tone ?? 1) | (u << 8) | (v << 16);
        }
      }
    }
  }
  return result;
}

export function createWeatherCave(root: TgpuRoot, cells: Cells, weather: WeatherInputs) {
  const mask = root.createReadonly(d.arrayOf(d.u32, N));
  const ink = createInk(root);
  const chamber = root.createReadonly(d.arrayOf(d.u32, N));
  const climate = root.createReadonly(d.arrayOf(d.u32, N));
  const glyphMask = root.createReadonly(d.arrayOf(d.u32, N));
  const brush = createBrush(root, cells, mask, chamber);
  const previous = root.createReadonly(d.arrayOf(d.u32, N));
  const controls = root.createUniform(Controls);
  // FIFO of intact packed cells. Counters: head, tail, release rank, total pushed,
  // total released, overflow. The four-grid capacity is a bounded backpressure reserve.
  const fifo = root.createMutable(d.arrayOf(d.u32, CAPACITY));
  const state = root.createMutable(d.arrayOf(d.atomic(d.u32), 8));
  const stats = root.createMutable(d.arrayOf(d.u32, 6));
  const resetQueue = root.createComputePipeline({
    compute: tgpu.computeFn({ workgroupSize: [1] })(() => {
      'use gpu';
      if (controls.$.reset !== 0) {
        for (let i = 0; i < 8; i++) std.atomicStore(state.$[i], 0);
      }
      std.atomicStore(state.$[2], 0);
      std.atomicStore(state.$[7], std.atomicLoad(state.$[6]));
      std.atomicStore(state.$[6], 0);
    }),
  });
  const push = (cell: number) => {
    'use gpu';
    const pos = std.atomicAdd(state.$[1], 1);
    if (pos - std.atomicLoad(state.$[0]) >= CAPACITY) {
      std.atomicAdd(state.$[5], 1);
      return;
    }
    fifo.$[pos % CAPACITY] = cell;
    std.atomicAdd(state.$[3], 1);
  };
  const sync = gridKernel(function sync({ gid }) {
    'use gpu';
    if (gid.x >= WIDTH || gid.y >= HEIGHT) return;
    const i = gid.y * WIDTH + gid.x;
    const at = d.vec2i(gid.xy);
    let cell = cells.cellAt(at);
    if (controls.$.reset !== 0) cell = d.u32(Matter.empty);
    const packed = chamber.$[i];
    const mini = packed & 255;
    const was = (packed >>> 8) & 255;
    const edit = controls.$.layoutChanged !== 0;
    if (edit && (packed & 65536) !== 0) {
      randf.seed3(d.vec3f(d.vec2f(gid.xy), d.f32(controls.$.seed)));
      cells.put(at, cellOf(Matter.shard, 0));
      return;
    }
    if (edit && was !== mini) {
      // New cavities displace external precipitation without transporting old chamber contents.
      if (
        was === 0 &&
        mini !== 0 &&
        matterOf(cell) !== Matter.empty &&
        cells.traitsOf(cell).kind !== Kind.fixed &&
        matterOf(cell) !== Matter.obsidian
      )
        push(cell);
      cell = d.u32(Matter.empty);
    }
    const m = matterOf(cell);
    if (m === Matter.water && mini === 0) std.atomicAdd(state.$[6], 1);
    const ui =
      m === Matter.panel || m === Matter.inlay || m === Matter.lettering || m === Matter.accent;
    if (mask.$[i] !== 0) {
      // Fixed painted matter is crushed in place, not scattered through the FIFO.
      if (
        m !== Matter.empty &&
        !ui &&
        mini === 0 &&
        cells.traitsOf(cell).kind !== Kind.fixed &&
        m !== Matter.obsidian &&
        m !== Matter.shard
      )
        push(cell);
      if (glyphMask.$[i] >= 2) cells.put(at, letteringOf(mask.$[i], glyphMask.$[i] === 3));
      else if (glyphMask.$[i] === 1) cells.put(at, inlayOf(mask.$[i]));
      else cells.put(at, panelOf(mask.$[i]));
      return;
    }
    if (ui) cell = d.u32(Matter.empty);
    if (mini !== 0) {
      randf.seed3(d.vec3f(d.vec2f(gid.xy), d.f32(controls.$.seed)));
      if (mini === 116 || mini === 117) {
        // Remap the same measured fraction to the lowest cells when the card moves.
        // Between edits the normal liquid rules govern motion inside the sealed gauge.
        if (edit || controls.$.reset !== 0) {
          if (mini === 116) cell = cellOf(Matter.water, 0);
          else cell = d.u32(Matter.empty);
        }
        cells.put(at, cell);
        return;
      }
      if (mini === 6) {
        cells.put(
          at,
          drainOf(std.select(d.u32(230), d.u32(0), controls.$.hold !== 0), true, rockOf(100)),
        );
        return;
      }
      if (mini === 17) {
        cells.put(
          at,
          drainOf(std.select(d.u32(35), d.u32(0), controls.$.hold !== 0), true, rockOf(100)),
        );
        return;
      }
      if (mini === 7) {
        cells.put(at, cellOf(Matter.sun, 0));
        return;
      }
      if (mini === 11) {
        cells.put(at, cellOf(Matter.lamp, 0));
        return;
      }
      if (mini === 8) {
        cells.put(at, rockOf(190));
        return;
      }
      if (mini === 113) {
        cells.put(at, rockOf(90));
        return;
      }
      if (mini === 114) {
        cells.put(at, rockOf(220));
        return;
      }
      if (mini === 115) {
        cells.put(at, rockOf(155));
        return;
      }
      if (mini === 20) {
        cells.put(at, cellOf(Matter.window, 0));
        return;
      }
      if (mini === 28) {
        cells.put(at, cellOf(Matter.daylightWindow, 0));
        return;
      }
      if (mini === 27) {
        cells.put(at, cellOf(Matter.gauge, 0));
        return;
      }
      if (mini === 29) {
        cells.put(at, cellOf(Matter.dew, 0));
        return;
      }
      if (mini === 9 || mini === 10) {
        cells.put(at, letteringOf(d.u32(2), true));
        return;
      }
      // Drain pooled forecast water, not isolated falling drops. The small
      // chambers have no catchment volume; keep their scenery visible.
      const zone = climate.$[i];
      if (
        controls.$.hold === 0 &&
        (zone & (1 << 27)) !== 0 &&
        matterOf(cell) === Matter.water &&
        ((zone >>> 8) & 255) > 135
      ) {
        const below = matterOf(cells.cellAt(at + d.vec2i(0, 1)));
        const side = matterOf(cells.cellAt(at + d.vec2i(1, 0)));
        const other = matterOf(cells.cellAt(at + d.vec2i(-1, 0)));
        if (
          (below === Matter.water || below === Matter.rock || below === Matter.drain) &&
          (side === Matter.water || other === Matter.water) &&
          randf.sample() < controls.$.dt * 7.0
        )
          cell = d.u32(Matter.empty);
      }
      // The cloud's underside converts some vapour directly to precipitation.
      if (controls.$.hold === 0 && matterOf(cell) === Matter.cloudVapour) {
        if (
          mini >= 80 &&
          mini <= 89 &&
          randf.sample() < controls.$.dt * (0.45 + d.f32(mini - 80) * 0.19)
        )
          cell = cellOf(Matter.water, 0);
        else if (
          mini >= 90 &&
          mini <= 99 &&
          randf.sample() < controls.$.dt * (0.35 + d.f32(mini - 90) * 0.15)
        )
          cell = cellOf(Matter.weatherSnow, 100);
      }
      if (
        controls.$.hold === 0 &&
        mini === 110 &&
        controls.$.seed % 360 < 8 &&
        matterOf(cell) === Matter.empty
      )
        cell = cellOf(Matter.lightning, 10);
      if (matterOf(cell) === Matter.empty && controls.$.hold === 0) {
        if (
          mini >= 30 &&
          mini <= 39 &&
          randf.sample() < controls.$.dt * (0.7 + d.f32(mini - 30) * 0.35)
        )
          cell = cellOf(Matter.water, 0);
        else if (
          mini >= 40 &&
          mini <= 49 &&
          randf.sample() < controls.$.dt * (0.55 + d.f32(mini - 40) * 0.25)
        )
          cell = cellOf(Matter.sand, 0);
        else if (
          (mini === 18 || (mini >= 80 && mini <= 99)) &&
          randf.sample() < controls.$.dt * 5.5
        )
          cell = cellOf(Matter.cloudVapour, 18);
        else if (mini === 19 && randf.sample() < controls.$.dt * 1.4)
          cell = cellOf(Matter.mist, 24);
        else if (
          mini >= 50 &&
          mini <= 59 &&
          randf.sample() < controls.$.dt * d.f32(mini - 50) * 0.34
        )
          cell = cellOf(Matter.mist, 22);
        else if (
          mini >= 60 &&
          mini <= 79 &&
          randf.sample() < controls.$.dt * (2.5 + d.f32(mini % 10) * 0.65)
        ) {
          cell = cellOf(Matter.windTrace, 65 + d.u32(mini % 10) * 14);
          if (mini < 70) cell = cell | d.u32(FLOW_BIT);
          else cell = cell & ~d.u32(FLOW_BIT);
        }
      }
      cells.put(at, cell);
      return;
    }
    // Visible exterior sun in the shared material field, behind the free space between panels.
    const sx = d.f32(controls.$.left) + d.f32(controls.$.right - controls.$.left) * controls.$.sunX;
    const sy = d.f32(controls.$.top) + d.f32(controls.$.bottom - controls.$.top) * controls.$.sunY;
    const sunny =
      controls.$.clear !== 0 &&
      controls.$.day > 0.5 &&
      std.distance(d.vec2f(gid.xy), d.vec2f(sx, sy)) < 8;
    if (sunny) {
      randf.seed3(d.vec3f(d.vec2f(gid.xy), 0));
      cells.put(at, cellOf(Matter.sun, 0));
      return;
    }
    if (matterOf(cell) === Matter.sun) cell = d.u32(Matter.empty);
    // The original crystal emitters sit behind the clipped scene edge rather than on-screen.
    if (gid.y + 3 === controls.$.top && gid.x % 4 < 3) {
      cells.put(at, cellOf(Matter.sky, 0));
      return;
    }
    if (gid.y === controls.$.bottom + 3 && gid.x % 12 < 4) {
      cells.put(at, cellOf(Matter.sky, 0));
      return;
    }
    if (gid.y === controls.$.bottom + 1) {
      if (controls.$.hold === 0 && gid.x % 8 !== 0) {
        cells.put(at, drainOf(235, true, rockOf(150)));
        return;
      }
      cells.put(at, cellOf(Matter.boundary, 0));
      return;
    }
    if (
      (gid.x + 1 === controls.$.left || gid.x === controls.$.right + 1) &&
      gid.y >= controls.$.top &&
      gid.y <= controls.$.bottom
    ) {
      cells.put(at, cellOf(Matter.boundary, 0));
      return;
    }
    if (controls.$.hold === 0) {
      randf.seed3(d.vec3f(d.vec2f(gid.xy), d.f32(controls.$.seed)));
      if (
        matterOf(cell) === Matter.empty &&
        gid.x >= controls.$.left &&
        gid.x <= controls.$.right
      ) {
        if (
          gid.y >= controls.$.top &&
          gid.y < controls.$.top + 3 &&
          randf.sample() <
            controls.$.rain *
              controls.$.dt *
              2.1 *
              std.saturate(1 - (d.f32(std.atomicLoad(state.$[7])) - 16000) / 16000)
        ) {
          cell = cellOf(Matter.water, 0);
        } else if (
          gid.y >= controls.$.top &&
          gid.y < controls.$.top + 4 &&
          randf.sample() < controls.$.snow * controls.$.dt * 3.8
        ) {
          cell = cellOf(Matter.sand, 0);
        } else if (
          gid.y > controls.$.bottom - 10 &&
          gid.y <= controls.$.bottom &&
          randf.sample() < controls.$.fog * controls.$.dt * 8
        ) {
          cell = cellOf(Matter.mist, 24);
        } else if (
          gid.y >= controls.$.top + 4 &&
          gid.y < controls.$.top + 32 &&
          randf.sample() < controls.$.cloud * controls.$.dt * 0.08
        ) {
          cell = cellOf(Matter.cloudVapour, 18);
        }
      }
    }
    cells.put(at, cell);
  });
  const release = (vacatedOnly: boolean) =>
    gridKernel(function release({ gid }) {
      'use gpu';
      if (gid.x >= WIDTH || gid.y >= HEIGHT) return;
      if (
        gid.x < controls.$.left ||
        gid.x > controls.$.right ||
        gid.y < controls.$.top ||
        gid.y > controls.$.bottom
      )
        return;
      const i = gid.y * WIDTH + gid.x;
      if (mask.$[i] !== 0 || (chamber.$[i] & 255) !== 0) return;
      if (vacatedOnly && previous.$[i] === 0) return;
      const at = d.vec2i(gid.xy);
      if (cells.matterAt(at) !== Matter.empty) return;
      const head = std.atomicLoad(state.$[0]);
      const available = std.min(std.atomicLoad(state.$[1]) - head, d.u32(CAPACITY));
      if (available === 0) return;
      const rank = std.atomicAdd(state.$[2], 1);
      if (rank >= available) return;
      cells.put(at, fifo.$[(head + rank) % CAPACITY]);
    });
  const advance = root.createComputePipeline({
    compute: tgpu.computeFn({ workgroupSize: [1] })(() => {
      'use gpu';
      const head = std.atomicLoad(state.$[0]);
      const tail = std.atomicLoad(state.$[1]);
      const available = std.min(tail - head, d.u32(CAPACITY));
      const n = std.min(std.atomicLoad(state.$[2]), available);
      // Rejected reservations did not write cells. Do not leave their slots in the queue.
      if (tail - head > CAPACITY) std.atomicStore(state.$[1], head + available);
      std.atomicStore(state.$[0], head + n);
      std.atomicAdd(state.$[4], n);
      std.atomicStore(state.$[2], 0);
      for (let i = 0; i < 6; i++) stats.$[i] = std.atomicLoad(state.$[i]);
    }),
  });
  const pipeline = root.createComputePipeline({ compute: sync });
  const vacant = root.createComputePipeline({ compute: release(true) });
  const free = root.createComputePipeline({ compute: release(false) });
  const all = [resetQueue, pipeline, vacant, advance, free];
  let last = new Uint32Array(N),
    lastOwners = new Uint32Array(N),
    lastChamber = new Uint32Array(N),
    lastRevision = -1,
    lastTime = performance.now(),
    epoch = -1,
    seed = 0,
    changed = 0,
    rect = worldRect();
  return {
    ink,
    climate,
    initAsync: () => pipelines.compile([...all, brush]),
    record(encoder: TgpuCommandEncoder) {
      const now = performance.now(),
        dt = Math.min(0.04, Math.max(0.004, (now - lastTime) / 1000));
      lastTime = now;
      rect = worldRect();
      const rev = weather.revision(),
        edited = rev !== lastRevision;
      let next = last;
      changed = 0;
      if (edited) {
        const owners = new Uint32Array(N);
        next = rasterize(weather.polygons(), rect, { owners });
        const surfaceMask = next.slice();
        const skyMap = new Uint32Array(N);
        const mini = carveDioramas(next, rect, weather.dioramas(), skyMap);
        // Damage follows its owning card, not the neighboring card's pixels.
        const damage = rasterize(weather.damage(), rect, { clipTo: owners }),
          fractures = rasterize(weather.takeBroken(), rect, { clipTo: lastOwners });
        for (let k = 0; k < N; k++)
          if (damage[k]) {
            next[k] = 0;
            mini[k] = 0;
            surfaceMask[k] = 0;
            skyMap[k] = 0;
          }
        if (ink.render(rect, surfaceMask, weather.glyphs(), rev, true))
          glyphMask.buffer.write(ink.cells.buffer);
        const data = new Uint32Array(N);
        for (let k = 0; k < N; k++) {
          if (ink.cells[k] && surfaceMask[k]) next[k] = surfaceMask[k];
          if (next[k] !== last[k]) changed++;
          data[k] =
            mini[k] |
            (lastChamber[k] << 8) |
            (fractures[k] && !next[k] && last[k] && (!owners[k] || owners[k] === lastOwners[k])
              ? 65536
              : 0);
        }
        chamber.buffer.write(data.buffer);
        climate.buffer.write(skyMap);
        lastChamber = mini;
        previous.buffer.write(last.buffer);
        mask.buffer.write(next.buffer);
        last = next;
        lastOwners = owners;
        lastRevision = rev;
      }
      const w = weather.conditions(),
        reset = epoch !== weather.epoch();
      epoch = weather.epoch();
      controls.write({
        rain: w.rain,
        snow: w.snow,
        fog: w.fog,
        cloud: w.cloud,
        day: w.day,
        sunX: w.sunX ?? 0.65,
        sunY: w.sunY ?? 0.15,
        clear: w.mode === 'clear' ? 1 : 0,
        seed: seed++ % 65536,
        reset: reset ? 1 : 0,
        dt,
        ...visibleBounds(rect),
        hold: weather.hold() ? 1 : 0,
        layoutChanged: edited ? 1 : 0,
      });
      const pass = encoder.beginComputePass();
      pass.setPipeline(resetQueue);
      pass.dispatchWorkgroups(1);
      pass.setPipeline(pipeline);
      pass.dispatchWorkgroups(GROUPS.x, GROUPS.y);
      // On unchanged geometry the vacant-only pass has no eligible cells.
      if (edited) {
        pass.setPipeline(vacant);
        pass.dispatchWorkgroups(GROUPS.x, GROUPS.y);
        pass.setPipeline(advance);
        pass.dispatchWorkgroups(1);
      }
      pass.setPipeline(free);
      pass.dispatchWorkgroups(GROUPS.x, GROUPS.y);
      pass.setPipeline(advance);
      pass.dispatchWorkgroups(1);
      pass.end();
      const painted = brush.record(encoder, weather.strokes(), rect, visibleBounds(rect));
      return reset || changed > 0 || painted;
    },
    async inspect() {
      const snapshot = Array.from(last, (v) => v & 255),
        polygons = weather.polygons(),
        view = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
      const [raw, counts] = await Promise.all([cells.read(), stats.buffer.read()]);
      const c = Array.from(counts).map(Number);
      return {
        width: WIDTH,
        height: HEIGHT,
        mask: snapshot,
        chambers: Array.from(lastChamber),
        cells: Array.from(raw).map((n) => Number(n) & 255),
        polygons,
        view,
        changed,
        glyphs: ink.glyphs,
        bitmapPixels: ink.litPixels,
        displacement: { queued: c[1] - c[0], pushed: c[3], released: c[4], overflow: c[5] },
      };
    },
    destroy() {
      ink.destroy();
      brush.destroy();
      for (const b of [mask, previous, controls, fifo, state, stats, glyphMask, chamber, climate])
        b.buffer.destroy();
    },
  };
}
