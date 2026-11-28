import Matter from 'matter-js';
import { contact } from './panel-geometry.ts';
import type { Panel } from './types.ts';

const { Body, Engine } = Matter;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export type Grab = { x: number; y: number; lx: number; ly: number };
/** Fixed-step panel solver. The caller owns layout and rendering invalidation. */
export function createPanelPhysics(engine: Matter.Engine) {
  let accumulated = 0,
    maxPenetration = 0,
    maxStep = 0;
  function step(
    dt: number,
    panels: Panel[],
    dragging: Panel | null,
    grab: Grab | null,
    tilt: { enabled: boolean; x: number; y: number },
  ) {
    const { enabled: tiltEnabled, x: tiltX, y: tiltY } = tilt;
    const moving = panels.filter((p) => p.movable),
      before = moving.map((p) => [p.body.position.x, p.body.position.y, p.body.angle]);
    accumulated = Math.min(0.05, accumulated + dt);
    while (accumulated >= 1 / 240) {
      const saved = moving.map((p) => ({
        p,
        x: p.body.position.x,
        y: p.body.position.y,
        a: p.body.angle,
      }));
      // Velocity-limited pointer servo, not an unbounded positional constraint.
      if (dragging && grab) {
        const b = dragging.body,
          c = Math.cos(b.angle),
          s = Math.sin(b.angle);
        const ax = grab.lx * c - grab.ly * s,
          ay = grab.lx * s + grab.ly * c;
        const dx = grab.x - b.position.x - ax,
          dy = grab.y - b.position.y - ay;
        const speed = Math.hypot(dx, dy),
          gain = Math.min(0.28, 13 / Math.max(1, speed));
        const vx = dx * gain,
          vy = dy * gain;
        Body.setVelocity(b, {
          x: b.velocity.x * 0.25 + vx * 0.75,
          y: b.velocity.y * 0.25 + vy * 0.75,
        });
        const torque =
          (ax * vy - ay * vx) /
          Math.max(1000, dragging.rect.w * dragging.rect.w + dragging.rect.h * dragging.rect.h);
        Body.setAngularVelocity(b, clamp(b.angularVelocity * 0.58 + torque * 1.05, -0.045, 0.045));
      }
      for (const p of moving) {
        if (tiltEnabled && p !== dragging)
          Body.applyForce(p.body, p.body.position, {
            x: p.body.mass * tiltX * 0.00008,
            y: p.body.mass * tiltY * 0.00008,
          });
        const b = p.body,
          v = b.velocity,
          s = Math.hypot(v.x, v.y);
        if (s > 13) Body.setVelocity(b, { x: (v.x * 13) / s, y: (v.y * 13) / s });
        if (Math.abs(b.angularVelocity) > 0.045)
          Body.setAngularVelocity(b, Math.sign(b.angularVelocity) * 0.045);
      }
      Engine.update(engine, 1000 / 240);
      // Matter transfers momentum; reject rare tunnelling before updating the material mask.
      // Resolve residual contacts locally rather than rolling back all bodies on each touch.
      for (let pass = 0; pass < 5; pass++) {
        for (let j = 0; j < moving.length; j++) {
          const b = moving[j].body;
          for (let k = j + 1; k < moving.length; k++) {
            const q = moving[k].body,
              col = contact(b, q);
            if (!col || col.depth < 0.08) continue;
            const { nx, ny } = col;
            const push = (col.depth + 0.06) / (b.inverseMass + q.inverseMass);
            Body.translate(b, { x: nx * push * b.inverseMass, y: ny * push * b.inverseMass });
            Body.translate(q, { x: -nx * push * q.inverseMass, y: -ny * push * q.inverseMass });
          }
          const dx =
            b.bounds.min.x < 5
              ? 5 - b.bounds.min.x
              : b.bounds.max.x > innerWidth - 5
                ? innerWidth - 5 - b.bounds.max.x
                : 0;
          const dy =
            b.bounds.min.y < 5
              ? 5 - b.bounds.min.y
              : b.bounds.max.y > innerHeight - 5
                ? innerHeight - 5 - b.bounds.max.y
                : 0;
          if (dx || dy) {
            Body.translate(b, { x: dx, y: dy });
            Body.setVelocity(b, { x: dx ? 0 : b.velocity.x, y: dy ? 0 : b.velocity.y });
          }
        }
      }
      let penetration = 0,
        escaped = false;
      for (const p of moving) {
        const b = p.body;
        if (
          b.bounds.min.x < 4 ||
          b.bounds.min.y < 4 ||
          b.bounds.max.x > innerWidth - 4 ||
          b.bounds.max.y > innerHeight - 4
        )
          escaped = true;
        for (const q of panels)
          if (q !== p) {
            const collision = contact(b, q.body);
            if (collision) penetration = Math.max(penetration, collision.depth);
          }
      }
      if (escaped || penetration > 0.55) {
        for (const v of saved) {
          Body.setPosition(v.p.body, { x: v.x, y: v.y });
          Body.setAngle(v.p.body, v.a);
          Body.setVelocity(v.p.body, { x: 0, y: 0 });
          Body.setAngularVelocity(v.p.body, 0);
          // Matter's collision resolver keeps a warm-start impulse on each body.
          const body = v.p.body as Matter.Body & { positionImpulse: Matter.Vector };
          body.positionImpulse.x = 0;
          body.positionImpulse.y = 0;
        }
      } else {
        maxPenetration = Math.max(maxPenetration, penetration);
        for (const v of saved)
          maxStep = Math.max(
            maxStep,
            Math.hypot(v.p.body.position.x - v.x, v.p.body.position.y - v.y),
          );
      }
      accumulated -= 1 / 240;
    }
    if (
      moving.some(
        (p, j) =>
          Math.abs(p.body.position.x - before[j][0]) +
            Math.abs(p.body.position.y - before[j][1]) +
            Math.abs(p.body.angle - before[j][2]) >
          0.0001,
      )
    )
      return true;
    return false;
  }

  return {
    step,
    get maxPenetration() {
      return maxPenetration;
    },
    get maxStep() {
      return maxStep;
    },
  };
}
