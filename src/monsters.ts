import { findPath, lineOfSight, pacedSpeed, WALK_SPEED } from './iso';
import type { Look } from './types';
import { TILE } from './world';

export type Behavior =
  | 'chase'
  | 'fleeLight'
  | 'slowLight'
  | 'ambush'
  | 'bump'
  | 'runChase'
  | 'dash'
  | 'orbit'
  | 'aura'
  | 'steal'
  | 'mirror'
  | 'statue'
  | 'trap'
  | 'sessile'
  | 'blink'
  | 'lure'
  | 'nun'
  | 'swarm'
  | 'echo';

export interface MonsterDef {
  id: number;
  name: string;
  behavior: Behavior;
  draw: string;
  color: string;
  hp: number;
  speed: number;
  damage: number;
  sanity: number;
  minRing: number;
  weight: number;
  aggro: number;
  radius: number;
  tell: string;
  attractFire?: boolean;
  bonus?: 'battery';
}

export const MONSTERS: MonsterDef[] = [
  { id: 0, name: 'SMILER', behavior: 'fleeLight', draw: 'eyes', color: '#f4f0c8', hp: 16, speed: 72, damage: 6, sanity: 8, minRing: 2, weight: 8, aggro: 8, radius: 11, tell: 'A GRIN IN THE DARK. LIGHT MAKES IT LEAVE.' },
  { id: 1, name: 'HOUND', behavior: 'chase', draw: 'dog', color: '#6a5340', hp: 18, speed: 112, damage: 8, sanity: 0, minRing: 1, weight: 10, aggro: 9, radius: 12, tell: 'IT RUNS YOU DOWN. CAMPFIRES MAKE IT BRAVER.', attractFire: true },
  { id: 2, name: 'SKIN-STEALER', behavior: 'ambush', draw: 'person', color: '#e0b090', hp: 28, speed: 92, damage: 12, sanity: 4, minRing: 3, weight: 6, aggro: 7, radius: 12, tell: 'STANDS LIKE A PERSON. THEN IT IS NOT.' },
  { id: 3, name: 'FACELING', behavior: 'bump', draw: 'person', color: '#d8c2a4', hp: 20, speed: 48, damage: 7, sanity: 2, minRing: 1, weight: 8, aggro: 6, radius: 11, tell: 'NO EYES. IT ONLY HATES BEING TOUCHED.' },
  { id: 4, name: 'PARTYGOER', behavior: 'runChase', draw: 'party', color: '#e23b6a', hp: 22, speed: 102, damage: 8, sanity: 3, minRing: 4, weight: 6, aggro: 8, radius: 12, tell: 'IF YOU RUN, IT WANTS TO PLAY.' },
  { id: 5, name: 'WRETCH', behavior: 'chase', draw: 'person', color: '#8a7a62', hp: 24, speed: 54, damage: 9, sanity: 3, minRing: 2, weight: 8, aggro: 7, radius: 12, tell: 'A PERSON WHO STAYED TOO LONG.' },
  { id: 6, name: 'DEATHMOTH', behavior: 'orbit', draw: 'moth', color: '#c8b86a', hp: 12, speed: 84, damage: 4, sanity: 5, minRing: 2, weight: 7, aggro: 8, radius: 10, tell: 'ORBITS LAMPS AND NIBBLES.' },
  { id: 7, name: 'CLUMP', behavior: 'chase', draw: 'blob', color: '#7a5a68', hp: 64, speed: 30, damage: 14, sanity: 2, minRing: 5, weight: 4, aggro: 6, radius: 16, tell: 'TOO MANY LIMBS. VERY PATIENT.' },
  { id: 8, name: 'DULLARD', behavior: 'chase', draw: 'blob', color: '#a09060', hp: 30, speed: 24, damage: 6, sanity: 1, minRing: 1, weight: 7, aggro: 6, radius: 14, tell: 'SLOW, WIDE, AND ALWAYS IN THE HALL.' },
  { id: 9, name: 'HOWLER', behavior: 'dash', draw: 'howl', color: '#c07050', hp: 26, speed: 42, damage: 16, sanity: 2, minRing: 3, weight: 6, aggro: 8, radius: 12, tell: 'IT SCREAMS, THEN IT CROSSES THE ROOM.' },
  { id: 10, name: 'LURKER', behavior: 'ambush', draw: 'eyes', color: '#88a0c0', hp: 18, speed: 88, damage: 10, sanity: 4, minRing: 2, weight: 6, aggro: 6, radius: 11, tell: 'WAITS WHERE THE HALL TURNS.' },
  { id: 11, name: 'CRAWLER', behavior: 'chase', draw: 'crawl', color: '#4a3a32', hp: 16, speed: 98, damage: 7, sanity: 1, minRing: 3, weight: 7, aggro: 8, radius: 10, tell: 'LOW AND QUICK IN THE CORRIDORS.' },
  { id: 12, name: 'BACTERIA', behavior: 'aura', draw: 'blob', color: '#6aaa55', hp: 40, speed: 26, damage: 3, sanity: 6, minRing: 6, weight: 4, aggro: 6, radius: 14, tell: 'A CLOUD THAT EATS AT YOU.' },
  { id: 13, name: 'MEMORY WORM', behavior: 'aura', draw: 'worm', color: '#c0a0d0', hp: 22, speed: 38, damage: 4, sanity: 10, minRing: 7, weight: 3, aggro: 7, radius: 12, tell: 'BEING NEAR IT FRAYS YOUR NAME.' },
  { id: 14, name: 'DOPPELGANGER', behavior: 'mirror', draw: 'doppel', color: '#f0e2a8', hp: 34, speed: 78, damage: 11, sanity: 8, minRing: 8, weight: 3, aggro: 12, radius: 12, tell: 'YOUR FACE. YOUR NAME. A WORSE WALK.' },
  { id: 15, name: 'WALLPAPER PEELER', behavior: 'chase', draw: 'crawl', color: '#d6c15a', hp: 20, speed: 50, damage: 8, sanity: 3, minRing: 3, weight: 5, aggro: 7, radius: 11, tell: 'IT KEEPS THE YELLOW. IT WANTS YOURS.' },
  { id: 16, name: 'CARPET MAW', behavior: 'trap', draw: 'maw', color: '#3a2a22', hp: 24, speed: 22, damage: 13, sanity: 2, minRing: 4, weight: 5, aggro: 6, radius: 12, tell: 'THE STAIN BITES.' },
  { id: 17, name: 'FLUORESCENT WISP', behavior: 'orbit', draw: 'moth', color: '#e8f6c8', hp: 14, speed: 74, damage: 3, sanity: 7, minRing: 5, weight: 5, aggro: 8, radius: 10, tell: 'A LAMP THAT FOLLOWS YOU.' },
  { id: 18, name: 'SIGN SAINT', behavior: 'chase', draw: 'saint', color: '#c43030', hp: 48, speed: 32, damage: 15, sanity: 2, minRing: 6, weight: 3, aggro: 7, radius: 14, tell: 'WALKS WITH A STOP SIGN. DOES NOT STOP.' },
  { id: 19, name: 'PANTRY THIEF', behavior: 'steal', draw: 'person', color: '#88aa66', hp: 14, speed: 104, damage: 2, sanity: 0, minRing: 2, weight: 5, aggro: 7, radius: 10, tell: 'IT WANTS YOUR FOOD, THEN IT LEAVES.' },
  { id: 20, name: 'BONE CHOIR', behavior: 'sessile', draw: 'choir', color: '#e8e0d0', hp: 36, speed: 0, damage: 4, sanity: 9, minRing: 7, weight: 3, aggro: 3, radius: 18, tell: 'DO NOT STAND AND LISTEN.' },
  { id: 21, name: 'GIGGLE', behavior: 'swarm', draw: 'party', color: '#f0c040', hp: 8, speed: 118, damage: 4, sanity: 3, minRing: 4, weight: 7, aggro: 8, radius: 9, tell: 'SMALL, FAST, AND DELIGHTED.' },
  { id: 22, name: 'THE LANDLORD', behavior: 'chase', draw: 'tall', color: '#2a2420', hp: 86, speed: 36, damage: 18, sanity: 5, minRing: 9, weight: 2, aggro: 8, radius: 16, tell: 'TALL ENOUGH TO SCRAPE THE FIXTURE.' },
  { id: 23, name: 'STATIC HUSK', behavior: 'blink', draw: 'glitch', color: '#9a9ab0', hp: 28, speed: 24, damage: 11, sanity: 4, minRing: 6, weight: 4, aggro: 8, radius: 12, tell: 'IT SKIPS THE SPACE BETWEEN.' },
  { id: 24, name: 'YELLOW NUN', behavior: 'nun', draw: 'person', color: '#e6d56a', hp: 30, speed: 64, damage: 10, sanity: 4, minRing: 5, weight: 4, aggro: 8, radius: 12, tell: 'CALM UNTIL YOUR FLASHLIGHT IS ON.' },
  { id: 25, name: 'DROWNED SUIT', behavior: 'chase', draw: 'person', color: '#3a4a55', hp: 34, speed: 42, damage: 10, sanity: 3, minRing: 4, weight: 5, aggro: 7, radius: 12, tell: 'WET WOOL. SLOW HANDS.' },
  { id: 26, name: 'MANNEQUIN', behavior: 'statue', draw: 'person', color: '#f2efe6', hp: 26, speed: 90, damage: 12, sanity: 6, minRing: 3, weight: 5, aggro: 8, radius: 12, tell: 'MOVES WHEN YOU ARE NOT FACING IT.' },
  { id: 27, name: 'PARTY HOST', behavior: 'chase', draw: 'party', color: '#ff66aa', hp: 46, speed: 72, damage: 12, sanity: 4, minRing: 8, weight: 2, aggro: 8, radius: 13, tell: 'THE ONE WHO INVITED THE OTHERS.' },
  { id: 28, name: 'MOTH KING', behavior: 'orbit', draw: 'moth', color: '#e0c070', hp: 58, speed: 132, damage: 11, sanity: 6, minRing: 10, weight: 2, aggro: 9, radius: 14, tell: 'THE LAMPS ANSWER TO IT. FASTER THAN YOU.' },
  { id: 29, name: 'GRIN MASS', behavior: 'slowLight', draw: 'eyes', color: '#fff6c0', hp: 74, speed: 50, damage: 14, sanity: 12, minRing: 11, weight: 2, aggro: 9, radius: 16, tell: 'TOO MANY SMILES. LIGHT ONLY SLOWS IT.' },
  { id: 30, name: 'LOST JANITOR', behavior: 'chase', draw: 'person', color: '#4a6a8a', hp: 22, speed: 60, damage: 8, sanity: 0, minRing: 2, weight: 6, aggro: 7, radius: 12, tell: 'DROPS BATTERIES IF YOU WIN.', bonus: 'battery' },
  { id: 31, name: 'WIRE NEST', behavior: 'sessile', draw: 'nest', color: '#c0a050', hp: 30, speed: 0, damage: 9, sanity: 2, minRing: 5, weight: 4, aggro: 2, radius: 16, tell: 'A KNOT OF CABLE IN THE CORNER.' },
  { id: 32, name: 'ECHO', behavior: 'echo', draw: 'echo', color: '#b0b8c8', hp: 20, speed: 80, damage: 7, sanity: 5, minRing: 6, weight: 4, aggro: 10, radius: 11, tell: 'IT WALKS THE PATH YOU JUST WALKED.' },
  { id: 33, name: 'BLANK FACE', behavior: 'bump', draw: 'person', color: '#ddd4c4', hp: 18, speed: 52, damage: 8, sanity: 6, minRing: 4, weight: 5, aggro: 6, radius: 11, tell: 'A FACELING THAT FORGOT EVEN THE NOSE.' },
  { id: 34, name: 'CEILING DRIP', behavior: 'trap', draw: 'crawl', color: '#8aa0a8', hp: 16, speed: 62, damage: 9, sanity: 2, minRing: 3, weight: 5, aggro: 6, radius: 10, tell: 'FALLS, THEN FOLLOWS.' },
  { id: 35, name: 'FURNITURE CRAB', behavior: 'ambush', draw: 'crab', color: '#8a5a3a', hp: 12, speed: 82, damage: 6, sanity: 1, minRing: 1, weight: 8, aggro: 6, radius: 11, tell: 'THAT CHAIR WAS NOT A CHAIR.' },
  { id: 36, name: 'THE EXIT', behavior: 'lure', draw: 'door', color: '#3a6a3a', hp: 36, speed: 44, damage: 20, sanity: 4, minRing: 8, weight: 3, aggro: 10, radius: 12, tell: 'THE SIGN IS A MOUTH.' },
  { id: 37, name: 'RED GUEST', behavior: 'chase', draw: 'person', color: '#ff4040', hp: 42, speed: 148, damage: 16, sanity: 5, minRing: 9, weight: 3, aggro: 9, radius: 12, tell: 'OUT HERE IT IS FASTER THAN A SPRINT.' },
  { id: 38, name: 'GUARD MIMIC', behavior: 'chase', draw: 'guard', color: '#c4b15a', hp: 40, speed: 56, damage: 14, sanity: 3, minRing: 7, weight: 3, aggro: 8, radius: 12, tell: 'A GUARD WHO DOES NOT KNOW YOU.' },
  { id: 39, name: 'THE LEVEL', behavior: 'chase', draw: 'boss', color: '#e8d48a', hp: 150, speed: 38, damage: 20, sanity: 8, minRing: 12, weight: 1, aggro: 10, radius: 18, tell: 'THE BUILDING GREW A BODY.' },
];

export function monsterById(id: number): MonsterDef {
  return MONSTERS[id] ?? MONSTERS[0]!;
}

export function pickMonster(ring: number, roll: number): MonsterDef | null {
  if (ring <= 0) return null;
  const pool = MONSTERS.filter((m) => m.minRing <= ring);
  if (!pool.length) return null;
  let total = 0;
  const weights = pool.map((m) => {
    let w = m.weight;
    if (m.minRing >= ring - 1 && m.minRing > 3) w *= 0.45;
    total += w;
    return w;
  });
  let r = Math.min(0.999999, Math.max(0, roll)) * total;
  for (let i = 0; i < pool.length; i++) {
    r -= weights[i] ?? 0;
    if (r <= 0) return pool[i] ?? null;
  }
  return pool[pool.length - 1] ?? null;
}

export interface Monster {
  uid: string;
  kind: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  facing: number;
  mode: string;
  timer: number;
  tx: number;
  ty: number;
  name: string;
  look: Look | null;
  ring: number;
  netX: number | null;
  netY: number | null;
  snatch: boolean;
  path: { x: number; y: number }[];
  pathT: number;
  seenX: number;
  seenY: number;
}

export function spawnMonster(def: MonsterDef, x: number, y: number, ring: number, uid: string, who?: { name: string; look: Look }): Monster {
  const hp = Math.max(1, Math.round(def.hp * (1 + ring * 0.15)));
  const waiting = def.behavior === 'ambush' || def.behavior === 'trap';
  return {
    uid,
    kind: def.id,
    x,
    y,
    hp,
    maxHp: hp,
    facing: 2,
    mode: waiting ? 'wait' : 'idle',
    timer: 0,
    tx: x + 48,
    ty: y,
    name: def.behavior === 'mirror' && who ? who.name : def.name,
    look: def.behavior === 'mirror' && who ? who.look : null,
    ring,
    netX: null,
    netY: null,
    snatch: false,
    path: [],
    pathT: 0,
    seenX: x,
    seenY: y,
  };
}

export interface StepCtx {
  dt: number;
  time: number;
  px: number;
  py: number;
  pvx: number;
  pvy: number;
  face: number;
  light: boolean;
  sanity: number;
  history: { x: number; y: number }[];
  fires: { x: number; y: number }[];
  rng: () => number;
  noise?: number;
  /** When set, the creature paths through the maze instead of cutting corners. */
  solid?: (tx: number, ty: number) => boolean;
  move: (x: number, y: number, dx: number, dy: number) => { x: number; y: number };
}

function hypot(x: number, y: number): number {
  return Math.hypot(x, y);
}

function steer(m: Monster, tx: number, ty: number, speed: number, ctx: StepCtx) {
  const dx = tx - m.x;
  const dy = ty - m.y;
  const len = hypot(dx, dy) || 1;
  const step = speed * ctx.dt;
  const mv = ctx.move(m.x, m.y, (dx / len) * step, (dy / len) * step);
  if (Math.abs(dx) > Math.abs(dy)) m.facing = dx < 0 ? 1 : 2;
  else m.facing = dy < 0 ? 3 : 0;
  m.x = mv.x;
  m.y = mv.y;
}

function wander(m: Monster, speed: number, ctx: StepCtx) {
  if (hypot(m.tx - m.x, m.ty - m.y) < 8) {
    const ang = ctx.rng() * Math.PI * 2;
    const dist = 40 + ctx.rng() * 90;
    m.tx = m.x + Math.cos(ang) * dist;
    m.ty = m.y + Math.sin(ang) * dist;
  }
  steer(m, m.tx, m.ty, speed, ctx);
}

function pursue(m: Monster, tx: number, ty: number, speed: number, ctx: StepCtx) {
  if (!ctx.solid) {
    steer(m, tx, ty, speed, ctx);
    return;
  }
  const gx = Math.floor(tx / TILE);
  const gy = Math.floor(ty / TILE);
  const mx = Math.floor(m.x / TILE);
  const my = Math.floor(m.y / TILE);
  m.pathT -= ctx.dt;
  if (m.pathT <= 0) {
    m.pathT = 0.42;
    m.path = findPath(mx, my, gx, gy, (x, y) => !ctx.solid!(x, y) || (x === gx && y === gy));
  }
  const next = m.path[0];
  if (!next) {
    steer(m, tx, ty, speed, ctx);
    return;
  }
  const cx = next.x * TILE + TILE / 2;
  const cy = next.y * TILE + TILE / 2;
  steer(m, cx, cy, speed, ctx);
  if (hypot(m.x - cx, m.y - cy) < 7) m.path.shift();
}

function senses(m: Monster, ctx: StepCtx, dist: number): { see: boolean; hear: boolean } {
  const def = monsterById(m.kind);
  const sight = def.aggro * TILE;
  const hearReach = ((ctx.noise ?? 0) > 0.55 ? 9 : 3.2) * TILE;
  if (!ctx.solid) return { see: dist < sight, hear: dist < hearReach };
  const walls = (tx: number, ty: number) => ctx.solid!(tx, ty);
  const see = dist < sight && lineOfSight(m.x, m.y, ctx.px, ctx.py, walls);
  const hear = dist < hearReach && (ctx.noise ?? 0) > 0.2;
  return { see, hear };
}

function brain(m: Monster, ctx: StepCtx, speed: number) {
  const def = monsterById(m.kind);
  const d = hypot(m.x - ctx.px, m.y - ctx.py);
  const sense = senses(m, ctx, d);
  const stalker = def.behavior === 'mirror' || def.behavior === 'ambush' || def.behavior === 'statue';
  if (sense.see) {
    m.seenX = ctx.px;
    m.seenY = ctx.py;
  }
  if (def.behavior === 'sessile') return;
  if (def.behavior === 'fleeLight') {
    if (ctx.light && (sense.see || d < 5 * TILE)) {
      m.mode = 'flee';
      pursue(m, m.x * 2 - ctx.px, m.y * 2 - ctx.py, speed, ctx);
      return;
    }
    if (!ctx.light && sense.see) {
      m.mode = 'chase';
      m.timer = 6;
    }
  }
  if (def.behavior === 'nun') {
    if (ctx.light && sense.see) {
      m.mode = 'chase';
      m.timer = 5;
    } else if (d < 2.5 * TILE) {
      m.mode = 'flee';
      pursue(m, m.x * 2 - ctx.px, m.y * 2 - ctx.py, speed, ctx);
      return;
    }
  }
  if ((def.behavior === 'ambush' || def.behavior === 'trap') && m.mode === 'wait') {
    if (sense.see && d < 2.6 * TILE) {
      m.mode = 'chase';
      m.timer = 5;
    } else return;
  }
  if (def.behavior === 'statue' && !sense.see) {
    const dirs = [[0, 1], [-1, 0], [1, 0], [0, -1]];
    const f = dirs[ctx.face] ?? [0, 1];
    const away = (m.x - ctx.px) * (f[0] ?? 0) + (m.y - ctx.py) * (f[1] ?? 0) < 0;
    if (!(away && d < def.aggro * TILE)) return;
  }
  if (stalker && sense.see && d > 3.2 * TILE && def.behavior !== 'trap') {
    m.mode = 'stalk';
    m.timer = 8;
    pursue(m, m.seenX, m.seenY, speed * 0.72, ctx);
    return;
  }
  if (m.mode === 'chase' || (sense.see && def.behavior !== 'lure')) {
    if (sense.see) m.timer = m.timer < 1 ? 7 : m.timer;
    if (m.mode !== 'chase') {
      m.mode = 'chase';
      m.timer = 7;
      m.pathT = 0;
    }
    m.timer -= ctx.dt;
    if (m.timer <= 0 && !sense.see) {
      m.mode = 'investigate';
      m.timer = 4;
      m.tx = m.seenX;
      m.ty = m.seenY;
      m.pathT = 0;
    } else {
      pursue(m, ctx.px, ctx.py, speed, ctx);
      return;
    }
  }
  if (sense.hear && (m.mode === 'idle' || m.mode === 'wander')) {
    m.mode = 'investigate';
    m.timer = 4;
    m.tx = ctx.px;
    m.ty = ctx.py;
    m.seenX = ctx.px;
    m.seenY = ctx.py;
    m.pathT = 0;
  }
  if (m.mode === 'investigate') {
    m.timer -= ctx.dt;
    pursue(m, m.tx, m.ty, speed * 0.7, ctx);
    if (m.timer <= 0 || hypot(m.x - m.tx, m.y - m.ty) < 10) m.mode = 'wander';
    return;
  }
  if (def.behavior === 'lure') {
    if (d < 5 * TILE) pursue(m, m.x * 2 - ctx.px, m.y * 2 - ctx.py, speed, ctx);
    else if (d > 9 * TILE) pursue(m, ctx.px, ctx.py, speed * 0.4, ctx);
    return;
  }
  if (def.behavior === 'dash' && sense.see && m.mode !== 'dash' && m.mode !== 'windup') {
    m.mode = 'windup';
    m.timer = 0.85;
    return;
  }
  m.mode = m.mode === 'idle' ? 'wander' : m.mode;
  wander(m, speed * 0.42, ctx);
}

export function stepMonster(m: Monster, ctx: StepCtx) {
  if (m.netX != null && m.netY != null) {
    const k = Math.min(1, ctx.dt * 8);
    m.x += (m.netX - m.x) * k;
    m.y += (m.netY - m.y) * k;
    return;
  }
  const def = monsterById(m.kind);
  const d = hypot(m.x - ctx.px, m.y - ctx.py);
  const aggro = def.aggro * TILE;
  let speed = pacedSpeed(def.speed, m.ring);
  if (ctx.solid && def.behavior !== 'dash') {
    brain(m, ctx, speed);
    return;
  }
  const chase = () => {
    if (d < aggro) steer(m, ctx.px, ctx.py, speed, ctx);
    else wander(m, speed * 0.45, ctx);
  };
  switch (def.behavior) {
    case 'chase': {
      let range = aggro;
      if (def.attractFire) {
        for (const f of ctx.fires) {
          if (hypot(m.x - f.x, m.y - f.y) < 8 * TILE) range *= 1.85;
        }
      }
      if (d < range) steer(m, ctx.px, ctx.py, speed, ctx);
      else wander(m, speed * 0.45, ctx);
      break;
    }
    case 'fleeLight': {
      if (ctx.light && d < aggro * 1.15) steer(m, m.x - (ctx.px - m.x), m.y - (ctx.py - m.y), speed, ctx);
      else if (!ctx.light && d < aggro) steer(m, ctx.px, ctx.py, speed, ctx);
      else wander(m, speed * 0.35, ctx);
      break;
    }
    case 'slowLight': {
      if (ctx.light) speed *= 0.5;
      chase();
      break;
    }
    case 'ambush': {
      if (m.mode === 'wait') {
        if (d < 2.5 * TILE) {
          m.mode = 'aggro';
          m.timer = 5;
        }
      } else {
        steer(m, ctx.px, ctx.py, speed * 1.2, ctx);
        m.timer -= ctx.dt;
        if (m.timer <= 0 && d > 7 * TILE) m.mode = 'wait';
      }
      break;
    }
    case 'bump': {
      if (d < 1.45 * TILE) steer(m, ctx.px, ctx.py, speed, ctx);
      else wander(m, speed * 0.55, ctx);
      break;
    }
    case 'runChase': {
      const running = hypot(ctx.pvx, ctx.pvy) > 88;
      if (running && d < aggro) steer(m, ctx.px, ctx.py, speed, ctx);
      else wander(m, speed * 0.3, ctx);
      break;
    }
    case 'dash': {
      if (m.mode === 'dash') {
        m.timer -= ctx.dt;
        const burst = m.ring >= 9 ? speed * 1.35 : Math.min(speed * 1.05, WALK_SPEED - 6);
        const mv = ctx.move(m.x, m.y, m.tx * burst * ctx.dt, m.ty * burst * ctx.dt);
        m.x = mv.x;
        m.y = mv.y;
        if (m.timer <= 0) m.mode = 'idle';
      } else if (m.mode === 'windup') {
        m.timer -= ctx.dt;
        if (m.timer <= 0) {
          m.mode = 'dash';
          m.timer = 0.42;
          const len = hypot(ctx.px - m.x, ctx.py - m.y) || 1;
          m.tx = (ctx.px - m.x) / len;
          m.ty = (ctx.py - m.y) / len;
        }
      } else if (d < aggro) {
        m.mode = 'windup';
        m.timer = 0.85;
      } else wander(m, speed * 0.4, ctx);
      break;
    }
    case 'orbit': {
      if (d < aggro * 1.35) {
        const ang = Math.atan2(m.y - ctx.py, m.x - ctx.px) + ctx.dt * 1.7;
        const rad = 3.1 * TILE;
        steer(m, ctx.px + Math.cos(ang) * rad, ctx.py + Math.sin(ang) * rad, speed, ctx);
      } else wander(m, speed * 0.5, ctx);
      break;
    }
    case 'aura':
      chase();
      break;
    case 'steal': {
      if (m.mode === 'flee') {
        m.timer -= ctx.dt;
        steer(m, m.x - (ctx.px - m.x), m.y - (ctx.py - m.y), speed, ctx);
        if (m.timer <= 0) m.mode = 'idle';
      } else if (d < 1.15 * TILE) {
        m.snatch = true;
        m.mode = 'flee';
        m.timer = 2.4;
      } else if (d < aggro) steer(m, ctx.px, ctx.py, speed, ctx);
      else wander(m, speed * 0.5, ctx);
      break;
    }
    case 'mirror': {
      const delayed = ctx.history.length > 12 ? ctx.history[ctx.history.length - 12] : null;
      if (delayed) steer(m, delayed.x, delayed.y, speed, ctx);
      else wander(m, speed * 0.4, ctx);
      if (ctx.sanity < 32 && d > TILE * 1.5 && d < aggro) steer(m, ctx.px, ctx.py, speed * 0.35, ctx);
      break;
    }
    case 'echo': {
      const old = ctx.history.length > 8 ? ctx.history[0] : null;
      if (old && d < aggro * 1.4) steer(m, old.x, old.y, speed, ctx);
      else wander(m, speed * 0.4, ctx);
      break;
    }
    case 'statue': {
      const dirs = [
        [0, 1],
        [-1, 0],
        [1, 0],
        [0, -1],
      ];
      const f = dirs[ctx.face] ?? [0, 1];
      const away = (m.x - ctx.px) * (f[0] ?? 0) + (m.y - ctx.py) * (f[1] ?? 0) < 0;
      if (away && d < aggro) steer(m, ctx.px, ctx.py, speed, ctx);
      break;
    }
    case 'trap': {
      if (m.mode === 'wait') {
        if (d < 1.15 * TILE) m.mode = 'aggro';
      } else if (d < aggro) steer(m, ctx.px, ctx.py, speed, ctx);
      else m.mode = 'wait';
      break;
    }
    case 'sessile':
      break;
    case 'blink': {
      m.timer -= ctx.dt;
      if (d < aggro && m.timer <= 0) {
        m.timer = 2.1;
        const len = d || 1;
        const hop = 3 * TILE;
        const nx = m.x + ((ctx.px - m.x) / len) * hop;
        const ny = m.y + ((ctx.py - m.y) / len) * hop;
        const mv = ctx.move(m.x, m.y, nx - m.x, ny - m.y);
        m.x = mv.x;
        m.y = mv.y;
      } else if (d < aggro) steer(m, ctx.px, ctx.py, speed, ctx);
      else wander(m, speed, ctx);
      break;
    }
    case 'lure': {
      if (d < 5 * TILE) steer(m, m.x - (ctx.px - m.x), m.y - (ctx.py - m.y), speed, ctx);
      else if (d > 9 * TILE) steer(m, ctx.px, ctx.py, speed * 0.45, ctx);
      break;
    }
    case 'nun': {
      if (ctx.light && d < aggro * 1.3) steer(m, ctx.px, ctx.py, speed * 1.15, ctx);
      else if (d < 3 * TILE) steer(m, m.x - (ctx.px - m.x), m.y - (ctx.py - m.y), speed, ctx);
      else wander(m, speed * 0.4, ctx);
      break;
    }
    case 'swarm': {
      if (d < aggro) {
        const jx = Math.sin(ctx.time * 9 + m.x) * 10;
        const jy = Math.cos(ctx.time * 8 + m.y) * 10;
        steer(m, ctx.px + jx, ctx.py + jy, speed, ctx);
      } else wander(m, speed * 0.6, ctx);
      break;
    }
    default:
      chase();
  }
}
