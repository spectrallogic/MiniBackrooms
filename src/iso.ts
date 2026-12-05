import { TILE } from './world';

/** 2:1 isometric. Screen up is northwest. WASD follows the screen, not the compass. */
export const ISO_W = 32;
export const ISO_H = 16;

export const WALK_SPEED = 78;
export const SPRINT_SPEED = 116;

/**
 * Near the Heap and through the middle rings, nothing is as fast as a walk.
 * Far out, the cap comes off and some things are faster than a sprint.
 */
export function pacedSpeed(base: number, ring: number): number {
  if (ring >= 9) return base;
  return Math.min(base, WALK_SPEED - 12);
}

export function worldToScreen(x: number, y: number): { sx: number; sy: number } {
  const wx = x / TILE;
  const wy = y / TILE;
  return { sx: (wx - wy) * (ISO_W / 2), sy: (wx + wy) * (ISO_H / 2) };
}

export function screenToWorldDir(screenX: number, screenY: number): { x: number; y: number } {
  const x = screenX + screenY;
  const y = screenY - screenX;
  const len = Math.hypot(x, y) || 1;
  return { x: x / len, y: y / len };
}

export function screenToWorld(sx: number, sy: number): { x: number; y: number } {
  const wx = (sx / (ISO_W / 2) + sy / (ISO_H / 2)) / 2;
  const wy = (sy / (ISO_H / 2) - sx / (ISO_W / 2)) / 2;
  return { x: wx * TILE, y: wy * TILE };
}

export function lineOfSight(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  blocked: (tx: number, ty: number) => boolean,
): boolean {
  let tx = Math.floor(x0 / TILE);
  let ty = Math.floor(y0 / TILE);
  const gx = Math.floor(x1 / TILE);
  const gy = Math.floor(y1 / TILE);
  const dx = Math.abs(gx - tx);
  const dy = Math.abs(gy - ty);
  const sx = tx < gx ? 1 : -1;
  const sy = ty < gy ? 1 : -1;
  let err = dx - dy;
  let guard = 0;
  while (guard++ < 48) {
    if (!(tx === Math.floor(x0 / TILE) && ty === Math.floor(y0 / TILE)) && !(tx === gx && ty === gy) && blocked(tx, ty)) {
      return false;
    }
    if (tx === gx && ty === gy) return true;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      tx += sx;
    }
    if (e2 < dx) {
      err += dx;
      ty += sy;
    }
  }
  return true;
}

const N4: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/** Short A* on the tile grid. Empty when the goal is walled in or too far. */
export function findPath(
  sx: number,
  sy: number,
  gx: number,
  gy: number,
  walk: (x: number, y: number) => boolean,
  limit = 320,
): { x: number; y: number }[] {
  if (sx === gx && sy === gy) return [];
  const key = (x: number, y: number) => `${x},${y}`;
  const open: { x: number; y: number; g: number; f: number }[] = [
    { x: sx, y: sy, g: 0, f: Math.abs(gx - sx) + Math.abs(gy - sy) },
  ];
  const came = new Map<string, string>();
  const best = new Map<string, number>([[key(sx, sy), 0]]);
  let steps = 0;
  while (open.length && steps < limit) {
    steps++;
    let bi = 0;
    for (let i = 1; i < open.length; i++) if ((open[i]?.f ?? 0) < (open[bi]?.f ?? 0)) bi = i;
    const cur = open.splice(bi, 1)[0];
    if (!cur) break;
    if (cur.x === gx && cur.y === gy) {
      const path: { x: number; y: number }[] = [];
      let k = key(gx, gy);
      while (came.has(k)) {
        const [xs, ys] = k.split(',');
        path.push({ x: Number(xs), y: Number(ys) });
        k = came.get(k) ?? '';
      }
      path.reverse();
      return path;
    }
    for (const [dx, dy] of N4) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (!walk(nx, ny) && !(nx === gx && ny === gy)) continue;
      const g = cur.g + 1;
      const k = key(nx, ny);
      if (g >= (best.get(k) ?? 1e9)) continue;
      best.set(k, g);
      came.set(k, key(cur.x, cur.y));
      open.push({ x: nx, y: ny, g, f: g + Math.abs(gx - nx) + Math.abs(gy - ny) });
    }
  }
  return [];
}
