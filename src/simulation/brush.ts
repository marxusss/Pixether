// SPDX-License-Identifier: MPL-2.0
// Contains or derives from TypeGPU Kit Falling Sand (MIT), Copyright (c) 2026 Software Mansion.
// Upstream license: public/THIRD_PARTY_LICENSES/TypeGPU-Kit-MIT.txt.
// Adapted from upstream falling-sand/cave.ts: paintedOver and stroke distance rules.
// Protected weather material is excluded before the upstream brush rules run.
import { pipelines } from '@typegpu/kit';
import { randf, perlin2d } from '@typegpu/noise';
import { sdLine } from '@typegpu/sdf';
import { d, std, type TgpuRoot, type TgpuCommandEncoder } from 'typegpu';
import {
  BURN_LIFE,
  FIRE_LIFE,
  cellOf,
  crystalOf,
  rockOf,
  gridKernel,
  GROUPS,
  WIDTH,
  HEIGHT,
  Kind,
  Matter,
  matterOf,
  type Cells,
} from './cells.ts';
import { Brush } from './materials.ts';
export type BrushStroke = {
  from: [number, number];
  to: [number, number];
  matter: number;
  radius: number;
};
const STROKES = 64,
  POURED = 0.45,
  PAINTED_CRYSTAL = 0.6;
const Stroke = d.struct({ start: d.vec2f, finish: d.vec2f, radius: d.f32, matter: d.u32 });
const Batch = d.struct({
  count: d.u32,
  seed: d.u32,
  left: d.u32,
  right: d.u32,
  top: d.u32,
  bottom: d.u32,
});
const facetOf = (across: number) => {
  'use gpu';
  if (across < -0.34) return d.f32(0.5);
  if (across > 0.34) return d.f32(0.75);
  return d.f32(1);
};

const strataAt = (p: d.v2f) => {
  'use gpu';
  const beds = perlin2d.sample(p * d.vec2f(0.025, 0.11)) * 0.5 + 0.5;
  const grain = perlin2d.sample(p * 0.4) * 0.5 + 0.5;
  return std.saturate(beds * 0.7 + grain * 0.3);
};

const rockAt = (p: d.v2f) => {
  'use gpu';
  return rockOf((strataAt(p) * 0.65 + randf.sample() * 0.35) * 255);
};
export function createBrush(
  root: TgpuRoot,
  cells: Cells,
  mask: { readonly $: number[] },
  chamber: { readonly $: number[] },
) {
  const strokes = root.createReadonly(d.arrayOf(Stroke, STROKES));
  const batch = root.createUniform(Batch);
  const paintedOver = (cell: number, matter: number, p: d.v2f) => {
    'use gpu';
    const now = cells.traitsOf(cell).kind;
    if (matter === Brush.boltLeader) return cellOf(Matter.lightning, 32);
    if (matter === Brush.boltFork) return cellOf(Matter.lightning, 18);
    if (matter === Brush.boltMolten) {
      if (now === Kind.gas || matterOf(cell) === Matter.shard) return cellOf(Matter.lava, 0);
      return d.u32(cell);
    }
    if (matter === Brush.bolt) {
      if (now === Kind.fixed && matterOf(cell) !== Matter.boundary && matterOf(cell) !== Matter.sky)
        return cellOf(Matter.shard, 0);
      if (randf.sample() < 0.08) return cellOf(Matter.lightning, 12);
      return d.u32(Matter.empty);
    }
    // Smash is a tool, not a material ID: existing solid cells become falling rubble.
    if (matter === Brush.pickaxe) {
      if (
        matterOf(cell) === Matter.rock ||
        matterOf(cell) === Matter.crystal ||
        matterOf(cell) === Matter.wood
      )
        return cellOf(Matter.obsidian, 0);
      return d.u32(cell);
    }
    if (matter === Matter.empty) return d.u32(Matter.empty);
    if (matter === Matter.rock) return rockAt(p);
    if (matter === Matter.crystal) {
      return crystalOf(facetOf(randf.sample() * 2 - 1), PAINTED_CRYSTAL);
    }
    if (cells.traitsOf(matter).kind === Kind.fixed) return cellOf(matter, 0);
    if (matter === Matter.fire && now === Kind.fixed) {
      if (matterOf(cell) === Matter.wood) return cellOf(Matter.burning, BURN_LIFE);
      return d.u32(cell);
    }
    if (now === Kind.gas && randf.sample() < POURED) return cellOf(matter, FIRE_LIFE);
    return d.u32(cell);
  };

  const paint = gridKernel(function paint({ gid }) {
    'use gpu';
    if (gid.x >= WIDTH || gid.y >= HEIGHT) return;
    if (
      gid.x < batch.$.left ||
      gid.x > batch.$.right ||
      gid.y < batch.$.top ||
      gid.y > batch.$.bottom
    )
      return;
    if (mask.$[gid.y * WIDTH + gid.x] !== 0) return;
    randf.seed3(d.vec3f(d.vec2f(gid.xy), d.f32(batch.$.seed)));
    const at = d.vec2i(gid.xy);
    const p = d.vec2f(gid.xy) + 0.5;
    let cell = cells.cellAt(at);
    for (let i = d.u32(0); i < batch.$.count; i++) {
      const stroke = strokes.$[i];
      let distance = std.distance(p, stroke.start);
      if (std.any(std.ne(stroke.start, stroke.finish)))
        distance = sdLine(p, stroke.start, stroke.finish);
      if (
        distance <= stroke.radius &&
        !(stroke.matter === Matter.rock && (chamber.$[gid.y * WIDTH + gid.x] & 255) !== 0)
      )
        cell = paintedOver(cell, stroke.matter, p);
    }
    cells.put(at, cell);
  });
  const pipeline = root.createComputePipeline({ compute: paint });
  let seed = 0;
  return {
    initAsync: () => pipelines.compile([pipeline]),
    record(
      encoder: TgpuCommandEncoder,
      pending: BrushStroke[],
      rect: DOMRect,
      bounds: { left: number; right: number; top: number; bottom: number },
    ) {
      if (!pending.length) return false;
      const coord = (p: [number, number]): [number, number] => [
        ((p[0] - rect.left) / rect.width) * WIDTH,
        ((p[1] - rect.top) / rect.height) * HEIGHT,
      ];
      const data = pending.slice(0, STROKES).map((s) => ({
        start: coord(s.from),
        finish: coord(s.to),
        radius: (s.radius * WIDTH) / rect.width,
        matter: s.matter,
      }));
      strokes.buffer.write(data);
      batch.write({ count: data.length, seed: seed++ % 65536, ...bounds });
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.dispatchWorkgroups(GROUPS.x, GROUPS.y);
      pass.end();
      return true;
    },
    destroy() {
      strokes.buffer.destroy();
      batch.buffer.destroy();
    },
  };
}
