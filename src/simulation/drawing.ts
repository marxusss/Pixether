import { passes, tone } from '@typegpu/kit';
import { perlin2d } from '@typegpu/noise';
import { d, std, tgpu, type TgpuRoot, type TgpuUniform } from 'typegpu';
import {
  type Cells,
  GRID,
  WIDTH,
  HEIGHT,
  Kind,
  lifeOf,
  Matter,
  MATERIALS,
  matterOf,
  OPAQUE,
  RELIEF_CELLS,
  shadeOf,
} from './cells.ts';
import { INK_SCALE, type Ink } from './ink.ts';
import type { Densities } from './densities.ts';
import { glowOf, type Light } from './light.ts';

/** Blue-violet ambient light outside the radiance field. */
const AMBIENT = d.vec3f(0.03, 0.028, 0.06);
/** Ambient rock colour preserves visible texture in darkness. */
const ROCK_AMBIENT = d.vec3f(0.035, 0.032, 0.08);
/** Far-wall colour, darker and bluer than foreground rock. */
const BACK = d.vec3f(0.028, 0.026, 0.042);
/** Air-light scattering strength for dust and vapour. */
const HAZE = 0.012;

/** How quickly light fades into a solid, per cell past its surface. */
const RIM_FALLOFF = 0.45;
/** Light multiplier for exposed solid edges relative to the cut face. */
const EDGE = 1.35;
const STONE_STEPS = 4;
const OBSIDIAN_GLINT = { shade: 0.86, gain: 1.6 };
/** Crystal brightness at base and tip, and outline highlight strength. */
const CRYSTAL_SHADE = { base: 0.35, tip: 1.2, outline: 1.3 };
/** Ambient grain colour and lighting desaturation strength. */
const GRAINS = { ambient: d.vec3f(0.07, 0.055, 0.04), wash: 0.4 };
/** How much more light grains catch while they fall through the air, spread out. */
const FALLING_GRAINS = 1.3;

const WATER = {
  /** RGB tint for the far wall seen through water. Depth adds exponential attenuation. */
  through: d.vec3f(0.25, 0.7, 0.78),
  /** Water scattering strength and depth scaling. */
  scatter: 0.55,
  deep: 0.06,
  /** Water-surface glint strength. */
  glint: 0.7,
  /** Foam colour and lighting multipliers for falling or splashing water. */
  foam: d.vec3f(0.6, 0.8, 0.85),
  foamLight: 3,
  foamAmbient: 8,
  /** Maximum water depth in rows. */
  depth: 8,
};
/** Opacity of an isolated falling drop against the background. */
const DROP = 0.38;

/** Vapour density, opacity and light. `peak` keeps steam over lava amber rather than white. */
const VAPOUR = {
  full: 0.32,
  steam: 0.85,
  smoke: 0.55,
  light: 3.2,
  peak: 3,
  ambient: 0.6,
  solids: 0.45,
};
const albedoOf = (matter: number) =>
  d.vec3f(...(MATERIALS[matter].albedo as [number, number, number]));
const STEAM = albedoOf(Matter.steam);
const SMOKE = albedoOf(Matter.smoke);
const SAND = albedoOf(Matter.sand);
const WATER_TINT = albedoOf(Matter.water);

/** Density for a full falling ribbon, and water and lava streak speeds in cells per second. */
const RIBBON = { full: 0.3, waterSpeed: 30, lavaSpeed: 18 };
/** Minimum water, lava and sand stream densities for drawing ribbons. */
const RIBBON_LEAST = d.vec3f(0.1, 0.04, 0.04);
/** Falling-water colour between foam and transparent water. */
const FALL = d.vec3f(0.22, 0.5, 0.56);
const LAVA_FALL = { edge: d.vec3f(1.6, 0.16, 0.01), core: d.vec3f(5, 2.2, 0.4) };
/**
 * Sand-stream speed in cells per second, full-density threshold, grain coverage at edges and
 * centre, and glint, light and dust strengths.
 */
const SAND_FALL = {
  speed: 26,
  full: 0.05,
  edge: 0.35,
  middle: -0.05,
  glint: 0.4,
  light: 2.2,
  dust: 0.45,
};

/** Lava drift in cells per second, noise frequencies per cell, and body, crust and vein colours. */
const LAVA = {
  drift: d.vec2f(1.2, -0.6),
  swirl: 0.05,
  patches: 0.09,
  veins: 0.11,
  spread: 0.035,
  body: d.vec3f(2.2, 0.28, 0.02),
  crust: d.vec3f(0.5, 0.04, 0.01),
  vein: d.vec3f(4.5, 1.9, 0.35),
};

const EXTINCTION_TINT = d.vec3f(0.11, 0.13, 0.17);
const DIAGNOSTIC_EMISSION_GAIN = 0.25;

export type View = 'cave' | 'radiance' | 'medium';
const VIEWS: Record<View, number> = { cave: 0, radiance: 1, medium: 2 };
const Seen = d.struct({ color: d.vec4f });

/** Quantised stone shade around 1, with strata, grain and cracks. */
const stoneAt = (p: d.v2f, beds: number) => {
  'use gpu';
  const grain = perlin2d.sample(p * 0.55) * 0.5 + 0.5;
  const crack = std.smoothstep(0.06, 0.01, std.abs(perlin2d.sample(p * 0.13 + 19)));
  const step = std.floor((beds * 0.75 + grain * 0.25) * STONE_STEPS) / (STONE_STEPS - 1);
  return (0.3 + step * 1.4) * (1 - crack * 0.55);
};

/** Far-wall shade around 1. Uses softer strata and grain than foreground rock. */
const wallAt = (p: d.v2f) => {
  'use gpu';
  const beds = perlin2d.sample(p * d.vec2f(0.02, 0.06) + 3) * 0.5 + 0.5;
  const grain = perlin2d.sample(p * 0.35) * 0.5 + 0.5;
  return 0.6 + beds * 0.6 + grain * 0.25;
};

/** Material-specific grain shade. */
const grainOf = (matter: number, shade: number, at: d.v2i) => {
  'use gpu';
  if (matter === Matter.wood) {
    const seam = d.f32((at.x * 3 + at.y * 5) % 7 === 0) * 0.25;
    return 0.75 + shade * 0.35 - seam;
  }
  if (matter === Matter.sand) return 0.55 + shade * 0.8;
  return 0.8 + shade * 0.4;
};

/** Foam of colour `foam` lit by `air`. */
const foamIn = (foam: d.v3f, air: d.v3f) => {
  'use gpu';
  return foam * (AMBIENT * WATER.foamAmbient + air * WATER.foamLight);
};

/** Lava colour sampled at cell coordinates. */
const lavaAt = (p: d.v2f, seconds: number) => {
  'use gpu';
  const q = p + LAVA.drift * seconds;
  const swirl = perlin2d.sample(q * LAVA.swirl) * 0.5 + 0.5;
  const crust = std.smoothstep(-0.05, 0.35, perlin2d.sample(q * LAVA.patches + 13));
  // Use a slower noise to vary vein width and brightness along the zero contour
  const seam = std.abs(perlin2d.sample(q * LAVA.veins + 29));
  const width = 0.03 + (perlin2d.sample(q * LAVA.spread + 41) * 0.5 + 0.5) * 0.08;
  const strength = std.smoothstep(-0.1, 0.4, perlin2d.sample(q * LAVA.spread + 53));
  const vein = std.smoothstep(width, width * 0.3, seam) * strength;
  const molten = std.mix(LAVA.body * (0.55 + swirl * 0.9), LAVA.crust, crust * 0.7);
  return std.mix(molten, LAVA.vein, vein * 0.5);
};

/** Falling streak intensity from 0 to 1 at `speed` cells per second. */
const streaksAt = tgpu.fn(
  [d.vec2f, d.f32, d.f32],
  d.f32,
)((p, seconds, speed) => {
  'use gpu';
  const flow = perlin2d.sample(d.vec2f(p.x * 0.45, (p.y - seconds * speed) * 0.06));
  return std.smoothstep(-0.2, 0.45, flow);
});

/** Sand-grain pattern from -1 to 1, with features about one cell wide. */
const grainsAt = (p: d.v2f, seconds: number) => {
  'use gpu';
  return perlin2d.sample(d.vec2f(p.x * 1.3, (p.y - seconds * SAND_FALL.speed) * 0.75));
};

/**
 * Draws one cell per pixel with lit solid faces, a far wall, scattered light, tinted water and
 * emissive materials.
 */
export function createDrawing(
  root: TgpuRoot,
  options: {
    readonly cells: Cells;
    readonly light: Light;
    readonly densities: Densities;
    readonly seconds: TgpuUniform<d.F32>;
    readonly ink: Ink;
    readonly atmosphere: TgpuUniform<d.Vec4f>;
    readonly climate: { readonly $: number[] };
  },
) {
  const { cells, light, densities, seconds, ink, atmosphere, climate } = options;
  const inkView = ink.view;
  const view = root.createUniform(d.u32);

  const climateAt = (at: d.v2i) => {
    'use gpu';
    const p = std.clamp(at, d.vec2i(0), d.vec2i(WIDTH - 1, HEIGHT - 1));
    return climate.$[d.u32(p.y) * WIDTH + d.u32(p.x)];
  };

  const isAir = (at: d.v2i) => {
    'use gpu';
    return cells.matterAt(at) === Matter.empty;
  };

  /** Surface light fading into a solid cell. */
  const faceLight = (at: d.v2i) => {
    'use gpu';
    const relief = cells.reliefAt(at);
    if (relief.z > RELIEF_CELLS || std.dot(relief.xy, relief.xy) === 0) return d.vec3f();
    let face = light.faceAt(at, relief.xy, relief.z) * std.exp((1 - relief.z) * RIM_FALLOFF);
    if (relief.z === 1) face = face * EDGE;
    return face;
  };

  /** The stream drawn as a ribbon over a cell: lava, water, sand, or empty for none. */
  const ribbonOf = (at: d.v2i, kind: number, streams: d.v3f) => {
    'use gpu';
    const falling = kind !== Kind.fixed && cells.kindAt(at + d.vec2i(0, 1)) === Kind.gas;
    if (kind !== Kind.gas && !falling) return d.u32(Matter.empty);
    if (streams.y > RIBBON_LEAST.y) return d.u32(Matter.lava);
    // Don't bridge empty rain cells into artificial vertical lines. Continuous
    // water still uses the original ribbon shader where it is truly contiguous.
    if (
      streams.x > RIBBON_LEAST.x &&
      cells.matterAt(at) === Matter.water &&
      cells.matterAt(at - d.vec2i(0, 1)) === Matter.water &&
      cells.matterAt(at + d.vec2i(0, 1)) === Matter.water
    )
      return d.u32(Matter.water);
    if (streams.z > RIBBON_LEAST.z) return d.u32(Matter.sand);
    return d.u32(Matter.empty);
  };

  /** A falling stream of lava, water or sand, drawn over the cell at `at`. */
  const fallColor = (ribbon: number, cell: number, at: d.v2i, back: d.v3f, streams: d.v3f) => {
    'use gpu';
    const center = d.vec2f(at) + 0.5;
    const air = light.lightAt(at);
    if (ribbon === Matter.lava) {
      const full = std.smoothstep(RIBBON_LEAST.y, RIBBON.full, streams.y);
      const streak = streaksAt(center, seconds.$, RIBBON.lavaSpeed);
      return std.mix(LAVA_FALL.edge, LAVA_FALL.core, full * (0.4 + streak * 0.6));
    }
    if (ribbon === Matter.water) {
      const full = std.smoothstep(RIBBON_LEAST.x, RIBBON.full, streams.x);
      const streak = streaksAt(center, seconds.$, RIBBON.waterSpeed);
      return foamIn(std.mix(FALL, WATER.foam, streak * (0.4 + full * 0.6)), air);
    }

    const full = std.smoothstep(RIBBON_LEAST.z, SAND_FALL.full, streams.z);
    const grains = grainsAt(center, seconds.$);
    const washed = std.mix(air, d.vec3f(tone.luminance(air)), GRAINS.wash);
    const sand = d.vec3f(0.76, 0.88, 1.0) * (0.28 + washed * SAND_FALL.light);
    const covered = std.mix(SAND_FALL.edge, SAND_FALL.middle, full);
    if (matterOf(cell) !== Matter.sand && grains <= covered) {
      return std.mix(back, sand * 0.5, full * SAND_FALL.dust);
    }
    const grain = grainOf(d.u32(Matter.sand), shadeOf(cell), at);
    return sand * (1 + std.abs(grains) * SAND_FALL.glint) * grain;
  };

  /** A crystal, brighter towards its tip and along its outline. */
  const crystalColor = (cell: number, at: d.v2i, glow: d.v3f) => {
    'use gpu';
    const along = d.f32(lifeOf(cell)) / 255;
    let bright = shadeOf(cell) * std.mix(CRYSTAL_SHADE.base, CRYSTAL_SHADE.tip, along);
    if (
      cells.matterAt(at + d.vec2i(1, 0)) !== Matter.crystal ||
      cells.matterAt(at + d.vec2i(-1, 0)) !== Matter.crystal ||
      cells.matterAt(at + d.vec2i(0, 1)) !== Matter.crystal ||
      cells.matterAt(at + d.vec2i(0, -1)) !== Matter.crystal
    ) {
      bright = std.max(bright, CRYSTAL_SHADE.outline * (0.5 + along * 0.6));
    }
    return glow * bright * light.shineAt(at);
  };

  /** Water seen through to the far wall, darker in depth and foaming where it is open. */
  const waterColor = (at: d.v2i, back: d.v3f, streams: d.v3f) => {
    'use gpu';
    const air = light.lightAt(at);
    if (cells.kindAt(at + d.vec2i(0, 1)) === Kind.gas) {
      return std.mix(back, foamIn(WATER.foam, air), DROP);
    }

    let depth = d.f32(0);
    for (let k = 1; k <= WATER.depth; k++) {
      if (cells.matterAt(at - d.vec2i(0, k)) !== Matter.water) break;
      depth += 1;
    }
    const through = back * WATER.through * std.exp(-depth * 0.2);
    const scattered = WATER_TINT * (AMBIENT * 2 + air * 1.4);
    let color = std.mix(through, scattered, WATER.scatter + depth * WATER.deep);
    const center = d.vec2f(at) + 0.5;
    const shimmer = perlin2d.sample(center * d.vec2f(0.2, 0.35) + d.vec2f(0, seconds.$ * 1.3));
    color *= 0.92 + shimmer * 0.16;
    if (depth === 0 && isAir(at - d.vec2i(0, 1))) color += air * WATER.glint + WATER_TINT * 0.02;

    const open = d.f32(isAir(at + d.vec2i(-1, 0))) + d.f32(isAir(at + d.vec2i(1, 0)));
    const froth = std.saturate(open * 0.3 + std.smoothstep(0, RIBBON.full, streams.x));
    return std.mix(color, foamIn(WATER.foam, air), froth * 0.7);
  };

  /** Rock, wood, grains and other solids lit at their faces. Loose grains also catch light in air. */
  const solidColor = (cell: number, at: d.v2i, glow: d.v3f) => {
    'use gpu';
    const matter = matterOf(cell);
    const traits = cells.traitsOf(cell);
    const shade = shadeOf(cell);
    let face = faceLight(at);
    // The panel is a fixed material in the same cell grid. Its original relief and
    // radiance field shade the exposed face; the readable interior has a matte base.
    if (matter === Matter.weatherSnow)
      return d.vec3f(0.79, 0.88, 1.0) + std.min(face * 0.12, d.vec3f(0.13));
    if (matter === Matter.sand)
      return d.vec3f(0.48, 0.64, 0.78) * (0.7 + shade * 0.35) + std.min(face * 0.18, d.vec3f(0.25));
    const zone = climateAt(at) & 255;
    if (matter === Matter.rock && zone >= 1 && zone <= 7) {
      if (shade < 0.48) return d.vec3f(0.018, 0.073, 0.036) + std.min(face * 0.08, d.vec3f(0.06));
      const facade = std.mix(
        d.vec3f(0.02, 0.029, 0.043),
        d.vec3f(0.069, 0.089, 0.11),
        std.smoothstep(0.59, 0.88, shade),
      );
      return facade + std.min(face * 0.08, d.vec3f(0.075));
    }
    if (matter === Matter.window) return d.vec3f(1.5, 0.83, 0.28);
    if (matter === Matter.daylightWindow)
      return d.vec3f(0.3, 0.39, 0.43) + std.min(face * 0.12, d.vec3f(0.12));
    if (matter === Matter.gauge)
      return d.vec3f(0.17, 0.32, 0.37) + std.min(face * 0.15, d.vec3f(0.15));
    if (matter === Matter.lamp)
      return d.vec3f(0.27, 0.38, 0.49) + std.min(face * 0.12, d.vec3f(0.2));
    if (matter === Matter.sun) return d.vec3f(4.2, 2.65, 0.85);
    if (matter === Matter.dew) {
      if (zone === 10) {
        // A pixelated water sample, not a solid progress bar. The calibrated
        // horizontal fill remains fixed at the measured relative humidity.
        const packed = climateAt(at);
        const uv = d.vec2f(d.f32((packed >>> 16) & 255), d.f32((packed >>> 8) & 255));
        const ripples = perlin2d.sample(uv * d.vec2f(0.17, 0.3) + d.vec2f(seconds.$ * 0.12, 0));
        const speck = perlin2d.sample(uv * 0.63);
        return (
          std.mix(
            d.vec3f(0.035, 0.23, 0.32),
            d.vec3f(0.22, 0.68, 0.75),
            std.saturate(0.5 + ripples * 0.7 + speck * 0.22),
          ) + std.min(face * 0.07, d.vec3f(0.09))
        );
      }
      return d.vec3f(0.24, 0.74, 0.66) + std.min(face * 0.14, d.vec3f(0.18));
    }
    if (matter === Matter.shard)
      return d.vec3f(0.24, 0.3, 0.36) + std.min(face * 0.15, d.vec3f(0.2));
    if (matter === Matter.lettering)
      return d.vec3f(1.05, 1.1, 1.15) + std.min(face * 0.04, d.vec3f(0.08));
    if (matter === Matter.accent)
      return d.vec3f(0.65, 0.95, 1.0) + std.min(face * 0.04, d.vec3f(0.08));
    if (matter === Matter.panel || matter === Matter.inlay) {
      const relief = cells.reliefAt(at);
      const rim = std.saturate(2 - relief.z);
      // Satin alloy: fine directional finish, no stone cracks or self-emission.
      const local = d.vec2f(d.f32((cell >>> 16) & 255), d.f32((cell >>> 24) & 255));
      const grain = perlin2d.sample(local * d.vec2f(0.08, 0.9)) * 0.006;
      const broad = perlin2d.sample(local * 0.013) * 0.008;
      let pigment = d.vec3f(0.052, 0.064, 0.078);
      if (shade > 0.28) pigment = d.vec3f(0.059, 0.078, 0.09);
      if (shade > 0.48) pigment = d.vec3f(0.077, 0.081, 0.087);
      if (shade > 0.68) pigment = d.vec3f(0.068, 0.072, 0.083);
      const reflected = std.min(face * 0.15, d.vec3f(0.13));
      const bevel = rim * (0.018 + 0.095 * std.saturate(-relief.y));
      const edgeShade = rim * std.saturate(relief.y) * 0.022;
      const seam = std.saturate(1 - std.abs(relief.z - 2)) * 0.018;
      return pigment + grain + broad + reflected + bevel - edgeShade - seam;
    }
    let ambient = d.vec3f(ROCK_AMBIENT);
    if (traits.kind === Kind.powder) {
      face = std.max(face, light.lightAt(at) * FALLING_GRAINS);
      face = std.mix(face, d.vec3f(tone.luminance(face)), GRAINS.wash);
      ambient = d.vec3f(GRAINS.ambient);
    }
    let texture = grainOf(matter, shade, at);
    if (traits.kind === Kind.fixed && matter !== Matter.wood && matter !== Matter.burning) {
      texture = stoneAt(d.vec2f(at) + 0.5, shade);
    }
    let color = traits.albedo * texture * (ambient + face);
    if (matter === Matter.burning) color += glow;
    if (matter === Matter.obsidian && shade > OBSIDIAN_GLINT.shade) {
      color += face * OBSIDIAN_GLINT.gain * traits.albedo * 4;
    }
    return color;
  };

  // Distant scenery is evaluated behind the physical cell. It never writes to
  // the simulation grid, so water, snow, objects and HRC lighting are unchanged.
  const backdrop = (at: d.v2i, pixel: d.v2f) => {
    'use gpu';
    const center = d.vec2f(at) + 0.5;
    const air = light.lightAt(at);
    const cloudBands =
      perlin2d.sample(center * d.vec2f(0.009, 0.025) + d.vec2f(seconds.$ * 0.012, 0)) * 0.5 + 0.5;
    const skyDepth = 0.25 + 0.8 * (1 - center.y / GRID.y) + cloudBands * 0.26;
    let back =
      BACK * wallAt(center) * (AMBIENT + air) +
      air * HAZE +
      atmosphere.$.rgb * d.vec3f(0.035, 0.056, 0.083) * skyDepth;
    const zone = climateAt(at);
    const weather = zone & 255;
    const nocturnal = (zone & (1 << 26)) !== 0;
    const solar = d.f32((zone >>> 28) & 15) / 15;
    let height = d.f32((zone >>> 8) & 255) / 255;
    let across = d.f32((zone >>> 16) & 255) / 255;
    if (weather === 0) {
      height = center.y / GRID.y;
      across = center.x / GRID.x;
    }
    if (weather === 1)
      back =
        d.vec3f(0.065, 0.32, 0.74) * (1 - height * 0.45) +
        d.vec3f(0.34, 0.22, 0.06) * height +
        air * 0.03;
    if (weather === 2) back = d.vec3f(0.014, 0.027, 0.048) * (1 - height * 0.18) + air * 0.012;
    if (weather === 3) back = d.vec3f(0.12, 0.18, 0.24) * (1 - height * 0.35) + air * 0.02;
    if (weather === 4) back = d.vec3f(0.018, 0.072, 0.13) * (1 - height * 0.3) + air * 0.025;
    if (weather === 5) back = d.vec3f(0.22, 0.36, 0.52) * (1 - height * 0.3) + air * 0.025;
    if (weather === 6)
      back =
        std.mix(
          d.vec3f(0.063, 0.098, 0.13),
          d.vec3f(0.16, 0.22, 0.23),
          std.smoothstep(0.48, 1.0, height),
        ) +
        air * 0.02;
    if (weather === 7) back = d.vec3f(0.026, 0.058, 0.084) * (1 - height * 0.22) + air * 0.05;
    if (weather === 8 || weather === 9 || weather === 10)
      back =
        d.vec3f(0.045, 0.071, 0.079) * (1 - height * 0.22) + std.min(air * 0.025, d.vec3f(0.035));
    if (weather === 0) {
      // Exterior at half-cell pixel spacing, independent of the physical grid.
      // Several terrain layers, shaded ridges and a high, soft cloud deck.
      const p = std.floor(pixel * 2) * 0.5;
      const x = p.x / GRID.x;
      const y = p.y / GRID.y;
      const grain = perlin2d.sample(p * 0.43);
      const large = perlin2d.sample(d.vec2f(x * 3.6, 3.1));
      const detail = perlin2d.sample(d.vec2f(x * 17.5, 7.3));
      const distant = 0.55 + large * 0.19 + detail * 0.028;
      const mid = 0.71 + perlin2d.sample(d.vec2f(x * 5.8, 11.5)) * 0.16 + detail * 0.036;
      const near = 0.86 + perlin2d.sample(d.vec2f(x * 9.2, 6.7)) * 0.09 + detail * 0.016;
      const daylight = atmosphere.$.w;
      const sunshine = std.smoothstep(0.95, 2.0, atmosphere.$.r);
      const skyDay = std.mix(d.vec3f(0.03, 0.085, 0.135), d.vec3f(0.045, 0.29, 0.61), sunshine);
      const horizonDay = std.mix(d.vec3f(0.15, 0.22, 0.26), d.vec3f(0.41, 0.64, 0.72), sunshine);
      const highSky = std.mix(d.vec3f(0.004, 0.012, 0.03), skyDay, daylight);
      const horizon = std.mix(d.vec3f(0.028, 0.045, 0.075), horizonDay, daylight);
      back = std.mix(highSky, horizon, std.smoothstep(0.06, 0.72, y));
      const clouds =
        perlin2d.sample(d.vec2f(x * 5.0 + seconds.$ * 0.003, y * 15.0)) +
        perlin2d.sample(d.vec2f(x * 13.0, y * 37.0)) * 0.3;
      const cloudCover =
        std.smoothstep(0.03, 0.37, clouds) *
        std.smoothstep(0.03, 0.17, y) *
        (1 - std.smoothstep(0.34, 0.59, y));
      back = std.mix(
        back,
        std.mix(d.vec3f(0.055, 0.084, 0.12), d.vec3f(0.34, 0.41, 0.44), daylight),
        cloudCover * (0.42 - 0.3 * sunshine),
      );
      const surface = perlin2d.sample(d.vec2f(x * 48.0, y * 29.0));
      const shade = 0.88 + detail * 0.22 + surface * 0.1;
      if (y > distant)
        back = std.mix(d.vec3f(0.025, 0.049, 0.085), d.vec3f(0.16, 0.27, 0.3) * shade, daylight);
      if (y > mid)
        back = std.mix(d.vec3f(0.012, 0.032, 0.052), d.vec3f(0.065, 0.2, 0.19) * shade, daylight);
      if (y > near)
        back = std.mix(
          d.vec3f(0.005, 0.018, 0.028),
          d.vec3f(0.025, 0.11, 0.081) * (0.88 + surface * 0.19),
          daylight,
        );
      const stars = perlin2d.sample(p * 1.31);
      if (daylight < 0.5 && y < distant && stars > 0.76) back += d.vec3f(0.27, 0.36, 0.48);
      back += d.vec3f(grain * 0.008) + air * 0.025;
    } else if (weather !== 8 && weather !== 9 && weather !== 10) {
      // Landscape: a gradient sky, two mountain layers, and a distant shoreline.
      // The local coordinates keep the landscape attached to moving tablets.
      let sky = d.vec3f(back);
      if (weather === 1)
        sky = std.mix(d.vec3f(0.055, 0.35, 0.83), d.vec3f(0.34, 0.64, 0.83), height);
      else if (weather === 5)
        sky = std.mix(d.vec3f(0.09, 0.23, 0.42), d.vec3f(0.43, 0.59, 0.66), height);
      // Different irregular ridgelines per landscape; use atmospheric
      // perspective and shaded faces rather than repeated triangular peaks.
      const variant = d.f32((zone >>> 24) & 3);
      const x = across * 5.0 + variant * 7.1;
      const detail = perlin2d.sample(d.vec2f(x * 2.9, 8.7));
      const profile = perlin2d.sample(d.vec2f(x, 3.1));
      const shoulder = perlin2d.sample(d.vec2f(x * 0.63, 12.2));
      const ridge = 0.65 + profile * 0.34 + detail * 0.095 + shoulder * 0.14;
      const near = 0.82 + perlin2d.sample(d.vec2f(x * 1.2, 6.5)) * 0.2 + detail * 0.045;
      const texture = perlin2d.sample(d.vec2f(across * 42.0 + variant * 13.0, height * 36.0));
      let farColor = d.vec3f(0.14, 0.23, 0.25);
      let nearColor = d.vec3f(0.045, 0.15, 0.115);
      if (weather === 1) {
        farColor = d.vec3f(0.16, 0.36, 0.3);
        nearColor = d.vec3f(0.075, 0.27, 0.13);
      }
      if (weather === 2) {
        farColor = d.vec3f(0.019, 0.04, 0.072);
        nearColor = d.vec3f(0.008, 0.024, 0.033);
      }
      if (weather === 4 || weather === 7) {
        farColor = d.vec3f(0.095, 0.19, 0.21);
        nearColor = d.vec3f(0.035, 0.12, 0.105);
      }
      if (weather === 5) {
        farColor = d.vec3f(0.48, 0.61, 0.67);
        nearColor = d.vec3f(0.2, 0.34, 0.39);
      }
      if (weather === 6) {
        farColor = d.vec3f(0.13, 0.22, 0.22);
        nearColor = d.vec3f(0.075, 0.15, 0.14);
      }
      const faceShade = 0.9 + detail * 0.22 + texture * 0.12;
      const cap = 1 - std.smoothstep(ridge + 0.012, ridge + 0.07, height + texture * 0.012);
      if (variant === 1 && weather !== 2 && weather !== 6)
        farColor = std.mix(farColor, d.vec3f(0.48, 0.56, 0.57), cap * 0.62);
      const farMask = std.smoothstep(ridge - 0.006, ridge + 0.006, height);
      const nearMask = std.smoothstep(near - 0.006, near + 0.006, height);
      back = std.mix(sky, farColor * faceShade, farMask);
      back = std.mix(back, nearColor * (0.93 + texture * 0.14), nearMask);
      if (weather === 6) {
        const bank = std.smoothstep(0.52, 0.91, height + 0.05 * std.sin(across * 16.0));
        const streak = perlin2d.sample(d.vec2f(across * 3.5, height * 22.0 + seconds.$ * 0.025));
        back = std.mix(back, d.vec3f(0.42, 0.49, 0.51), bank * (0.54 + streak * 0.22));
      }
      if (nocturnal) {
        back = back * d.vec3f(0.2, 0.27, 0.43) + d.vec3f(0.0015, 0.004, 0.012);
        if (weather === 2 && height < ridge) {
          const star = perlin2d.sample(d.vec2f(at) * 0.67);
          if (star > 0.73) back += d.vec3f(0.34, 0.42, 0.58);
        }
      } else {
        const dawn = 1 - std.smoothstep(0.0, 0.4, solar);
        back = std.mix(
          back,
          back * d.vec3f(0.7, 0.62, 0.72) + d.vec3f(0.055, 0.021, 0.012) * height,
          dawn * 0.72,
        );
      }
      back += air * 0.035;
    }
    return back;
  };

  /** The cave at a cell under its vapour: a falling stream, or the cell's own matter. */
  const caveColor = (cell: number, at: d.v2i, pixel: d.v2f) => {
    'use gpu';
    const center = d.vec2f(at) + 0.5;
    const air = light.lightAt(at);
    const traits = cells.traitsOf(cell);
    const back = backdrop(at, pixel);
    const glow = glowOf(traits.glow, cell, center, seconds.$);
    const streams = densities.streamsAt(at);
    const ribbon = ribbonOf(at, traits.kind, streams);
    if (ribbon !== Matter.empty) return fallColor(ribbon, cell, at, back, streams);

    switch (matterOf(cell)) {
      case Matter.lava:
        return lavaAt(center, seconds.$) * (1 + streams.y);
      case Matter.crystal:
        return crystalColor(cell, at, glow);
      case Matter.fire:
      case Matter.lightning:
        return back + glow;
      case Matter.windTrace:
        return std.mix(back, d.vec3f(0.55, 0.85, 0.94) + std.min(air * 0.15, d.vec3f(0.2)), 0.57);
      case Matter.water:
        if ((climateAt(at) & 255) === 9)
          return waterColor(at, back, streams) + d.vec3f(0.055, 0.23, 0.3);
        return waterColor(at, back, streams);
    }
    if (
      traits.kind === Kind.gas ||
      (matterOf(cell) === Matter.inlay && (climateAt(at) & 255) !== 0)
    )
      return back;
    return solidColor(cell, at, glow);
  };

  /** Steam and smoke over `color`, thinner over solids and grains. */
  const veiled = (color: d.v3f, pixel: d.v2f, kind: number) => {
    'use gpu';
    const mist = densities.vapourAt(pixel);
    const lit = light.radianceAt(pixel);
    const shine = lit * VAPOUR.light;
    const glowing = shine / (1 + std.max(shine.x, std.max(shine.y, shine.z)) / VAPOUR.peak);
    let veil = d.f32(1);
    if (kind === Kind.fixed || kind === Kind.powder) veil = VAPOUR.solids;
    const steam = std.smoothstep(0, VAPOUR.full, mist.x) * VAPOUR.steam * veil;
    const smoke = std.smoothstep(0, VAPOUR.full, mist.y) * VAPOUR.smoke * veil;
    const zone = climateAt(d.vec2i(std.floor(pixel))) & 255;
    let cloudLight = STEAM * (AMBIENT * VAPOUR.ambient + glowing);
    if (zone === 3 || zone === 4 || zone === 5 || zone === 7) {
      // Keep equal cloud density approximately equally bright across lamps.
      // Still respond to HRC, with a neutral ambient floor and soft light cap.
      const cloudY = d.f32((climateAt(d.vec2i(std.floor(pixel))) >>> 8) & 255) / 255;
      const shade = std.smoothstep(0.12, 0.44, cloudY);
      const cloudTexture = perlin2d.sample(pixel * 0.055) * 0.045;
      const tint = std.mix(d.vec3f(0.43, 0.49, 0.55), d.vec3f(0.2, 0.25, 0.31), shade);
      cloudLight = tint + cloudTexture + std.min(glowing * 0.18, d.vec3f(0.11));
    }
    if (zone === 6) cloudLight = d.vec3f(0.45, 0.52, 0.55) + std.min(glowing * 0.08, d.vec3f(0.08));
    if ((climateAt(d.vec2i(std.floor(pixel))) & (1 << 26)) !== 0 && zone >= 2 && zone <= 7)
      cloudLight = cloudLight * d.vec3f(0.2, 0.29, 0.48) + std.min(glowing * 0.08, d.vec3f(0.08));
    const steamy = std.mix(color, cloudLight, steam);
    return std.mix(steamy, SMOKE * (AMBIENT + lit), smoke);
  };

  const pixelOf = (corner: d.Infer<typeof passes.fullScreen.Vertex>) => {
    'use gpu';
    const pixel = corner.uv * GRID;
    const at = d.vec2i(std.floor(pixel));
    if (view.$ === VIEWS.radiance) return Seen({ color: d.vec4f(light.radianceAt(pixel), 1) });
    if (view.$ === VIEWS.medium) {
      const medium = light.mediumAt(at);
      const color =
        medium.rgb * DIAGNOSTIC_EMISSION_GAIN + EXTINCTION_TINT * std.min(medium.a, OPAQUE);
      return Seen({ color: d.vec4f(color, 1) });
    }

    const cell = cells.cellAt(at);
    const base = caveColor(cell, at, pixel);
    const matter = matterOf(cell);
    // In a chamber the unprinted part of an inlay must match the sky, not
    // expose a grey solid-cell rectangle around every high-resolution glyph.
    let color = veiled(base, pixel, cells.traitsOf(cell).kind);
    if (matter === Matter.lettering || matter === Matter.accent || matter === Matter.windTrace)
      color = d.vec3f(base);
    if (matter === Matter.inlay) {
      const sample = std.textureLoad(inkView.$, d.vec2i(std.floor(pixel * INK_SCALE)), 0);
      const pigment = std.mix(d.vec3f(1.05, 1.1, 1.15), d.vec3f(0.65, 0.95, 1.0), sample.g);
      // Final composition is after the vapour pass; no light bleed into letters.
      color = std.mix(color, pigment, sample.r);
    }
    return Seen({ color: d.vec4f(color, 1) });
  };

  const drawing: passes.Drawing<typeof passes.fullScreen.Vertex, d.Infer<typeof Seen>> = {
    ...passes.fullScreen,
    label: 'cave',
    pixelOf,
    color: passes.shaded,
    draw: (pass) => pass.draw(3),
  };

  return {
    drawing,
    view: (name: View) => view.write(VIEWS[name]),
  };
}
