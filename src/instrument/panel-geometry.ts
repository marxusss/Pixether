import Matter from 'matter-js';
import type { Polygon } from '../simulation/cave.ts';
import type { Panel } from './types.ts';
import { local } from './drawing-commands.ts';
const { Body, Bounds, Collision, Composite, Vertices } = Matter;
// Use actual child shapes for residual collision checks, just as Matter's
// compound-body detector does. The parent convex hull is broadphase only.
export function contact(a: Matter.Body, b: Matter.Body) {
  if (!Bounds.overlaps(a.bounds, b.bounds)) return null;
  const aa = a.parts.length > 1 ? a.parts.slice(1) : a.parts,
    bb = b.parts.length > 1 ? b.parts.slice(1) : b.parts;
  let best: { depth: number; nx: number; ny: number } | null = null;
  for (const x of aa)
    for (const y of bb) {
      if (!Bounds.overlaps(x.bounds, y.bounds)) continue;
      const c = Collision.collides(x, y);
      if (!c || (best && c.depth <= best.depth)) continue;
      let nx = c.normal.x,
        ny = c.normal.y;
      if ((x.position.x - y.position.x) * nx + (x.position.y - y.position.y) * ny < 0) {
        nx = -nx;
        ny = -ny;
      }
      best = { depth: c.depth, nx, ny };
    }
  return best;
}
export function chipPolygon(
  p: Panel,
  ch: { x: number; y: number; r: number; a: number },
  scale: number,
): Polygon {
  const at = local(p, ch.x, ch.y, scale),
    a = ch.a + p.body.angle,
    c = Math.cos(a),
    s = Math.sin(a),
    r = ch.r * scale;
  const points = [
    [-r, -1.3 * scale],
    [-r * 0.4, -3.5 * scale],
    [-r * 0.12, -5.0 * scale],
    [r * 0.3, -1.8 * scale],
    [r, 0],
    [r * 0.18, 3.2 * scale],
    [-r * 0.12, 5 * scale],
    [-r * 0.4, 1.5 * scale],
  ];
  return Object.assign(
    points.map(([x, y]) => ({ x: at.x + x * c - y * s, y: at.y + x * s + y * c })),
    { tone: 1, center: at, angle: p.body.angle, owner: p.owner },
  );
}
// Rebuild only the damaged tablet's collision shape. A coarse occupancy
// grid is converted into merged rectangles, preserving concave edge notches
// and interior holes without adding a physics body for every GPU cell.
export function rebuildHull(p: Panel, scale: number, engine: Matter.Engine): boolean {
  const old = p.body,
    w = p.rect.w / scale,
    h = p.rect.h / scale;
  const cols = Math.ceil(w / 4),
    rows = Math.ceil(h / 4),
    dx = w / cols,
    dy = h / rows;
  const removed = new Uint8Array(cols * rows),
    angle = old.angle,
    c = Math.cos(angle),
    s = Math.sin(angle);
  const contains = (poly: { x: number; y: number }[], x: number, y: number) => {
    let inside = false;
    for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) {
      const v = poly[a],
        z = poly[b];
      if (v.y > y !== z.y > y && x < ((z.x - v.x) * (y - v.y)) / (z.y - v.y) + v.x)
        inside = !inside;
    }
    return inside;
  };
  for (const ch of p.chips) {
    const poly = chipPolygon(p, ch, scale).map((v) => {
      const x = v.x - old.position.x,
        y = v.y - old.position.y;
      return { x: (x * c + y * s) / scale + w / 2, y: (-x * s + y * c) / scale + h / 2 };
    });
    const x0 = Math.max(0, Math.floor(Math.min(...poly.map((v) => v.x)) / dx)),
      x1 = Math.min(cols - 1, Math.floor(Math.max(...poly.map((v) => v.x)) / dx));
    const y0 = Math.max(0, Math.floor(Math.min(...poly.map((v) => v.y)) / dy)),
      y1 = Math.min(rows - 1, Math.floor(Math.max(...poly.map((v) => v.y)) / dy));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++)
        if (contains(poly, (x + 0.5) * dx, (y + 0.5) * dy)) removed[y * cols + x] = 1;
  }
  if (!removed.some(Boolean)) return true;
  const pieces: Matter.Body[] = [],
    active = new Map<string, { x: number; y: number; w: number; h: number }>();
  // Clip each surviving rectangle against the exact original chamfered
  // outline, so rebuilding cannot add any collision material at the corners.
  type Point = { x: number; y: number };
  const clip = (poly: Point[], axis: 'x' | 'y', edge: number, sign: number) => {
    const out: Point[] = [];
    for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) {
      const start = poly[b],
        end = poly[a],
        ds = (start[axis] - edge) * sign,
        de = (end[axis] - edge) * sign;
      if (ds >= 0 !== de >= 0) {
        const t = ds / (ds - de);
        out.push({ x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t });
      }
      if (de >= 0) out.push(end);
    }
    return out;
  };
  const flush = (v: { x: number; y: number; w: number; h: number }) => {
    const left = (v.x - w / 2) * scale,
      right = (v.x + v.w - w / 2) * scale;
    const top = (v.y - h / 2) * scale,
      bottom = (v.y + v.h - h / 2) * scale;
    const polygon = clip(
      clip(clip(clip(p.outline, 'x', left, 1), 'x', right, -1), 'y', top, 1),
      'y',
      bottom,
      -1,
    );
    if (polygon.length < 3 || Vertices.area(polygon, false) < 0.01) return;
    pieces.push(Body.create({ position: Vertices.centre(polygon), vertices: polygon }));
  };
  for (let y = 0; y < rows; y++) {
    const next = new Map<string, { x: number; y: number; w: number; h: number }>();
    for (let x = 0; x < cols; ) {
      if (removed[y * cols + x]) {
        x++;
        continue;
      }
      const start = x;
      while (x < cols && !removed[y * cols + x]) x++;
      const key = start + ':' + x,
        v = active.get(key) ?? { x: start * dx, y: y * dy, w: (x - start) * dx, h: 0 };
      v.h += dy;
      next.set(key, v);
    }
    for (const [key, v] of active) if (!next.has(key)) flush(v);
    active.clear();
    for (const [key, v] of next) active.set(key, v);
  }
  for (const v of active.values()) flush(v);
  if (!pieces.length) {
    Composite.remove(engine.world, old);
    return false;
  }
  const anchor = { x: old.position.x, y: old.position.y };
  const body = pieces.length === 1 ? pieces[0] : Body.create({ parts: pieces });
  body.frictionAir = 0.15;
  body.friction = 0.1;
  body.restitution = 0;
  body.slop = 0.015;
  // Keep the tablet coordinate system stable while its physical shape changes.
  Body.setCentre(body, { x: 0, y: 0 });
  Body.setAngle(body, angle);
  Body.setPosition(body, anchor);
  Body.setVelocity(body, { ...old.velocity });
  Body.setAngularVelocity(body, old.angularVelocity);
  if (!p.movable) Body.setStatic(body, true);
  Composite.remove(engine.world, old);
  Composite.add(engine.world, body);
  p.body = body;
  return true;
}
