import { mix } from './rng';
import type { ItemId } from './items';

/**
 * Infinite backrooms.
 *
 * Every chunk is a room with a 3-tile highway to the middle of each edge.
 * Those highways line up with the next chunk, so the main network is a
 * 4-connected lattice: you can always keep walking, and every main tile
 * has at least two ways out. Dead ends are explicit pocket rooms with one door.
 * Far from the village, some interior pillars creak and sink. They are never
 * the highway, so the lattice stays open while they are up.
 */
export const TILE = 16;
export const CHUNK = 24;

export const Tile = {
  Wall: 0,
  Floor: 1,
  Damp: 2,
  Light: 3,
  Living: 4,
  Furniture: 5,
  Kitchen: 6,
  Bed: 7,
  Tent: 8,
  Fence: 9,
  Sign: 10,
  Debris: 11,
  Gate: 12,
} as const;

export type TileId = (typeof Tile)[keyof typeof Tile];

export interface Pickup {
  id: string;
  item: ItemId;
  n: number;
  wx: number;
  wy: number;
}

export interface Chunk {
  cx: number;
  cy: number;
  tiles: Uint8Array;
  pocket: Uint8Array;
  pickups: Pickup[];
}

export type Mood = 'village' | 'yellow' | 'damp' | 'red' | 'office' | 'dark';

export function chunkOfTile(t: number): number {
  return Math.floor(t / CHUNK);
}

export function localOfTile(t: number): number {
  const c = Math.floor(t / CHUNK);
  return t - c * CHUNK;
}

export function isVillageChunk(cx: number, cy: number): boolean {
  return cx >= -1 && cx <= 1 && cy >= -1 && cy <= 1;
}

export function isVillageTile(tx: number, ty: number): boolean {
  return isVillageChunk(chunkOfTile(tx), chunkOfTile(ty));
}

/** Chebyshev rings outside the 3x3 village. 0 means home. */
export function ringOf(cx: number, cy: number): number {
  if (isVillageChunk(cx, cy)) return 0;
  return Math.max(Math.abs(cx) - 1, Math.abs(cy) - 1);
}

export function isHighway(lx: number, ly: number): boolean {
  return (lx >= 10 && lx <= 14) || (ly >= 10 && ly <= 14);
}

export function isPortalLocal(lx: number, ly: number): boolean {
  const portal = (v: number) => v === 11 || v === 12 || v === 13;
  if (lx === 0 && portal(ly)) return true;
  if (lx === CHUNK - 1 && portal(ly)) return true;
  if (ly === 0 && portal(lx)) return true;
  if (ly === CHUNK - 1 && portal(lx)) return true;
  return false;
}

export function wantsPocket(cx: number, cy: number): boolean {
  if (isVillageChunk(cx, cy)) return false;
  return mix(cx, cy, 4) % 5 === 0;
}

export function chunkMood(cx: number, cy: number): Mood {
  if (isVillageChunk(cx, cy)) return 'village';
  const ring = ringOf(cx, cy);
  if (ring >= 8 && mix(cx, cy, 6) % 17 === 0) return 'red';
  if (ring >= 5 && mix(cx, cy, 7) % 13 === 0) return 'office';
  if (ring >= 9 && mix(cx, cy, 9) % 5 === 0) return 'dark';
  if (mix(cx, cy, 8) % 4 === 0) return 'damp';
  return 'yellow';
}

export function moodName(cx: number, cy: number): string {
  const mood = chunkMood(cx, cy);
  if (mood === 'village') return 'THE HEAP';
  if (mood === 'red') return 'RED STATIC';
  if (mood === 'office') return 'QUIET OFFICE';
  if (mood === 'damp') return 'DAMP HALL';
  if (mood === 'dark') return 'DEAD LAMPS';
  const n = mix(cx, cy, 2) % 4;
  return ['YELLOW HALL', 'BUZZING ROOM', 'LONG CARPET', 'STAINED ROOM'][n] ?? 'YELLOW HALL';
}

const SINK_CYCLE = 180;

export function livingState(tx: number, ty: number, timeSec: number): { phase: 'up' | 'creak' | 'down'; drop: number } {
  const phase0 = mix(tx, ty, 21) % SINK_CYCLE;
  const age = ((timeSec % SINK_CYCLE) + SINK_CYCLE) % SINK_CYCLE;
  const shifted = (age - phase0 + SINK_CYCLE) % SINK_CYCLE;
  if (shifted >= 100 && shifted < 104) return { phase: 'creak', drop: (shifted - 100) / 4 };
  if (shifted >= 104 && shifted < 150) return { phase: 'down', drop: 1 };
  if (shifted >= 150 && shifted < 154) return { phase: 'up', drop: 1 - (shifted - 150) / 4 };
  return { phase: 'up', drop: 0 };
}

export function tileWalkable(t: number): boolean {
  return t !== Tile.Wall && t !== Tile.Living && t !== Tile.Furniture && t !== Tile.Kitchen && t !== Tile.Fence && t !== Tile.Sign;
}

const cache = new Map<string, Chunk>();

export function getChunk(cx: number, cy: number): Chunk {
  const key = `${cx},${cy}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const chunk = generateChunk(cx, cy);
  cache.set(key, chunk);
  if (cache.size > 420) {
    const first = cache.keys().next().value;
    if (first !== undefined) cache.delete(first);
  }
  return chunk;
}

export function tileAt(tx: number, ty: number): number {
  const chunk = getChunk(chunkOfTile(tx), chunkOfTile(ty));
  return chunk.tiles[localOfTile(ty) * CHUNK + localOfTile(tx)] ?? Tile.Wall;
}

export function structuralWalk(tx: number, ty: number): boolean {
  return tileWalkable(tileAt(tx, ty));
}

export function solidAt(tx: number, ty: number, timeSec: number): boolean {
  if (!Number.isFinite(tx) || !Number.isFinite(ty)) return true;
  const t = tileAt(tx, ty);
  if (t === Tile.Living) return livingState(tx, ty, timeSec).phase !== 'down';
  return !tileWalkable(t);
}

export function blocksMonster(tx: number, ty: number, timeSec: number): boolean {
  if (isVillageTile(tx, ty)) return true;
  return solidAt(tx, ty, timeSec);
}

export function blockedBox(x: number, y: number, w: number, h: number, timeSec: number, monster = false): boolean {
  const x0 = Math.floor(x / TILE);
  const y0 = Math.floor(y / TILE);
  const x1 = Math.floor((x + w - 0.001) / TILE);
  const y1 = Math.floor((y + h - 0.001) / TILE);
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      if (monster ? blocksMonster(tx, ty, timeSec) : solidAt(tx, ty, timeSec)) return true;
    }
  }
  return false;
}

export function moveBody(
  x: number,
  y: number,
  w: number,
  h: number,
  dx: number,
  dy: number,
  timeSec: number,
  monster = false,
): { x: number; y: number } {
  if (!blockedBox(x + dx, y + dy, w, h, timeSec, monster)) return { x: x + dx, y: y + dy };
  if (!blockedBox(x + dx, y, w, h, timeSec, monster)) return { x: x + dx, y };
  if (!blockedBox(x, y + dy, w, h, timeSec, monster)) return { x, y: y + dy };
  return { x, y };
}

export const SPAWN_TX = 12;
export const SPAWN_TY = 12;
export const SPAWN = { x: SPAWN_TX * TILE + TILE / 2, y: SPAWN_TY * TILE + TILE / 2 };

export interface Portal {
  wx: number;
  wy: number;
  ix: number;
  iy: number;
}

export function outerPortals(): Portal[] {
  const out: Portal[] = [];
  for (const cy of [-1, 0, 1]) {
    const wy = cy * CHUNK + 12;
    out.push({ wx: -24, wy, ix: -23, iy: wy });
    out.push({ wx: 47, wy, ix: 46, iy: wy });
  }
  for (const cx of [-1, 0, 1]) {
    const wx = cx * CHUNK + 12;
    out.push({ wx, wy: -24, ix: wx, iy: -23 });
    out.push({ wx, wy: 47, ix: wx, iy: 46 });
  }
  return out;
}

const GUARD_NAMES = [
  'GATE MIA',
  'GATE OTTO',
  'GATE NIA',
  'GATE SOL',
  'GATE BEN',
  'GATE RUE',
  'GATE CAL',
  'GATE INEZ',
  'GATE JO',
  'GATE PAM',
  'GATE LEV',
  'GATE ADA',
];

export interface NpcSpot {
  name: string;
  wx: number;
  wy: number;
  kind: 'merchant' | 'guard';
}

export const MERCHANT: NpcSpot = { name: 'CAROL THE CLERK', wx: 21, wy: 18, kind: 'merchant' };

export const MERCHANT_LINES = [
  'TICKETS, DEAR. THE HALLS ARE FULL OF THEM.',
  'I DO NOT SLEEP. THE BEDS ARE FOR YOU.',
  'IF IT GRINS, DO NOT GRIN BACK.',
  'A TENT IS CHEAPER THAN A FUNERAL.',
  'THE KITCHENS DO NOT RUN OUT. I WOULD KNOW.',
  'FAR ENOUGH, THE WALLS GET TIRED AND SIT DOWN.',
];

export function guardSpots(): NpcSpot[] {
  return outerPortals().map((p, i) => ({
    name: GUARD_NAMES[i] ?? 'GATE',
    wx: p.ix,
    wy: p.iy,
    kind: 'guard' as const,
  }));
}

export function nearestFloor(tx: number, ty: number, timeSec: number): { tx: number; ty: number } {
  if (!solidAt(tx, ty, timeSec)) return { tx, ty };
  for (let rad = 1; rad < 14; rad++) {
    for (let y = -rad; y <= rad; y++) {
      for (let x = -rad; x <= rad; x++) {
        if (Math.max(Math.abs(x), Math.abs(y)) !== rad) continue;
        if (!solidAt(tx + x, ty + y, timeSec)) return { tx: tx + x, ty: ty + y };
      }
    }
  }
  return { tx: SPAWN_TX, ty: SPAWN_TY };
}

const PORTAL_LINE = new Set([-13, -12, -11, 11, 12, 13, 35, 36, 37]);

function isOuterPortal(wx: number, wy: number): boolean {
  if ((wx === -24 || wx === 47) && PORTAL_LINE.has(wy)) return true;
  if ((wy === -24 || wy === 47) && PORTAL_LINE.has(wx)) return true;
  return false;
}

function isSacred(wx: number, wy: number): boolean {
  if (wx >= 11 && wx <= 13) return true;
  if (wy >= 11 && wy <= 13) return true;
  if (wx === -23 || wx === 46 || wy === -23 || wy === 46) return true;
  return false;
}

function inRect(x: number, y: number, x0: number, y0: number, x1: number, y1: number): boolean {
  return x >= x0 && x <= x1 && y >= y0 && y <= y1;
}

function onEdge(x: number, y: number, x0: number, y0: number, x1: number, y1: number): boolean {
  return x === x0 || x === x1 || y === y0 || y === y1;
}

function kitchenHere(wx: number, wy: number): boolean {
  if (inRect(wx, wy, -18, 16, -10, 24) && onEdge(wx, wy, -18, 16, -10, 24)) {
    if (wx === -10 && wy >= 19 && wy <= 21) return false;
    return true;
  }
  if (inRect(wx, wy, 26, 18, 36, 28) && onEdge(wx, wy, 26, 18, 36, 28)) {
    if (wx === 26 && wy >= 22 && wy <= 24) return false;
    return true;
  }
  return false;
}

const BLOBS: [number, number, number, number][] = [
  [18, -8, 2, 2],
  [22, -4, 2, 2],
  [26, 0, 3, 2],
  [18, 2, 2, 2],
  [30, -10, 2, 2],
  [24, 4, 2, 2],
  [16, -14, 2, 3],
  [28, -16, 2, 2],
  [32, -6, 2, 2],
  [16, 15, 3, 1],
  [18, 17, 2, 1],
  [-20, 18, 2, 2],
  [-8, -14, 2, 2],
  [38, 8, 2, 2],
  [30, 32, 2, 2],
  [-16, 28, 2, 2],
];

const TENTS: [number, number][] = [
  [4, 0],
  [8, -2],
  [-6, 2],
  [20, 30],
  [-12, 26],
];

const SIGNS: [number, number][] = [
  [-22, 9],
  [-22, 15],
  [45, 9],
  [45, 15],
  [9, -22],
  [15, -22],
  [9, 45],
  [15, 45],
];

function villageFeature(wx: number, wy: number): number | null {
  if (kitchenHere(wx, wy)) return Tile.Kitchen;
  if ((wy === 30 && wx >= -6 && wx <= 8 && (wx + 6) % 2 === 0) || (wy === 32 && wx >= -4 && wx <= 10 && (wx + 4) % 2 === 0)) {
    return Tile.Bed;
  }
  for (const [x, y] of TENTS) if (wx === x && wy === y) return Tile.Tent;
  for (const [x, y] of SIGNS) if (wx === x && wy === y) return Tile.Sign;
  if (wy === 20 && wx >= -10 && wx <= -2 && wx % 2 === 0) return Tile.Fence;
  if (wy === 8 && wx >= 16 && wx <= 24 && wx % 2 === 0) return Tile.Fence;
  if (wy === -6 && wx >= -16 && wx <= -8 && (wx + 16) % 2 === 0) return Tile.Fence;
  for (const [x, y, w, h] of BLOBS) {
    if (inRect(wx, wy, x, y, x + w - 1, y + h - 1)) return Tile.Furniture;
  }
  return null;
}

export function villageTile(wx: number, wy: number): number {
  const onOuter = wx === -24 || wx === 47 || wy === -24 || wy === 47;
  if (onOuter) return isOuterPortal(wx, wy) ? Tile.Gate : Tile.Wall;
  if (isSacred(wx, wy)) {
    if (wx === 12 && wy === 12) return Tile.Light;
    if ((wx === 12 && mod(wy, 12) === 0) || (wy === 12 && mod(wx, 12) === 0)) return Tile.Light;
    if (mix(wx, wy, 3) % 6 === 0) return Tile.Damp;
    return Tile.Floor;
  }
  const feature = villageFeature(wx, wy);
  if (feature !== null) return feature;
  if (wx >= 16 && wx <= 34 && wy >= -18 && wy <= 8 && mix(wx, wy, 4) % 2 === 0) return Tile.Debris;
  if (mix(wx, wy, 5) % 7 === 0) return Tile.Debris;
  if (mix(wx, wy, 3) % 5 === 0) return Tile.Damp;
  if (mix(wx, wy, 11) % 18 === 0) return Tile.Light;
  return Tile.Floor;
}

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

const VILLAGE_PICKUPS: Pickup[] = [
  { id: 'v-ticket-1', item: 'ticket', n: 1, wx: 19, wy: -2 },
  { id: 'v-ticket-2', item: 'ticket', n: 1, wx: -4, wy: 20 },
  { id: 'v-battery', item: 'battery', n: 1, wx: 23, wy: 6 },
];

type Corner = 'nw' | 'ne' | 'sw' | 'se';

function cornerBox(corner: Corner, w: number, h: number): { x0: number; y0: number; x1: number; y1: number } {
  if (corner === 'nw') return { x0: 3, y0: 3, x1: Math.min(9, 2 + w), y1: Math.min(9, 2 + h) };
  if (corner === 'ne') return { x0: Math.max(15, 21 - w), y0: 3, x1: 20, y1: Math.min(9, 2 + h) };
  if (corner === 'sw') return { x0: 3, y0: Math.max(15, 21 - h), x1: Math.min(9, 2 + w), y1: 20 };
  return { x0: Math.max(15, 21 - w), y0: Math.max(15, 21 - h), x1: 20, y1: 20 };
}

const OPEN_CENTER: Record<Corner, [number, number]> = {
  nw: [6, 6],
  ne: [17, 6],
  sw: [6, 17],
  se: [17, 17],
};

function carveNwPocket(tiles: Uint8Array, pocket: Uint8Array) {
  for (let y = 3; y <= 8; y++) {
    for (let x = 3; x <= 8; x++) tiles[y * CHUNK + x] = Tile.Wall;
  }
  for (let y = 4; y <= 7; y++) {
    for (let x = 4; x <= 7; x++) {
      tiles[y * CHUNK + x] = Tile.Floor;
      pocket[y * CHUNK + x] = 1;
    }
  }
  tiles[8 * CHUNK + 6] = Tile.Floor;
  pocket[8 * CHUNK + 6] = 1;
}

function island(tiles: Uint8Array, pocket: Uint8Array, lx: number, ly: number): boolean {
  if (isHighway(lx, ly)) return false;
  const self = tiles[ly * CHUNK + lx] ?? Tile.Wall;
  if (self !== Tile.Floor && self !== Tile.Damp && self !== Tile.Debris) return false;
  if (pocket[ly * CHUNK + lx]) return false;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = lx + dx;
      const ny = ly + dy;
      if (nx < 1 || ny < 1 || nx >= CHUNK - 1 || ny >= CHUNK - 1) return false;
      const t = tiles[ny * CHUNK + nx] ?? Tile.Wall;
      if (pocket[ny * CHUNK + nx] || !tileWalkable(t)) return false;
    }
  }
  return true;
}

export function lootFor(wx: number, wy: number, ring: number): { item: ItemId; n: number } | null {
  if (mix(wx, wy, 15) % 640 !== 11) return null;
  const roll = mix(wx, wy, 16) % 100;
  let item: ItemId = 'cloth';
  if (ring >= 11 && roll < 4) item = 'plates';
  else if (ring >= 10 && roll < 7) item = 'rifle';
  else if (ring >= 10 && roll < 10) item = 'charm';
  else if (ring >= 9 && roll < 14) item = 'helm';
  else if (ring >= 8 && roll < 18) item = 'shotgun';
  else if (ring >= 8 && roll < 22) item = 'jacket';
  else if (ring >= 6 && roll < 28) item = 'pistol';
  else if (ring >= 6 && roll < 34) item = 'vest';
  else if (ring >= 5 && roll < 40) item = roll % 2 === 0 ? 'pistol_ammo' : 'shell';
  else if (ring >= 4 && roll < 46) item = 'pipe';
  else if (ring >= 3 && roll < 52) item = 'pads';
  else if (ring >= 2 && roll < 58) item = 'knife';
  else if (ring >= 2 && roll < 64) item = 'cap';
  else if (ring >= 7 && roll < 70) item = 'rifle_ammo';
  else if (ring >= 6 && roll < 74) item = 'battery';
  else if (ring >= 3 && roll < 80) item = 'ticket';
  else if (roll < 86) item = 'tape';
  else if (roll < 92) item = 'metal';
  else if (roll < 96) item = ['ration', 'almond', 'moldy'][mix(wx, wy, 18) % 3] as ItemId;
  else item = roll % 2 === 0 ? 'cloth' : 'wood';
  const single = item === 'ticket' || item === 'battery' || item === 'charm' || ITEMS_SINGLE.has(item);
  const n = single ? 1 : 1 + (mix(wx, wy, 17) % 2);
  if (item === 'pistol_ammo' || item === 'shell' || item === 'rifle_ammo') return { item, n: 2 + (mix(wx, wy, 19) % 3) };
  return { item, n };
}

const ITEMS_SINGLE = new Set<ItemId>(['knife', 'pipe', 'pistol', 'shotgun', 'rifle', 'cap', 'vest', 'pads', 'helm', 'jacket', 'plates', 'spear']);

export function generateChunk(cx: number, cy: number): Chunk {
  const tiles = new Uint8Array(CHUNK * CHUNK);
  const pocket = new Uint8Array(CHUNK * CHUNK);
  const pickups: Pickup[] = [];
  if (isVillageChunk(cx, cy)) {
    for (let ly = 0; ly < CHUNK; ly++) {
      for (let lx = 0; lx < CHUNK; lx++) {
        tiles[ly * CHUNK + lx] = villageTile(cx * CHUNK + lx, cy * CHUNK + ly);
      }
    }
    for (const p of VILLAGE_PICKUPS) {
      if (chunkOfTile(p.wx) === cx && chunkOfTile(p.wy) === cy && tileWalkable(tiles[localOfTile(p.wy) * CHUNK + localOfTile(p.wx)] ?? Tile.Wall)) {
        pickups.push(p);
      }
    }
    return { cx, cy, tiles, pocket, pickups };
  }

  tiles.fill(Tile.Wall);
  for (let ly = 3; ly <= 20; ly++) {
    for (let lx = 3; lx <= 20; lx++) tiles[ly * CHUNK + lx] = Tile.Floor;
  }
  for (const p of [11, 12, 13]) {
    for (let i = 0; i < 3; i++) {
      tiles[p * CHUNK + i] = Tile.Floor;
      tiles[p * CHUNK + (CHUNK - 1 - i)] = Tile.Floor;
      tiles[i * CHUNK + p] = Tile.Floor;
      tiles[(CHUNK - 1 - i) * CHUNK + p] = Tile.Floor;
    }
  }

  const ring = ringOf(cx, cy);
  const corners: Corner[] = ['nw', 'ne', 'sw', 'se'];
  let openI = mix(cx, cy, 50) % 4;
  const pocketOn = wantsPocket(cx, cy);
  if (pocketOn && corners[openI] === 'nw') openI = (openI + 1) % 4;
  const open = corners[openI] ?? 'ne';
  for (let i = 0; i < 4; i++) {
    const corner = corners[i] ?? 'nw';
    if (corner === open) continue;
    if (corner === 'nw' && pocketOn) {
      carveNwPocket(tiles, pocket);
      continue;
    }
    const w = 3 + (mix(cx, cy, 60 + i) % 4);
    const h = 3 + (mix(cx, cy, 70 + i) % 4);
    const box = cornerBox(corner, w, h);
    for (let y = box.y0; y <= box.y1; y++) {
      for (let x = box.x0; x <= box.x1; x++) {
        if (!isHighway(x, y)) tiles[y * CHUNK + x] = Tile.Wall;
      }
    }
  }

  if (ring >= 4) {
    const center = OPEN_CENTER[open];
    const lx = center[0];
    const ly = center[1];
    const i = ly * CHUNK + lx;
    if (!isHighway(lx, ly) && tiles[i] === Tile.Floor && !pocket[i]) tiles[i] = Tile.Living;
  }
  if (ring >= 5) {
    for (let ly = 1; ly < CHUNK - 1; ly++) {
      for (let lx = 1; lx < CHUNK - 1; lx++) {
        if ((lx + ly) % 5 !== 0) continue;
        if (mix(cx * CHUNK + lx, cy * CHUNK + ly, 8) % 7 !== 0) continue;
        if (!island(tiles, pocket, lx, ly)) continue;
        tiles[ly * CHUNK + lx] = Tile.Living;
      }
    }
  }
  for (let ly = 1; ly < CHUNK - 1; ly++) {
    for (let lx = 1; lx < CHUNK - 1; lx++) {
      if (mix(cx * CHUNK + lx, cy * CHUNK + ly, 12) % 41 !== 0) continue;
      if (!island(tiles, pocket, lx, ly)) continue;
      tiles[ly * CHUNK + lx] = Tile.Furniture;
    }
  }
  for (let ly = 0; ly < CHUNK; ly++) {
    for (let lx = 0; lx < CHUNK; lx++) {
      const i = ly * CHUNK + lx;
      if (tiles[i] !== Tile.Floor) continue;
      const wx = cx * CHUNK + lx;
      const wy = cy * CHUNK + ly;
      if (mix(wx, wy, 3) % 9 === 0) tiles[i] = Tile.Damp;
      else if (mix(wx, wy, 5) % 31 === 0) tiles[i] = Tile.Debris;
    }
  }
  const mood = chunkMood(cx, cy);
  if (mood !== 'dark') {
    const lamps: [number, number][] = [[12, 12]];
    if (mix(cx, cy, 9) % 5 === 0) lamps.push([12, 18]);
    for (const [lx, ly] of lamps) {
      const i = ly * CHUNK + lx;
      const t = tiles[i];
      if (t === Tile.Floor || t === Tile.Damp || t === Tile.Debris) tiles[i] = Tile.Light;
    }
  }
  for (let ly = 0; ly < CHUNK; ly++) {
    for (let lx = 0; lx < CHUNK; lx++) {
      const t = tiles[ly * CHUNK + lx] ?? Tile.Wall;
      if (!tileWalkable(t)) continue;
      const wx = cx * CHUNK + lx;
      const wy = cy * CHUNK + ly;
      const loot = lootFor(wx, wy, ring);
      if (!loot) continue;
      pickups.push({ id: `${wx},${wy}`, item: loot.item, n: loot.n, wx, wy });
    }
  }
  return { cx, cy, tiles, pocket, pickups };
}

export function chunkHash(chunk: Chunk): number {
  let h = 2166136261;
  for (let i = 0; i < chunk.tiles.length; i++) {
    h = Math.imul(h ^ (chunk.tiles[i] ?? 0) ^ ((chunk.pocket[i] ?? 0) << 3), 16777619);
  }
  return h >>> 0;
}
