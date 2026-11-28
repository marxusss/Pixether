import { Brush } from '../simulation/materials.ts';
import type { BrushStroke } from '../simulation/brush.ts';
import type { Instrument } from '../instrument/instrument.ts';
import type { createWeatherController } from './weather-controller.ts';
import { createTiltController } from './tilt.ts';

export function bindInput(
  canvas: HTMLCanvasElement,
  ui: Instrument,
  weather: ReturnType<typeof createWeatherController>,
  invalidate: () => void,
) {
  const toggleTilt = createTiltController(ui);
  let brushLast: [number, number] | null = null,
    activePointer: number | null = null;
  let press: { id: string; x: number; y: number } | null = null;
  let strike: [number, number] | null = null,
    lastStrike = 0;
  const pending: BrushStroke[] = [];
  const queue = (from: [number, number], to: [number, number]) => {
    if (ui.brush >= 0 && pending.length < 64)
      pending.push({
        from,
        to,
        matter: ui.brush,
        radius: ui.brush === Brush.erase || ui.brush === Brush.pickaxe ? 24 : 12,
      });
  };
  function activate(id: string) {
    if (id === 'search') {
      weather.openSearch();
      return;
    }
    if (id === 'close-search') {
      weather.closeSearch();
      return;
    }
    if (id === 'tilt') {
      void toggleTilt();
      return;
    }
    if (id === 'search-prev' || id === 'search-next') {
      ui.cycle(id === 'search-next' ? 1 : -1);
      weather.focus();
      return;
    }
    if (id.startsWith('result:')) {
      weather.choose(Number(id.slice(7)));
      return;
    }
    const action = ui.action(id);
    if (action === 'weather' || action === 'reset' || action === 'page') invalidate();
  }
  function strikeAt(x: number, y: number, direction?: number) {
    lastStrike = performance.now();
    const point: [number, number] = [x, y];
    if (ui.brush === Brush.bolt) {
      ui.smash(x, y, true);
      // Leave a small molten impact, then draw one bright leader and two
      // thinner forks using the real emissive material (HRC sees every branch).
      if (pending.length > 30) return;
      pending.push({ from: point, to: point, matter: Brush.bolt, radius: 22 });
      const bend = Math.min(110, Math.max(18, y * 0.18)),
        side = x > innerWidth * 0.5 ? -1 : 1;
      const nodes: [number, number][] = [[x + side * bend, 4]];
      const segments = 12;
      for (let j = 1; j <= segments; j++) {
        const t = j / segments,
          curve = side * bend * (1 - t) * (1 + Math.sin(t * Math.PI) * 0.85);
        const jitter = (Math.random() - 0.5) * Math.min(28, y * 0.13);
        nodes.push([j === segments ? x : x + curve + jitter, y * t]);
      }
      for (let j = 1; j < nodes.length; j++)
        pending.push({ from: nodes[j - 1], to: nodes[j], matter: Brush.boltLeader, radius: 2.7 });
      for (const [start, dir] of [
        [4, -side],
        [8, side],
      ]) {
        const origin = nodes[start];
        let prev = origin;
        const length = Math.min(105, Math.max(20, y * 0.25));
        for (let j = 1; j <= 4; j++) {
          const t = j / 4;
          const next: [number, number] = [
            origin[0] + dir * length * t * 0.65 + (Math.random() - 0.5) * 12,
            Math.min(y, origin[1] + length * t),
          ];
          pending.push({
            from: prev,
            to: next,
            matter: Brush.boltFork,
            radius: Math.max(0.8, 2.0 - t),
          });
          prev = next;
        }
      }
      // A compact molten core and a few hot droplets. Never overwrites
      // protected tablet cells, and does not turn the entire blast into lava.
      pending.push({ from: point, to: point, matter: Brush.boltMolten, radius: 7 });
      for (let j = 0; j < 3; j++) {
        const a = Math.PI + (j * Math.PI) / 2 + (Math.random() - 0.5) * 0.6;
        const p: [number, number] = [x + Math.cos(a) * 9, y + Math.sin(a) * 9];
        pending.push({ from: p, to: p, matter: Brush.boltMolten, radius: 2.5 });
      }
    } else if (!ui.smash(x, y, false, direction)) queue(point, point);
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || activePointer !== null) return;
    const h = ui.hit(e.clientX, e.clientY);
    activePointer = e.pointerId;
    canvas.setPointerCapture(e.pointerId);
    if (h) {
      press = { id: h.id, x: e.clientX, y: e.clientY };
      return;
    }
    if (ui.searching) weather.closeSearch();
    if (ui.brush === Brush.pickaxe || ui.brush === Brush.bolt) {
      strike = [e.clientX, e.clientY];
      strikeAt(...strike);
      return;
    }
    if (!ui.start(e.clientX, e.clientY) && ui.brush >= 0 && !ui.solidAt(e.clientX, e.clientY)) {
      brushLast = [e.clientX, e.clientY];
      queue(brushLast, brushLast);
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    canvas.style.cursor = ui.moving
      ? 'grabbing'
      : ui.hit(e.clientX, e.clientY)
        ? 'pointer'
        : ui.brush === Brush.pickaxe || ui.brush === Brush.bolt
          ? 'crosshair'
          : ui.solidAt(e.clientX, e.clientY)
            ? 'grab'
            : ui.brush >= 0
              ? 'crosshair'
              : 'default';
    if (activePointer !== e.pointerId) return;
    if (strike) {
      if (ui.brush === Brush.pickaxe) {
        const dx = e.clientX - strike[0],
          dy = e.clientY - strike[1],
          dist = Math.hypot(dx, dy);
        if (dist >= 10) {
          const n = Math.min(6, Math.floor(dist / 10)),
            a = Math.atan2(dy, dx),
            from = strike;
          for (let j = 1; j <= n; j++) strikeAt(from[0] + (dx * j) / n, from[1] + (dy * j) / n, a);
          strike = [e.clientX, e.clientY];
        }
      } else strike = [e.clientX, e.clientY];
      return;
    }
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 7) {
      const p = press;
      press = null;
      if (ui.brush === Brush.pickaxe || ui.brush === Brush.bolt) {
        strike = [e.clientX, e.clientY];
        strikeAt(...strike);
      } else ui.start(p.x, p.y);
    }
    if (ui.moving) ui.drag(e.clientX, e.clientY);
    else if (brushLast) {
      const to: [number, number] = [e.clientX, e.clientY];
      queue(brushLast, to);
      brushLast = to;
    }
  });
  function stop(e: PointerEvent) {
    if (activePointer !== e.pointerId) return;
    const p = press;
    press = null;
    activePointer = null;
    brushLast = null;
    strike = null;
    ui.stop();
    if (p && e.type === 'pointerup' && Math.hypot(e.clientX - p.x, e.clientY - p.y) <= 7)
      activate(p.id);
  }
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);
  canvas.addEventListener('lostpointercapture', stop);
  let lastWheel = 0;
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (Math.abs(e.deltaY) < 10 || performance.now() - lastWheel < 350) return;
      if (ui.scroll(e.deltaY)) {
        invalidate();
        e.preventDefault();
        lastWheel = performance.now();
      }
    },
    { passive: false },
  );
  window.addEventListener('resize', () => {
    ui.layout();
    invalidate();
    if (ui.searching) weather.closeSearch();
  });
  window.addEventListener('keydown', (e) => {
    if (
      ui.searching ||
      e.ctrlKey ||
      e.metaKey ||
      e.altKey ||
      e.defaultPrevented ||
      (e.target instanceof HTMLElement &&
        e.target.closest('input,button,textarea,select,summary,[contenteditable],a'))
    )
      return;
    if (e.key.toLowerCase() === 'r') {
      ui.layout();
      invalidate();
      ui.action('cancel-brush');
    }
    if (e.key === 'Escape') ui.action('cancel-brush');
  });
  function advance(dt: number) {
    ui.step(dt);
    if (strike && ui.brush === Brush.bolt && performance.now() - lastStrike > 400)
      strikeAt(...strike);
    if (brushLast && !pending.length) queue(brushLast, brushLast);
  }
  return { advance, strokes: () => pending.splice(0, 64) };
}
