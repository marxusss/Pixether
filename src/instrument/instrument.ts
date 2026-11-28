import Matter from 'matter-js';
import type { Rect, Glyph, Panel, Hit } from './types.ts';
import { layoutPanels } from './layout.ts';
import { renderPanels } from './presentation.ts';
import { chipPolygon, rebuildHull } from './panel-geometry.ts';
import { createPanelPhysics, type Grab } from './panel-physics.ts';
import type { Diorama } from '../simulation/dioramas.ts';
import type { Polygon } from '../simulation/cave.ts';
import {
  conditions,
  description,
  seattle,
  sunPosition,
  forecastAt,
  dailySimulation,
  type Forecast,
  type Mode,
  type Place,
} from '../weather/forecast.ts';
const { Bodies, Body, Query, Engine, Composite } = Matter;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export function createInstrument() {
  let forecast: Forecast | null = null,
    place: Place = seattle,
    preview: Mode | null = null,
    night = false,
    fahrenheit = true,
    mph = true,
    notice = '',
    query = '',
    searchStatus = '',
    searching = false,
    results: Place[] = [],
    resultIndex = 0,
    brush = -1,
    page = 0,
    locked = false,
    selected = 0,
    dayHour: number | null = null,
    playing = false,
    playElapsed = 0,
    playback = false,
    tiltEnabled = false,
    tiltX = 0,
    tiltY = 0;
  const engine = Engine.create({
    gravity: { x: 0, y: 0, scale: 0 },
    positionIterations: 18,
    velocityIterations: 12,
    constraintIterations: 5,
    enableSleeping: false,
  });
  const physics = createPanelPhysics(engine);
  let grab: Grab | null = null;
  let panels: Panel[] = [],
    hits: Hit[] = [],
    glyphs: Glyph[] = [],
    dioramas: Diorama[] = [],
    broken: Polygon[] = [],
    revision = 0,
    scale = 1,
    ox = 0,
    oy = 0,
    mobile = false;
  let dragging: Panel | null = null;
  let nextOwner = 1;
  let arena: Rect = { x: 0, y: 0, w: 0, h: 0 };
  const toScreen = (r: Rect): Rect => ({
    x: ox + r.x * scale,
    y: oy + r.y * scale,
    w: r.w * scale,
    h: r.h * scale,
  });
  function panel(id: string, r: Rect, tone = 1, movable = true) {
    const s = toScreen(r),
      body = Bodies.rectangle(s.x + s.w / 2, s.y + s.h / 2, s.w, s.h, {
        isStatic: !movable,
        frictionAir: 0.15,
        friction: 0.1,
        restitution: 0,
        slop: 0.015,
        chamfer: { radius: Math.max(2, 5 * scale) },
      });
    Composite.add(engine.world, body);
    const p: Panel = {
      id,
      owner: nextOwner++,
      rect: s,
      tone,
      body,
      movable,
      outline: body.vertices.map((v) => ({ x: v.x - body.position.x, y: v.y - body.position.y })),
      chips: [],
    };
    panels.push(p);
    return p;
  }
  function layout() {
    mobile = innerWidth < 700 || innerHeight > innerWidth;
    const W = mobile ? 390 : 1440,
      H = mobile ? 844 : 900;
    scale = Math.min(innerWidth / W, innerHeight / H);
    ox = (innerWidth - W * scale) / 2;
    oy = (innerHeight - H * scale) / 2;
    dragging = null;
    grab = null;
    broken = [];
    Composite.clear(engine.world, false);
    panels = [];
    layoutPanels(mobile, page, panel);
    arena = { x: 5, y: 5, w: innerWidth - 10, h: innerHeight - 10 };
    const w = innerWidth,
      h = innerHeight;
    Composite.add(engine.world, [
      Bodies.rectangle(w / 2, -45, w + 200, 100, { isStatic: true }),
      Bodies.rectangle(w / 2, h + 45, w + 200, 100, { isStatic: true }),
      Bodies.rectangle(-45, h / 2, 100, h + 200, { isStatic: true }),
      Bodies.rectangle(w + 45, h / 2, 100, h + 200, { isStatic: true }),
    ]);
    rebuild();
  }
  function rebuild() {
    const commands = renderPanels(panels, scale, mobile, {
      forecast,
      place,
      preview,
      night,
      fahrenheit,
      mph,
      notice,
      query,
      searchStatus,
      searching,
      results,
      resultIndex,
      brush,
      page,
      locked,
      selected,
      dayHour,
      playing,
      playback,
      tiltEnabled,
    });
    ({ glyphs, hits, dioramas } = commands);
    revision++;
  }
  function hit(x: number, y: number) {
    for (let i = hits.length - 1; i >= 0; i--) {
      const h = hits[i],
        r = h.rect,
        dx = x - r.x - r.w / 2,
        dy = y - r.y - r.h / 2,
        a = h.angle ?? 0,
        c = Math.cos(a),
        s = Math.sin(a);
      if (Math.abs(dx * c + dy * s) <= r.w / 2 && Math.abs(-dx * s + dy * c) <= r.h / 2) return h;
    }
    return undefined;
  }
  function solidAt(x: number, y: number) {
    return panels.some((p) => Query.point([p.body], { x, y }).length > 0);
  }
  function start(x: number, y: number) {
    const p = panels.find((p) => p.movable && Query.point([p.body], { x, y }).length);
    if (!p || locked) return false;
    stop();
    dragging = p;
    const b = p.body,
      dx = x - b.position.x,
      dy = y - b.position.y,
      c = Math.cos(b.angle),
      s = Math.sin(b.angle);
    grab = { x, y, lx: dx * c + dy * s, ly: -dx * s + dy * c };
    return true;
  }
  function drag(x: number, y: number) {
    if (grab) {
      grab.x = clamp(x, 8, innerWidth - 8);
      grab.y = clamp(y, 8, innerHeight - 8);
    }
  }
  function stop() {
    grab = null;
    dragging = null;
  }
  function step(dt: number) {
    if (playing && (playElapsed += dt) >= 1.6) {
      playElapsed = 0;
      const n = Math.min(
        11,
        Math.max(
          0,
          (forecast?.hourly.time.length ?? 1) -
            1 -
            Math.max(
              0,
              forecast?.hourly.time.findIndex(
                (t) => t >= String(forecast?.current.time).slice(0, 13) + ':00',
              ) ?? 0,
            ),
        ),
      );
      if (selected < n) selected++;
      else playing = false;
      rebuild();
    }
    if (
      !locked &&
      physics.step(dt, panels, dragging, grab, {
        enabled: tiltEnabled && mobile,
        x: tiltX,
        y: tiltY,
      })
    )
      rebuild();
  }
  function polygons(): Polygon[] {
    const gap = Math.max(1.25, Math.max(innerWidth, innerHeight) / 640);
    const out = panels.map((p) => {
      const b = p.body,
        c = Math.cos(b.angle),
        s = Math.sin(b.angle),
        sx = Math.max(0.8, 1 - (2 * gap) / p.rect.w),
        sy = Math.max(0.8, 1 - (2 * gap) / p.rect.h);
      return Object.assign(
        p.outline.map((v) => {
          const u = v.x * sx,
            z = v.y * sy;
          return { x: b.position.x + u * c - z * s, y: b.position.y + u * s + z * c };
        }),
        { tone: p.tone, center: b.position, angle: b.angle, owner: p.owner },
      );
    });
    return out;
  }
  function damage() {
    return panels.flatMap((p) => p.chips.map((ch) => chipPolygon(p, ch, scale)));
  }
  function smash(x: number, y: number, blast = false, direction?: number) {
    const p =
      panels.find((p) => Query.point([p.body], { x, y }).length) ??
      panels.find((p) => {
        if (!p.chips.length) return false;
        const dx = x - p.body.position.x,
          dy = y - p.body.position.y,
          c = Math.cos(p.body.angle),
          s = Math.sin(p.body.angle);
        return (
          Math.abs(dx * c + dy * s) < p.rect.w / 2 && Math.abs(-dx * s + dy * c) < p.rect.h / 2
        );
      });
    if (!p) return false;
    const dx = x - p.body.position.x,
      dy = y - p.body.position.y,
      a = p.body.angle;
    const u = (dx * Math.cos(a) + dy * Math.sin(a) + p.rect.w / 2) / scale,
      v = (-dx * Math.sin(a) + dy * Math.cos(a) + p.rect.h / 2) / scale;
    if (p.chips.length >= 180) return true;
    const n = blast ? 9 : 1;
    for (let j = 0; j < n; j++) {
      const k = p.chips.length,
        angle = blast ? k * 2.399963 + j * 0.5 : direction == null ? k * 2.399963 : direction - a;
      const ch = {
        x: u + Math.cos(angle) * (blast ? 8 : 0),
        y: v + Math.sin(angle) * (blast ? 8 : 0),
        r: blast ? 24 + (j % 3) * 9 : 24,
        a: angle,
      };
      p.chips.push(ch);
      broken.push(chipPolygon(p, ch, scale));
    }
    if (!rebuildHull(p, scale, engine)) panels = panels.filter((q) => q !== p);
    rebuild();
    return true;
  }
  function simulationConditions() {
    const h = forecast?.hourly,
      base = Math.max(
        0,
        h?.time.findIndex((t) => t >= String(forecast?.current.time).slice(0, 13) + ':00') ?? 0,
      );
    const f =
      playback && page === 1 && forecast && h
        ? forecastAt(forecast, Math.min(h.time.length - 1, base + selected))
        : forecast;
    if (playback && page === 2 && forecast && !preview && !night) {
      if (dayHour !== null) {
        const sample = forecastAt(forecast, dayHour);
        return { ...conditions(sample, null), ...sunPosition(sample) };
      }
      return dailySimulation(forecast, selected);
    }
    const c = conditions(f, preview);
    return { ...c, ...sunPosition(f), ...(night ? { day: 0, cloud: 0.05 } : {}) };
  }
  layout();
  return {
    layout,
    step,
    polygons,
    smash,
    damage,
    takeBroken: () => broken.splice(0),
    dioramas: () => dioramas,
    hit,
    start,
    drag,
    stop,
    solidAt,
    get moving() {
      return !!dragging;
    },
    scroll(delta: number) {
      const next = clamp(page + (delta > 0 ? 1 : -1), 0, 2);
      if (next === page) return false;
      page = next;
      selected = 0;
      dayHour = null;
      playing = false;
      playback = false;
      brush = -1;
      layout();
      return true;
    },
    get brush() {
      return brush;
    },
    get revision() {
      return revision;
    },
    get glyphs() {
      return glyphs;
    },
    get place() {
      return place;
    },
    get searching() {
      return searching;
    },
    get results() {
      return results;
    },
    get resultIndex() {
      return resultIndex;
    },
    state() {
      return {
        place: place.name,
        condition: forecast ? description(forecast.current.weather_code) : 'Loading forecast',
        revision,
        searching,
        searchStatus,
        results: results.map((r) => r.name),
        hits,
        panels: panels.map((p) => ({
          id: p.id,
          owner: p.owner,
          tone: p.tone,
          damageCount: p.chips.length,
          movable: p.movable,
          x: p.body.position.x,
          y: p.body.position.y,
          angle: p.body.angle,
          w: p.rect.w,
          h: p.rect.h,
          collisionParts: p.body.parts.length > 1 ? p.body.parts.length - 1 : 1,
          collisionArea: p.body.area,
          vertices: p.body.vertices.map((v) => ({ x: v.x, y: v.y })),
        })),
        arena,
        mobile,
        page,
        selected,
        dayHour,
        simulationMode: simulationConditions().mode,
        playing,
        playback,
        tiltEnabled,
        brush,
        mph,
        dioramas: dioramas.length,
        chips: panels.reduce((n, p) => n + p.chips.length, 0),
        locked,
        resultIndex,
        maxPenetration: physics.maxPenetration,
        maxStep: physics.maxStep,
        mode: night ? 'night' : (preview ?? 'live'),
      };
    },
    conditions: simulationConditions,
    setPlace(p: Place) {
      place = p;
      forecast = null;
      playback = false;
      dayHour = null;
      notice = '';
      rebuild();
    },
    tilt(x: number, y: number) {
      tiltX = clamp(x, -1, 1);
      tiltY = clamp(y, -1, 1);
    },
    setTilt(v: boolean) {
      tiltEnabled = v;
      if (!v) {
        tiltX = tiltY = 0;
      }
      rebuild();
    },
    previewForTest(mode: string) {
      if (!import.meta.env.DEV) return;
      night = mode === 'night';
      preview = mode === 'live' ? null : night ? 'clear' : (mode as Mode);
      rebuild();
    },
    forecast(f: Forecast) {
      forecast = f;
      notice = '';
      rebuild();
    },
    error(s: string) {
      notice = s;
      rebuild();
    },
    search(q: string) {
      query = q;
      searchStatus = '';
      searching = true;
      results = [];
      resultIndex = 0;
      rebuild();
    },
    found(r: Place[]) {
      results = r;
      searchStatus = r.length ? '' : 'NO RESULTS';
      resultIndex = 0;
      rebuild();
    },
    searchFailed() {
      results = [];
      searchStatus = 'SEARCH UNAVAILABLE';
      rebuild();
    },
    cycle(n: number) {
      if (results.length) {
        resultIndex = (resultIndex + n + results.length) % results.length;
        rebuild();
      }
    },
    closeSearch() {
      searching = false;
      query = '';
      results = [];
      rebuild();
    },
    choose(i: number) {
      const p = results[i];
      if (p) {
        place = p;
        forecast = null;
        notice = '';
        searching = false;
        query = '';
        results = [];
        rebuild();
      }
      return p;
    },
    action(id: string) {
      if (id === 'cancel-brush') {
        brush = -1;
        rebuild();
      }
      if (id === 'lock') {
        locked = !locked;
        stop();
        for (const p of panels.filter((panel) => panel.movable)) {
          Body.setVelocity(p.body, { x: 0, y: 0 });
          Body.setAngularVelocity(p.body, 0);
        }
        rebuild();
      }
      if (id === 'reset') {
        layout();
        return 'reset';
      }
      if (id === 'unit') {
        fahrenheit = !fahrenheit;
        rebuild();
      }
      if (id === 'wind-unit') {
        mph = !mph;
        rebuild();
      }
      if (id.startsWith('page:')) {
        page = Number(id.slice(5));
        selected = 0;
        dayHour = null;
        playing = false;
        playback = false;
        brush = -1;
        layout();
        return 'page';
      }
      if (id.startsWith('hour:') || id.startsWith('day:')) {
        const next = id.startsWith('hour:') ? 1 : 2;
        selected = Number(id.split(':')[1]);
        playing = false;
        playback = true;
        dayHour = null;
        brush = -1;
        if (page !== next) {
          page = next;
          layout();
          return 'page';
        }
        rebuild();
        return 'weather';
      }
      if (id.startsWith('day-hour:') && page === 2 && forecast) {
        const index = Number(id.slice(9));
        if (
          !Number.isInteger(index) ||
          forecast.hourly.time[index]?.slice(0, 10) !== forecast.daily.time[selected]
        )
          return '';
        dayHour = index;
        playback = true;
        playing = false;
        rebuild();
        return 'weather';
      }
      if (id === 'play') {
        playing = !playing;
        if (playing && selected >= 11) selected = 0;
        dayHour = null;
        playback = true;
        playElapsed = 0;
        rebuild();
        return 'weather';
      }
      if (id === 'live') {
        playing = false;
        playback = false;
        selected = 0;
        dayHour = null;
        rebuild();
        return 'weather';
      }
      if (id === 'hour-next' || id === 'hour-prev') {
        selected = clamp(selected + (id === 'hour-next' ? 1 : -1), 0, 11);
        playing = false;
        playback = true;
        rebuild();
        return 'weather';
      }
      if (id.startsWith('brush:')) {
        const next = Number(id.slice(6));
        brush = brush === next ? -1 : next;
        rebuild();
      }
      return '';
    },
  };
}

export type Instrument = ReturnType<typeof createInstrument>;
