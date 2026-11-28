import type { Diorama, DioramaKind } from '../simulation/dioramas.ts';
import { modeOf, type Place } from '../weather/forecast.ts';
import { Brush } from '../simulation/materials.ts';
import type { Glyph, Hit, Panel } from './types.ts';

export const brushTools = [
  { id: Brush.rock, label: 'ROCK', icon: '\uE000' },
  { id: Brush.water, label: 'WATER', icon: '\uE001' },
  { id: Brush.snow, label: 'SNOW', icon: '\uE002' },
  { id: Brush.lava, label: 'LAVA', icon: '\uE003' },
  { id: Brush.pickaxe, label: 'PICKAXE', icon: '\uE004' },
  { id: Brush.bolt, label: 'BOLT', icon: '\uE005' },
  { id: Brush.erase, label: 'ERASE', icon: '\uE006' },
];
export function local(p: Panel, x: number, y: number, scale: number) {
  const a = p.body.angle,
    dx = x * scale - p.rect.w / 2,
    dy = y * scale - p.rect.h / 2;
  return {
    x: p.body.position.x + dx * Math.cos(a) - dy * Math.sin(a),
    y: p.body.position.y + dx * Math.sin(a) + dy * Math.cos(a),
  };
}
export function createDrawingCommands(scale: number, mobile: boolean, place: Place) {
  const glyphs: Glyph[] = [],
    hits: Hit[] = [],
    dioramas: Diorama[] = [];
  const atLocal = (p: Panel, x: number, y: number) => local(p, x, y, scale);
  function text(
    p: Panel,
    value: string,
    x: number,
    y: number,
    size = 14,
    weight = 500,
    align: CanvasTextAlign = 'left',
    accent = false,
  ) {
    const at = atLocal(p, x, y);
    glyphs.push({
      owner: p.owner,
      text: value,
      x: at.x,
      y: at.y,
      size: size * scale,
      weight,
      angle: p.body.angle,
      align,
      accent,
      native:
        !['hourly', 'daily'].includes(p.id) &&
        ((!mobile &&
          (size >= 32 ||
            (p.id === 'current' && size >= 18) ||
            (['location', 'wind', 'humidity', 'precip'].includes(p.id) &&
              size >= 18 &&
              value.length <= 18))) ||
          (mobile && size >= 32 && value.length <= 12)),
    });
  }
  function bar(p: Panel, x: number, y: number, w: number, h: number, accent = false) {
    const at = atLocal(p, x + w / 2, y + h / 2);
    glyphs.push({
      owner: p.owner,
      x: at.x,
      y: at.y,
      size: 0,
      weight: 0,
      angle: p.body.angle,
      align: 'center',
      width: w * scale,
      height: h * scale,
      accent,
      native: !mobile && h >= 4,
    });
  }
  function mini(
    p: Panel,
    x: number,
    y: number,
    w: number,
    h: number,
    code: number,
    day = true,
    kind: DioramaKind = 'weather',
    strength = 1,
    direction = 0,
    terrain = 0,
    solar?: { sunX: number; sunY: number; solar?: number },
  ) {
    const at = atLocal(p, x + w / 2, y + h / 2);
    dioramas.push({
      owner: p.owner,
      x: at.x,
      y: at.y,
      w: w * scale,
      h: h * scale,
      angle: p.body.angle,
      mode: modeOf(code),
      day,
      kind,
      strength,
      direction,
      terrain,
      seed: Math.abs(Math.round(place.latitude * 137 + place.longitude * 311)),
      ...solar,
    });
  }
  function button(
    p: Panel,
    id: string,
    label: string,
    x: number,
    y: number,
    w: number,
    h: number,
    active = false,
    fontSize = 13,
  ) {
    const a = atLocal(p, x + w / 2, y + h / 2);
    hits.push({
      id,
      label,
      angle: p.body.angle,
      rect: { x: a.x - (w * scale) / 2, y: a.y - (h * scale) / 2, w: w * scale, h: h * scale },
    });
    const tool = id.startsWith('brush:');
    if (tool) {
      const pict = brushTools.find((tool) => tool.id === Number(id.slice(6)))?.icon ?? '';
      const size = mobile ? 12 : 17;
      text(p, pict, x + w / 2, y + h * 0.28, size, 700, 'center', active);
      text(p, label, x + w / 2, y + h * 0.72, mobile ? 10 : 12, 650, 'center', active);
      if (active) bar(p, x + w * 0.22, y + h - 2, w * 0.56, 2, true);
      if (x > 10) bar(p, x, y + 5, 0.8, h - 10, false);
    } else {
      if (active) bar(p, x + w * 0.24, y + h - 4, w * 0.52, 1.4, true);
      text(
        p,
        label,
        x + w / 2,
        y + h / 2,
        Math.min(fontSize, (w - 12) / Math.max(1, label.length) / 0.78),
        650,
        'center',
        active || id.startsWith('page:'),
      );
    }
  }
  function target(p: Panel, id: string, x: number, y: number, w: number, h: number) {
    const a = atLocal(p, x + w / 2, y + h / 2);
    hits.push({
      id,
      label: '',
      angle: p.body.angle,
      rect: { x: a.x - (w * scale) / 2, y: a.y - (h * scale) / 2, w: w * scale, h: h * scale },
    });
  }
  return { glyphs, hits, dioramas, text, bar, mini, button, target };
}
