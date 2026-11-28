import * as web from '@typegpu/kit/web';
import { createScene } from './simulation/scene.ts';
import { createInstrument } from './instrument/instrument.ts';
import { createWeatherController } from './app/weather-controller.ts';
import { bindInput } from './app/input.ts';
import { createTextForecast } from './app/text-forecast.ts';
import './style.css';

const canvas = document.querySelector<HTMLCanvasElement>('#world')!;
const search = document.querySelector<HTMLInputElement>('#search')!;
const error = document.querySelector<HTMLOutputElement>('#error')!;
const ui = createInstrument();
const textForecast = createTextForecast();
let ready = false;
let epoch = 0,
  hold = false,
  frames = 0,
  start = performance.now();
const invalidate = () => {
  epoch++;
};
let graphicsFailed = false;
const showGraphicsError = (e: unknown) => {
  if (graphicsFailed) return;
  graphicsFailed = true;
  canvas.setAttribute('aria-busy', 'false');
  error.hidden = false;
  error.value =
    'Pixether requires a browser and device with working WebGPU support. Try updating your browser or enabling hardware acceleration.';
  textForecast.graphicsFailed();
  console.error(e);
};
const weather = createWeatherController(ui, search, invalidate, textForecast);
const controls = bindInput(canvas, ui, weather, invalidate);
weather.start();

declare global {
  interface Window {
    __pixetherHold?: (value: boolean) => void;
    __pixetherPreview?: (mode: string) => void;
    __pixetherTilt?: (x: number, y: number) => void;
    __pixetherUI?: () => ReturnType<typeof ui.state> & {
      frames: number;
      error: string;
      averageFps: number;
    };
    __pixetherInspect?: () => ReturnType<Awaited<ReturnType<typeof createScene>>['inspect']>;
  }
}
if (import.meta.env.DEV) {
  window.__pixetherHold = (v) => {
    hold = v;
  };
  window.__pixetherPreview = (mode) => {
    ui.previewForTest(mode);
    invalidate();
  };
  window.__pixetherTilt = (x, y) => {
    ui.setTilt(true);
    ui.tilt(x, y);
  };
  window.__pixetherUI = () => ({
    ...ui.state(),
    frames,
    error: error.hidden ? '' : error.value,
    averageFps: ((frames - 1) * 1000) / Math.max(1, performance.now() - start),
  });
}
const input = {
  ...controls,
  polygons: ui.polygons,
  conditions: ui.conditions,
  epoch: () => epoch,
  hold: () => hold,
  glyphs: () => ui.glyphs,
  revision: () => ui.revision,
  dioramas: ui.dioramas,
  takeBroken: ui.takeBroken,
  damage: ui.damage,
};
web.host(
  (root, surface) => {
    root.device.addEventListener('uncapturederror', (e) => showGraphicsError(e.error));
    void root.device.lost.then((info) => {
      if (info.reason !== 'destroyed') showGraphicsError(info.message || 'Graphics device lost');
    });
    return createScene(root, surface, input);
  },
  {
    canvas,
    onError: showGraphicsError,
    attach(stage) {
      if (import.meta.env.DEV) window.__pixetherInspect = () => stage.scene.inspect();
      return {
        destroy() {
          if (import.meta.env.DEV) delete window.__pixetherInspect;
        },
      };
    },
    onFrame() {
      if (!ready) {
        ready = true;
        canvas.setAttribute('aria-busy', 'false');
      }
      if (import.meta.env.DEV) {
        if (!frames) start = performance.now();
        frames++;
      }
    },
  },
);
