// SPDX-License-Identifier: MPL-2.0
// Contains or derives from TypeGPU Kit Falling Sand (MIT), Copyright (c) 2026 Software Mansion.
// Upstream license: public/THIRD_PARTY_LICENSES/TypeGPU-Kit-MIT.txt.
import { pipelines } from '@typegpu/kit';
import * as hrc from '@typegpu/radiance-cascades/holographic';
import {
  d,
  std,
  tgpu,
  type SampledFlag,
  type TgpuComputePass,
  type TgpuRoot,
  type TgpuTexture,
  type TgpuUniform,
} from 'typegpu';
import type { Densities } from './densities.ts';
import {
  type Cells,
  GRID,
  gridKernel,
  gridTexture,
  GROUPS,
  HEIGHT,
  Kind,
  Matter,
  matterOf,
  WIDTH,
} from './cells.ts';

const TRACED_LEVELS = 3;
const SECTOR_SHARE = 1 / 4;
/** How much of an ember's drawn glow lights the cave. */
const EMBER_LIGHT = 1;

/** Extinction multiplier for grains falling through air. */
const FALLING_GRAINS = 0.15;
/** Hot, crust-free emission from falling lava. */
const FALLING_LAVA = d.vec3f(2.6, 1, 0.22);
/** Lava emission multiplier for the light field. Keeps lava the main light source. */
const LAVA_LIGHT = 5;
/** Falling-lava density threshold and extinction. */
const RIBBON = { least: 0.04, full: 0.3, extinction: 1.2 };

/**
 * Builds a holographic radiance field from cells, embers and reflected light from walls and
 * steam in the last field update.
 */
export function createLight(
  root: TgpuRoot,
  options: {
    readonly cells: Cells;
    readonly densities: Densities;
    /** Ember drawing at the light-field resolution. */
    readonly embers: TgpuTexture & SampledFlag;
    readonly bounce: boolean;
    readonly atmosphere: TgpuUniform<d.Vec4f>;
  },
) {
  const { cells, densities, atmosphere } = options;
  const glow = gridTexture(root);
  const thickness = gridTexture(root);
  const emberRead = options.embers.createView(d.texture2d(d.f32));
  const smooth = root.createSampler({ minFilter: 'linear', magFilter: 'linear' });
  const bounce = root.createUniform(d.u32, options.bounce ? 1 : 0);
  const field = hrc.create({
    root,
    size: { width: WIDTH, height: HEIGHT },
    tracedLevels: TRACED_LEVELS,
    transmission: 'rgb',
    medium: (pixel) => {
      'use gpu';
      return {
        emission: std.textureLoad(glow.reading.$, pixel, 0).rgb,
        extinction: std.textureLoad(thickness.reading.$, pixel, 0).rgb,
      };
    },
  });
  const radiance = field.output.createView(d.texture2d(d.f32));
  const sectors = field.sectors.createView(d.texture2dArray(d.f32));

  /** Mean light at a cell. */
  const lightAt = (cell: d.v2i) => {
    'use gpu';
    return std.textureLoad(radiance.$, cell, 0).rgb;
  };
  /** Interpolated mean light at cell coordinates. */
  const radianceAt = (p: d.v2f) => {
    'use gpu';
    return std.textureSampleLevel(radiance.$, smooth.$, p / GRID, 0).rgb;
  };
  /** Samples incoming light `reach` cells outward along a solid face's `normal`. */
  const faceAt = (cell: d.v2i, normal: d.v2f, reach: number) => {
    'use gpu';
    const outside = (d.vec2f(cell) + 0.5 + normal * reach) / GRID;
    const weights = d.vec4f(
      std.max(normal.x, 0),
      std.max(normal.y, 0),
      std.max(-normal.x, 0),
      std.max(-normal.y, 0),
    );
    let light = d.vec3f();
    for (const sector of tgpu.unroll([0, 1, 2, 3])) {
      light +=
        std.textureSampleLevel(sectors.$, smooth.$, outside, sector, 0).rgb * weights[sector];
    }
    // Each sector contributes a quarter of the mean. Divide by that fraction to recover side
    // lighting
    return light / (SECTOR_SHARE * std.max(std.abs(normal.x) + std.abs(normal.y), 1));
  };
  /** Whether air lies left or right of a cell. */
  const airBeside = (at: d.v2i) => {
    'use gpu';
    return (
      cells.matterAt(at + d.vec2i(-1, 0)) === Matter.empty ||
      cells.matterAt(at + d.vec2i(1, 0)) === Matter.empty
    );
  };

  /** What a cell gives off into the field. Falling lava burns hotter, and buried crystal dims. */
  const givenAt = (cell: number, at: d.v2i) => {
    'use gpu';
    const base = cells.traitsOf(cell).glow;
    const matter = matterOf(cell);
    if (matter === Matter.sky) return atmosphere.$.rgb;
    if (matter !== Matter.lava) return base;
    if (airBeside(at)) return FALLING_LAVA * LAVA_LIGHT;
    return base * LAVA_LIGHT;
  };

  const fill = gridKernel(function fill({ gid }) {
    'use gpu';
    if (gid.x >= WIDTH || gid.y >= HEIGHT) return;
    const at = d.vec2i(gid.xy);
    const p = d.vec2f(gid.xy) + 0.5;
    const cell = cells.cellAt(at);
    const traits = cells.traitsOf(cell);
    let thick = d.vec3f(traits.extinction);
    let given = givenAt(cell, at);

    // Grains beside or above air pass more light, so falling streams stay lit
    const below = cells.matterAt(at + d.vec2i(0, 1));
    if (traits.kind === Kind.powder && (below === Matter.empty || airBeside(at))) {
      thick *= FALLING_GRAINS;
    }

    // Emit along the full falling-lava ribbon to avoid disconnected points of light
    const falls = densities.streamsAt(at).y;
    if (traits.kind === Kind.gas && falls > RIBBON.least) {
      const full = std.smoothstep(RIBBON.least, RIBBON.full, falls);
      thick = std.max(thick, d.vec3f(RIBBON.extinction * full));
      given = FALLING_LAVA * LAVA_LIGHT * full;
    }

    // Scale emission and extinction together to preserve their ratio
    let emission = given * thick;
    if (bounce.$ !== 0) {
      const matter = matterOf(cell);
      const relief = cells.reliefAt(at);
      if (relief.z === 1 && std.dot(traits.glow, traits.glow) === 0) {
        emission += traits.albedo * faceAt(at, relief.xy, d.f32(1)) * thick;
      } else if (
        matter === Matter.steam ||
        matter === Matter.mist ||
        matter === Matter.cloudVapour ||
        matter === Matter.windTrace
      ) {
        emission += traits.albedo * radianceAt(p) * thick;
      }
    }
    emission += std.textureLoad(emberRead.$, gid.xy, 0).rgb * EMBER_LIGHT;
    std.textureStore(glow.writing.$, gid.xy, d.vec4f(emission, 1));
    std.textureStore(thickness.writing.$, gid.xy, d.vec4f(thick, 1));
  });
  const filling = root.createComputePipeline({ compute: fill });

  return {
    lightAt,
    radianceAt,
    faceAt,
    initAsync: () => pipelines.compile([field, filling]),
    solve(pass: TgpuComputePass) {
      pass.setPipeline(filling);
      pass.dispatchWorkgroups(GROUPS.x, GROUPS.y);
      field.run({ pass });
    },
    destroy() {
      glow.destroy();
      thickness.destroy();
      field.destroy();
      bounce.buffer.destroy();
    },
  };
}

export type Light = ReturnType<typeof createLight>;
