import {
  cameras,
  clock,
  counters,
  passes,
  pipelines,
  targets,
  type Frame,
  type Surface,
  bloom,
  finish,
} from '@typegpu/kit';
import { d, std, type TgpuRoot } from 'typegpu';
import { createCells, HEIGHT, WIDTH } from './cells.ts';
import { createRules } from './rules.ts';
import { createWeatherCave, type WeatherInputs } from './cave.ts';
import { createEmbers } from './embers.ts';
import { createDensities } from './densities.ts';
import { createLight } from './light.ts';
import { createDrawing, type View } from './drawing.ts';

const STEP_SECONDS = 1 / 150;
const FIELD_HZ = 30;
/** Field updates after an edit, so light reflected off the walls settles. */
export const SETTLE_UPDATES = 12;
const COUNTERS_HZ = 4;

/** Render pixels per cell. Higher resolution lets vapour move smoothly over discrete cells. */
const PICTURE_SCALE = 2;
const PICTURE = { width: WIDTH * PICTURE_SCALE, height: HEIGHT * PICTURE_SCALE };
const FIELD = { width: WIDTH, height: HEIGHT };

const LOOK = { exposure: 1, glowIntensity: 0.13, vignette: 0.16, dither: 0 };
/** The diagnostic views' finish, without vignette or dither. */
const PLAIN = { vignette: 0, dither: 0 };
/** Where the tone curve reaches white, in linear radiance. */
const WHITE = 5;
const BLOOM = { levels: 5, settings: { threshold: 0.85 } };
/** Targets that later passes sample. */
const SAMPLED = { format: 'rgba16float', sampled: true } as const;

/** Per-channel Reinhard with a white point. Keeps dark colours and turns bright lava yellow. */
const reinhard = (color: d.v3f) => {
  'use gpu';
  return std.clamp((color * (1 + color / (WHITE * WHITE))) / (1 + color), d.vec3f(), d.vec3f(1));
};

/** Sand, water, lava, wood and crystal stepped cell by cell, lit through a radiance field. */
export async function createScene(root: TgpuRoot, surface: Surface, weather: WeatherInputs) {
  const values = { bounce: true, view: 'cave' as View, paused: false };
  const counts = counters.create(root, ['cooled', 'burnt'], { hz: COUNTERS_HZ });
  const cells = createCells(root);
  const cave = createWeatherCave(root, cells, weather);

  const view = cameras.flat(root, {
    size: PICTURE,
    height: HEIGHT,
    center: [WIDTH / 2, HEIGHT / 2],
  });
  const sim = clock.fixedStep({ step: STEP_SECONDS });
  const cadence = clock.cadence({ hz: FIELD_HZ });
  const seconds = root.createUniform(d.f32);
  const atmosphere = root.createUniform(d.vec4f, [0.8, 1.0, 1.2, 1]);
  const { sparks: embers, spark } = createEmbers(root, {
    camera: view,
    step: STEP_SECONDS,
    cells,
    counts,
  });

  const rules = createRules(root, { cells, counts, spark });

  const glows = targets.create(root, FIELD, { emission: SAMPLED });
  const emission = passes
    .create(root, glows, { emission: passes.color }, { clear: [0, 0, 0, 0] })
    .pipe(view.inject());
  const emitting = emission.add({ ...embers.drawing, label: 'ember light' });

  const densities = createDensities(root, cells);
  const light = createLight(root, {
    cells,
    densities,
    embers: glows.textures.emission,
    seconds,
    bounce: values.bounce,
    atmosphere,
  });

  const screen = targets.create(root, PICTURE, { hdr: SAMPLED });
  const picture = createDrawing(root, {
    cells,
    light,
    densities,
    seconds,
    ink: cave.ink,
    atmosphere,
    climate: cave.climate,
  });
  const scene = passes.create(root, screen, { hdr: passes.color }).pipe(view.inject());
  const cavern = scene.add(picture.drawing);
  const sparks = scene.add(embers.drawing);

  const hdr = () => screen.textures.hdr;
  const glow = bloom.create(root, { source: hdr, ...BLOOM });
  const finalOptions = { format: surface.format, source: hdr, filter: 'sharp' } as const;
  const final = finish.create(root, { ...finalOptions, tone: reinhard, glow, settings: LOOK });
  const diagnostic = finish.create(root, { ...finalOptions, tone: null, settings: PLAIN });

  let lastAtmosphere = '';
  let restarting = true;
  let settling = SETTLE_UPDATES;
  const settle = () => {
    settling = values.bounce ? SETTLE_UPDATES : 1;
  };

  const viewport = { x: 0, y: 0, width: surface.width, height: surface.height };
  const fit = () => {
    viewport.width = surface.width;
    viewport.height = surface.height;
    viewport.x = viewport.y = 0;
  };
  fit();

  rules.controls.write({ springs: 0 });
  await pipelines.compile([
    cells,
    cave,
    embers,
    rules,
    emission,
    densities,
    light,
    scene,
    glow,
    final,
    diagnostic,
  ]);

  return {
    inspect: () => cave.inspect(),
    get settling() {
      return settling > 0;
    },

    frame(frame: Frame) {
      weather.advance(frame.dt);
      const w = weather.conditions();
      const key = w.day + ':' + w.mode + ':' + w.cloud + ':' + Math.round((w.solar ?? 0.5) * 20);
      if (key !== lastAtmosphere) {
        const power = w.day
          ? w.mode === 'clear'
            ? 1.8 + (w.solar ?? 0.5) * 1.4
            : 1.3 - w.cloud * 0.45
          : 0.38;
        atmosphere.write(
          w.day
            ? w.mode === 'clear'
              ? [power * 1.12, power * 1.02, power * 0.82, 1]
              : [power * 0.88, power * 1.02, power * 1.16, 1]
            : [power * 0.38, power * 0.58, power * 1.4, 0],
        );
        lastAtmosphere = key;
      }
      view.update(frame.dt);
      fit();

      if (restarting) {
        counts.clear(frame);
        embers.clear(frame);
        restarting = false;
        settle();
      }
      if (cave.record(frame.encoder)) settle();

      const steps = sim.update(frame.dt);
      if (steps > 0) {
        seconds.write(sim.time);
      }

      const compute = frame.encoder.beginComputePass();
      for (let i = 0; i < steps; i++) {
        rules.step(compute);
        embers.step(compute);
      }
      embers.spawn(compute);
      embers.compact(compute, sim.ahead);
      cells.shape(compute);
      densities.measure(compute);
      compute.end();
      counts.capture(frame);

      const due = cadence.due(frame.dt);
      if (settling > 0 || (!values.paused && due)) {
        emission.record(frame, emitting);
        const gathering = frame.encoder.beginComputePass();
        light.solve(gathering);
        gathering.end();
        settling = Math.max(0, settling - 1);
      }

      const pass = scene.begin(frame);
      cavern.draw(pass);
      if (values.view === 'cave') sparks.draw(pass);
      pass.end();

      if (values.view === 'cave') glow.record(frame);

      const output = values.view === 'cave' ? final : diagnostic;
      output.record(frame, surface.view(frame), { viewport });
    },

    destroy() {
      for (const made of [
        counts,
        cells,
        cave,
        embers,
        rules,
        glows,
        densities,
        light,
        screen,
        glow,
      ]) {
        made.destroy();
      }
    },
  };
}
