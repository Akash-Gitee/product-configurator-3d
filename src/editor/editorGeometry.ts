import type { DesignObject } from '../types/configuration';

export interface Point {
  x: number;
  y: number;
}

/** Converts a pointer event position to logical design coordinates (independent of display size). */
export function screenToLogical(clientX: number, clientY: number, rect: DOMRect, designWidth: number, designHeight: number): Point {
  return {
    x: ((clientX - rect.left) / rect.width) * designWidth,
    y: ((clientY - rect.top) / rect.height) * designHeight,
  };
}

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Point in the object's local (un-rotated, scaled) frame, origin at the object centre. */
export function toLocal(o: DesignObject, p: Point): Point {
  const dx = p.x - o.positionX;
  const dy = p.y - o.positionY;
  const a = -rad(o.rotation);
  return { x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a) };
}

export function toWorld(o: DesignObject, local: Point): Point {
  const a = rad(o.rotation);
  return {
    x: o.positionX + local.x * Math.cos(a) - local.y * Math.sin(a),
    y: o.positionY + local.x * Math.sin(a) + local.y * Math.cos(a),
  };
}

export function hitObject(o: DesignObject, p: Point, tolerance = 0): boolean {
  const l = toLocal(o, p);
  return Math.abs(l.x) <= (o.width * o.scale * (o.scaleX ?? 1)) / 2 + tolerance && Math.abs(l.y) <= (o.height * o.scale * (o.scaleY ?? 1)) / 2 + tolerance;
}

export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rotate';

export function handlePositions(o: DesignObject, rotateOffset: number): Record<Handle, Point> {
  const hw = (o.width * o.scale * (o.scaleX ?? 1)) / 2;
  const hh = (o.height * o.scale * (o.scaleY ?? 1)) / 2;
  return {
    nw: toWorld(o, { x: -hw, y: -hh }),
    n: toWorld(o, { x: 0, y: -hh }),
    ne: toWorld(o, { x: hw, y: -hh }),
    e: toWorld(o, { x: hw, y: 0 }),
    se: toWorld(o, { x: hw, y: hh }),
    s: toWorld(o, { x: 0, y: hh }),
    sw: toWorld(o, { x: -hw, y: hh }),
    w: toWorld(o, { x: -hw, y: 0 }),
    rotate: toWorld(o, { x: 0, y: -hh - rotateOffset }),
  };
}

export function hitHandle(o: DesignObject, p: Point, handleRadius: number, rotateOffset: number): Handle | null {
  const hs = handlePositions(o, rotateOffset);
  for (const k of ['rotate', 'nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as Handle[]) {
    if (Math.hypot(hs[k].x - p.x, hs[k].y - p.y) <= handleRadius * 1.6) return k;
  }
  return null;
}

/** Normalises an angle to (-180, 180] and snaps to 15° steps when requested or near right angles. */
export function normaliseRotation(deg: number, snap: boolean): number {
  let a = ((((deg + 180) % 360) + 360) % 360) - 180;
  if (snap) a = Math.round(a / 15) * 15;
  else {
    const nearest = Math.round(a / 90) * 90;
    if (Math.abs(a - nearest) < 3) a = nearest;
  }
  return a === -180 ? 180 : Math.round(a * 10) / 10;
}

export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Pick a readable default text colour for a background. */
export function contrastColor(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#111111' : '#ffffff';
}
