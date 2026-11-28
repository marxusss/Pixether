import type Matter from 'matter-js';
export type Rect = { x: number; y: number; w: number; h: number };
export type Glyph = {
  text?: string;
  x: number;
  y: number;
  size: number;
  weight: number;
  angle: number;
  align: CanvasTextAlign;
  width?: number;
  height?: number;
  accent?: boolean;
  native?: boolean;
};
export type Panel = {
  id: string;
  rect: Rect;
  tone: number;
  body: Matter.Body;
  movable: boolean;
  outline: { x: number; y: number }[];
  chips: { x: number; y: number; r: number; a: number }[];
};
export type Hit = { id: string; rect: Rect; label: string; angle?: number };
