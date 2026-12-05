import { powerDim, sightTiles } from './fx';
import { findPath, lineOfSight, screenToWorldDir, SPRINT_SPEED, WALK_SPEED } from './iso';
import {
  HOTBAR,
  ITEMS,
  addItem,
  buyItem,
  countItem,
  craft,
  emptyGear,
  equipSlot,
  halfMaterials,
  mitigate,
  removeItem,
  sellItem,
  swapSlots,
  type Gear,
  type Inventory,
  type ItemId,
} from './items';
import { monsterById, spawnMonster, stepMonster, MONSTERS, pickMonster, type Monster } from './monsters';
import type { MonsterSnap as NetSnap } from './netmsg';
import { bitGet, bitSet, decodeExplored, emptyBits, encodeExplored, type SaveV1 } from './save';
import { lookFromNet, lookToNet, type Look } from './types';
import {
  CHUNK,
  MERCHANT,
  SPAWN,
  TILE,
  Tile,
  chunkOfTile,
  getChunk,
  guardSpots,
  isVillageTile,
  livingState,
  moodName,
  moveBody,
  nearestFloor,
  ringOf,
  solidAt,
  structuralWalk,
  tileAt,
} from './world';

export interface SimInput {
  x: number;
  y: number;
  run: boolean;
  attack: boolean;
  interact: boolean;
  light: boolean;
  hot: number | null;
}

export type SimEvent =
  | { t: 'toast'; text: string }
  | { t: 'sfx'; s: string }
  | { t: 'shop' }
  | { t: 'hurt' }
  | { t: 'dead' }
  | { t: 'unlock'; name: string };

export interface Building {
  kind: 'tent' | 'camp' | 'rtent';
  tx: number;
  ty: number;
}

export interface Drop {
  id: string;
  item: ItemId;
  n: number;
  x: number;
  y: number;
}

interface Guard {
  name: string;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  cd: number;
  state: 'post' | 'patrol' | 'engage' | 'return';
  leg: number;
  tx: number;
  ty: number;
}

export interface Shot {
  x: number;
  y: number;
  tx: number;
  ty: number;
  age: number;
}

export interface RemotePos {
  x: number;
  y: number;
}

const UNLOCKS: { score: number; id: string; name: string }[] = [
  { score: 80, id: 'bandana', name: 'DAMP BANDANA' },
  { score: 200, id: 'glow', name: 'GLOWSTICK RECIPE' },
  { score: 450, id: 'hat', name: 'PARTY HAT' },
  { score: 800, id: 'rtent', name: 'HARD TENT RECIPE' },
  { score: 1300, id: 'coat', name: 'YELLOW COAT' },
  { score: 2000, id: 'eyes', name: 'STEADY EYES' },
];

const HINTS = [
  'W IS UP THE SCREEN.',
  'KITCHENS NEVER RUN OUT. PRESS E.',
  'GUARDS HOLD EVERY GATE.',
  'CAROL TRADES TICKETS.',
  'F TOGGLES YOUR LIGHT.',
  'CRAFT A TENT BEFORE YOU SLEEP.',
  'THE MAP HIDES MONSTERS.',
];

const DIRS: [number, number][] = [
  [0, 1],
  [-1, 0],
  [1, 0],
  [0, -1],
];

export class Sim {
  slot: 0 | 1 | 2 = 0;
  name = 'LOST GREG';
  look: Look = { skin: 0, hair: 0, style: 1, shirt: 0, pants: 0, hat: 0 };
  x = SPAWN.x;
  y = SPAWN.y;
  vx = 0;
  vy = 0;
  face = 0;
  hp = 100;
  hunger = 80;
  sanity = 90;
  battery = 70;
  stamina = 100;
  lightOn = false;
  gear: Gear = emptyGear();
  muzzle = 0;
  attackPose = 0;
  noise = 0;
  glow = 0;
  score = 0;
  bestDist = 0;
  timeAlive = 0;
  totalTime = 0;
  kills = 0;
  inv: Inventory = [];
  hot = 0;
  explored = new Map<string, Uint8Array>();
  visited = new Set<string>();
  picked = new Set<string>();
  buildings: Building[] = [];
  remoteBuildings: Building[] = [];
  drops: Drop[] = [];
  monsters: Monster[] = [];
  guards: Guard[] = [];
  shots: Shot[] = [];
  unlocks = new Set<string>();
  seen = new Set<number>();
  remotes: RemotePos[] = [];
  history: { x: number; y: number }[] = [];
  events: SimEvent[] = [];
  outDrops: Drop[] = [];
  outPlaces: Building[] = [];
  outClaims: string[] = [];
  outHits: { uid: string; dmg: number; x: number; y: number }[] = [];
  authority = true;
  paused = false;
  dead = false;
  wantShop = false;
  clock = 0;
  time = 0;
  spawnSeq = 1;
  dropSeq = 1;
  attackCd = 0;
  hurtCd = 0;
  interactCd = 0;
  bedCd = 0;
  invuln = 0;
  spawnTimer = 2.2;
  histTimer = 0;
  hint = 0;
  hintShow = 4.5;
  hintGap = 0;
  tileAcc = 0;
  mood = 'THE HEAP';
  moodT = 2.5;
  leftVillage = false;
  creakScan = 0;
  creaked = new Set<string>();
  moveU = 1;

  toast(text: string) {
    this.events.push({ t: 'toast', text });
  }
}

export function createSim(save: SaveV1): Sim {
  const sim = new Sim();
  sim.slot = save.slot;
  sim.name = save.name;
  sim.look = save.look;
  sim.hp = save.hp;
  sim.hunger = save.hunger;
  sim.sanity = save.sanity;
  sim.battery = save.battery;
  sim.stamina = save.stamina;
  sim.lightOn = save.lightOn;
  sim.gear = { ...save.gear };
  sim.score = save.score;
  sim.bestDist = save.bestDist;
  sim.timeAlive = save.timeAlive;
  sim.totalTime = save.totalTime;
  sim.kills = save.kills;
  sim.inv = save.inv.map((s) => (s ? { ...s } : null));
  sim.hot = save.hot;
  sim.explored = decodeExplored(save.explored);
  sim.picked = new Set(save.picked);
  sim.buildings = save.buildings.filter((b): b is Building => b.kind === 'tent' || b.kind === 'camp' || b.kind === 'rtent');
  sim.drops = save.drops
    .filter((d): d is Drop => d.item in ITEMS)
    .map((d) => ({ id: d.id, item: d.item as ItemId, n: d.n, x: d.x, y: d.y }));
  sim.unlocks = new Set(save.unlocks);
  sim.seen = new Set(save.seen);
  sim.hint = save.hints;
  if (sim.explored.size === 0) markVillage(sim);
  for (const key of sim.explored.keys()) sim.visited.add(key);
  const tx = Math.floor(save.x / TILE);
  const ty = Math.floor(save.y / TILE);
  const safe = nearestFloor(tx, ty, 0);
  sim.x = safe.tx * TILE + TILE / 2;
  sim.y = safe.ty * TILE + TILE / 2;
  sim.guards = guardSpots().map((g) => {
    const x = g.wx * TILE + TILE / 2;
    const y = g.wy * TILE + TILE / 2;
    return { name: g.name, x, y, homeX: x, homeY: y, cd: 0, state: 'post' as const, leg: 0, tx: x, ty: y };
  });
  sim.mood = moodName(chunkOfTile(safe.tx), chunkOfTile(safe.ty));
  if (sim.hp <= 0) sim.dead = true;
  return sim;
}

function markVillage(sim: Sim) {
  for (let cy = -1; cy <= 1; cy++) {
    for (let cx = -1; cx <= 1; cx++) {
      const bits = emptyBits();
      bits.fill(0xff);
      sim.explored.set(`${cx},${cy}`, bits);
    }
  }
}

export function simToSave(sim: Sim): SaveV1 {
  return {
    v: 2,
    slot: sim.slot,
    seed: 0x4d424b31,
    name: sim.name,
    look: sim.look,
    x: sim.x,
    y: sim.y,
    hp: sim.hp,
    hunger: sim.hunger,
    sanity: sim.sanity,
    battery: sim.battery,
    stamina: sim.stamina,
    lightOn: sim.lightOn,
    gear: { ...sim.gear },
    score: Math.floor(sim.score),
    bestDist: sim.bestDist,
    timeAlive: sim.timeAlive,
    totalTime: sim.totalTime,
    kills: sim.kills,
    inv: sim.inv.map((s) => (s ? { ...s } : null)),
    hot: sim.hot,
    explored: encodeExplored(sim.explored),
    picked: [...sim.picked].slice(0, 4000),
    buildings: sim.buildings.map((b) => ({ ...b })),
    drops: sim.drops.slice(0, 40).map((d) => ({ ...d })),
    unlocks: [...sim.unlocks],
    seen: [...sim.seen],
    hints: sim.hint,
    savedAt: Date.now(),
  };
}

export function adoptMonsters(sim: Sim, snaps: NetSnap[]) {
  const next: Monster[] = [];
  for (const snap of snaps) {
    if (snap.hp <= 0) continue;
    let monster = sim.monsters.find((m) => m.uid === snap.uid);
    if (!monster) monster = spawnMonster(monsterById(snap.kind), snap.x, snap.y, 1, snap.uid);
    monster.kind = snap.kind;
    monster.hp = snap.hp;
    monster.maxHp = Math.max(monster.maxHp, snap.hp);
    monster.facing = snap.facing;
    monster.mode = snap.mode;
    monster.name = snap.name;
    monster.look = lookFromNet(snap.look);
    monster.netX = snap.x;
    monster.netY = snap.y;
    next.push(monster);
  }
  sim.monsters = next;
}

export function takeAuthority(sim: Sim) {
  for (const monster of sim.monsters) {
    monster.netX = null;
    monster.netY = null;
  }
}

export function monsterSnaps(sim: Sim): NetSnap[] {
  return sim.monsters.map((m) => ({
    uid: m.uid,
    kind: m.kind,
    x: m.x,
    y: m.y,
    hp: m.hp,
    facing: m.facing,
    mode: m.mode,
    name: m.name,
    look: lookToNet(m.look ?? { skin: 2, hair: 0, style: 0, shirt: 1, pants: 0, hat: 0 }),
  }));
}

export function forceSpawn(sim: Sim, kind: number, x: number, y: number) {
  const tx = Math.floor(x / TILE);
  const ty = Math.floor(y / TILE);
  const ring = Math.max(1, ringOf(chunkOfTile(tx), chunkOfTile(ty)));
  const monster = spawnMonster(monsterById(kind), x, y, ring, `m${sim.spawnSeq++}`, { name: sim.name, look: sim.look });
  if (monsterById(kind).behavior === 'dash') {
    monster.mode = 'windup';
    monster.timer = 0.9;
  }
  sim.monsters.push(monster);
}

export function stepSim(sim: Sim, input: SimInput, dt: number) {
  dt = Math.min(0.05, Math.max(0, dt));
  sim.time += dt;
  sim.attackCd = Math.max(0, sim.attackCd - dt);
  sim.interactCd = Math.max(0, sim.interactCd - dt);
  sim.bedCd = Math.max(0, sim.bedCd - dt);
  sim.invuln = Math.max(0, sim.invuln - dt);
  sim.hurtCd = Math.max(0, sim.hurtCd - dt);
  sim.glow = Math.max(0, sim.glow - dt);
  sim.moodT = Math.max(0, sim.moodT - dt);
  for (const shot of sim.shots) shot.age += dt;
  sim.shots = sim.shots.filter((s) => s.age < 0.18);
  if (input.hot != null && input.hot >= 0 && input.hot < HOTBAR) sim.hot = input.hot;
  if (countItem(sim.inv, 'flashlight') <= 0) sim.lightOn = false;

  if (sim.dead) {
    if (sim.authority) runMonsters(sim, dt);
    guards(sim, dt);
    return;
  }

  if (!sim.paused && sim.hp <= 0) die(sim);
  else if (!sim.paused) {
    movePlayer(sim, input, dt);
    metabolize(sim, dt);
    if (input.light) toggleLight(sim);
    if (input.interact && sim.interactCd <= 0) {
      sim.interactCd = 0.28;
      if (!tryInteract(sim)) useSelected(sim);
    }
    if (input.attack) swing(sim);
    markVision(sim);
    noteMonsters(sim);
    if (sim.authority) playerDamage(sim, dt);
    checkUnlocks(sim);
    hints(sim, dt);
    if (sim.hp <= 0) die(sim);
  }
  if (sim.authority) runMonsters(sim, dt);
  guards(sim, dt);
}

function movePlayer(sim: Sim, input: SimInput, dt: number) {
  let ax = input.x;
  let ay = input.y;
  const len = Math.hypot(ax, ay);
  if (len > 1) {
    ax /= len;
    ay /= len;
  }
  const sprinting = input.run && sim.stamina > 4;
  if (sprinting) sim.stamina = Math.max(0, sim.stamina - dt * 20);
  else sim.stamina = Math.min(100, sim.stamina + dt * 16);
  const max = sprinting ? SPRINT_SPEED : WALK_SPEED;
  const world = screenToWorldDir(ax, ay);
  const rate = len > 0.05 ? 980 : 1500;
  sim.vx = approach(sim.vx, len > 0.05 ? world.x * max : 0, rate * dt);
  sim.vy = approach(sim.vy, len > 0.05 ? world.y * max : 0, rate * dt);
  if (sim.sanity < 18) {
    sim.vx += Math.sin(sim.time * 1.2) * (18 - sim.sanity) * 0.05;
    sim.vy += Math.cos(sim.time * 0.9) * (18 - sim.sanity) * 0.05;
  }
  const moved = moveBody(sim.x - 4, sim.y - 4, 8, 8, sim.vx * dt, sim.vy * dt, sim.clock, false);
  sim.x = moved.x + 4;
  sim.y = moved.y + 4;
  if (len > 0.2) {
    if (Math.abs(ax) > Math.abs(ay)) sim.face = ax < 0 ? 1 : 2;
    else sim.face = ay < 0 ? 3 : 0;
  }
  sim.histTimer -= dt;
  if (sim.histTimer <= 0) {
    sim.histTimer = 0.2;
    sim.history.push({ x: sim.x, y: sim.y });
    if (sim.history.length > 40) sim.history.shift();
  }
  const dist = Math.hypot((sim.x - SPAWN.x) / TILE, (sim.y - SPAWN.y) / TILE);
  if (dist > sim.bestDist) {
    sim.score += dist - sim.bestDist;
    sim.bestDist = dist;
  }
  const here = isVillageTile(Math.floor(sim.x / TILE), Math.floor(sim.y / TILE));
  if (!here && !sim.leftVillage) {
    sim.leftVillage = true;
    sim.toast('THE GUARDS CANNOT FOLLOW.');
    sim.events.push({ t: 'sfx', s: 'leave' });
  }
}

function approach(v: number, target: number, maxDelta: number): number {
  if (v < target) return Math.min(target, v + maxDelta);
  return Math.max(target, v - maxDelta);
}

function metabolize(sim: Sim, dt: number) {
  const running = Math.hypot(sim.vx, sim.vy) > WALK_SPEED + 8;
  sim.noise = Math.max(0, sim.noise - dt);
  if (running) sim.noise = Math.max(sim.noise, 0.85);
  else if (Math.hypot(sim.vx, sim.vy) > 12) sim.noise = Math.max(sim.noise, 0.3);
  sim.muzzle = Math.max(0, sim.muzzle - dt);
  sim.attackPose = Math.max(0, sim.attackPose - dt);
  const village = inVillage(sim);
  sim.hunger = clamp(sim.hunger - dt * (running ? 0.42 : 0.2), 0, 100);
  if (sim.hunger <= 0) sim.hp -= dt * 1.6;
  let drain = village ? -1.3 : 0.22 + ringHere(sim) * 0.045;
  if (!village && !sim.lightOn && sim.glow <= 0) drain += 0.38;
  if (!village) drain += powerDim(sim.clock) * 0.28;
  if (nearKind(sim, 'tent', 44) || nearKind(sim, 'rtent', 52) || nearTile(sim, Tile.Tent, 1)) drain -= 0.75;
  if (nearKind(sim, 'camp', 58)) drain -= 0.4;
  if (drain > 0 && countItem(sim.inv, 'charm') > 0) drain *= 0.72;
  sim.sanity = clamp(sim.sanity - drain * dt, 0, 100);
  if (sim.sanity <= 0) sim.hp -= dt * 1.1;
  if (village && sim.hunger > 15) sim.hp = Math.min(100, sim.hp + dt * 0.45);
  if (!village && sim.lightOn) {
    sim.battery -= dt * 1.15;
    if (sim.battery <= 0) {
      sim.battery = 0;
      sim.lightOn = false;
      sim.toast('THE FLASHLIGHT DIES.');
    }
  }
  sim.timeAlive += dt;
  sim.totalTime += dt;
  sim.score += dt * 0.18;
}

function inVillage(sim: Sim): boolean {
  return isVillageTile(Math.floor(sim.x / TILE), Math.floor(sim.y / TILE));
}

function ringHere(sim: Sim): number {
  return ringOf(chunkOfTile(Math.floor(sim.x / TILE)), chunkOfTile(Math.floor(sim.y / TILE)));
}

function toggleLight(sim: Sim) {
  if (countItem(sim.inv, 'flashlight') <= 0) {
    sim.toast('YOU HAVE NO FLASHLIGHT.');
    return;
  }
  if (!sim.lightOn && sim.battery <= 0 && !inVillage(sim)) {
    sim.toast('NO BATTERIES.');
    return;
  }
  sim.lightOn = !sim.lightOn;
  sim.events.push({ t: 'sfx', s: 'click' });
}

export function tryInteract(sim: Sim): boolean {
  const mx = MERCHANT.wx * TILE + TILE / 2;
  const my = MERCHANT.wy * TILE + TILE / 2;
  if (Math.hypot(sim.x - mx, sim.y - my) < 28) {
    sim.wantShop = true;
    sim.events.push({ t: 'shop' });
    sim.events.push({ t: 'sfx', s: 'click' });
    return true;
  }
  if (nearTile(sim, Tile.Kitchen, 1)) {
    const id: ItemId = countItem(sim.inv, 'ration') >= 10 ? 'almond' : 'ration';
    if (addItem(sim.inv, id, 1) > 0) sim.toast('POCKETS FULL.');
    else {
      sim.toast(id === 'almond' ? 'ALMOND WATER. STILL COLD.' : 'THE KITCHEN IS STILL STOCKED.');
      sim.events.push({ t: 'sfx', s: 'eat' });
    }
    return true;
  }
  if (sim.bedCd <= 0 && (nearTile(sim, Tile.Bed, 0) || nearTile(sim, Tile.Tent, 0) || nearKind(sim, 'tent', 18) || nearKind(sim, 'rtent', 18))) {
    sim.bedCd = 8;
    sim.hp = Math.min(100, sim.hp + (nearKind(sim, 'rtent', 18) ? 28 : 22));
    sim.sanity = Math.min(100, sim.sanity + 24);
    sim.hunger = Math.max(0, sim.hunger - 8);
    sim.toast('YOU SLEEP. THE ROOM DOES NOT.');
    sim.events.push({ t: 'sfx', s: 'rest' });
    return true;
  }
  if (takeNearby(sim)) return true;
  return false;
}

function takeNearby(sim: Sim): boolean {
  const cx = chunkOfTile(Math.floor(sim.x / TILE));
  const cy = chunkOfTile(Math.floor(sim.y / TILE));
  for (let oy = -1; oy <= 1; oy++) {
    for (let ox = -1; ox <= 1; ox++) {
      const chunk = getChunk(cx + ox, cy + oy);
      for (const pickup of chunk.pickups) {
        if (sim.picked.has(pickup.id)) continue;
        const px = pickup.wx * TILE + TILE / 2;
        const py = pickup.wy * TILE + TILE / 2;
        if (Math.hypot(sim.x - px, sim.y - py) > 16) continue;
        if (addItem(sim.inv, pickup.item, pickup.n) > 0) {
          sim.toast('POCKETS FULL.');
          return true;
        }
        sim.picked.add(pickup.id);
        sim.outClaims.push(pickup.id);
        sim.toast(`FOUND ${ITEMS[pickup.item].name}.`);
        sim.events.push({ t: 'sfx', s: 'pickup' });
        return true;
      }
    }
  }
  for (let i = sim.drops.length - 1; i >= 0; i--) {
    const drop = sim.drops[i];
    if (!drop) continue;
    if (Math.hypot(sim.x - drop.x, sim.y - drop.y) > 16) continue;
    if (addItem(sim.inv, drop.item, drop.n) > 0) {
      sim.toast('POCKETS FULL.');
      return true;
    }
    sim.drops.splice(i, 1);
    sim.outClaims.push(drop.id);
    sim.toast(`FOUND ${ITEMS[drop.item].name}.`);
    sim.events.push({ t: 'sfx', s: 'pickup' });
    return true;
  }
  return false;
}

export function useSelected(sim: Sim): boolean {
  const stack = sim.inv[sim.hot];
  if (!stack) return false;
  const def = ITEMS[stack.id];
  if (def.kind === 'food') {
    removeItem(sim.inv, stack.id, 1);
    sim.hunger = clamp(sim.hunger + (def.hunger ?? 0), 0, 100);
    sim.sanity = clamp(sim.sanity + (def.sanity ?? 0), 0, 100);
    sim.hp = clamp(sim.hp + (def.heal ?? 0), 0, 100);
    sim.events.push({ t: 'sfx', s: 'eat' });
    sim.toast(def.hunger && def.hunger < 0 ? 'THAT WAS A MISTAKE.' : `USED ${def.name}.`);
    return true;
  }
  if (stack.id === 'battery') {
    if (sim.battery >= 100) {
      sim.toast('THE LIGHT IS FULL.');
      return true;
    }
    removeItem(sim.inv, 'battery', 1);
    sim.battery = Math.min(100, sim.battery + 50);
    sim.toast('BATTERY IN.');
    sim.events.push({ t: 'sfx', s: 'click' });
    return true;
  }
  if (stack.id === 'glow') {
    removeItem(sim.inv, 'glow', 1);
    sim.glow = Math.max(sim.glow, 48);
    sim.toast('THE STICK HISSES.');
    sim.events.push({ t: 'sfx', s: 'click' });
    return true;
  }
  if (stack.id === 'tent' || stack.id === 'camp' || stack.id === 'rtent') {
    return place(sim, stack.id);
  }
  if (stack.id === 'flashlight') {
    toggleLight(sim);
    return true;
  }
  sim.toast(def.blurb);
  return true;
}

function place(sim: Sim, kind: Building['kind']): boolean {
  const dir = DIRS[sim.face] ?? [0, 1];
  const tx = Math.floor((sim.x + dir[0] * 16) / TILE);
  const ty = Math.floor((sim.y + dir[1] * 16) / TILE);
  if (isVillageTile(tx, ty)) {
    sim.toast('BUILD THAT PAST THE GATES.');
    return true;
  }
  if (solidAt(tx, ty, sim.clock) || !structuralWalk(tx, ty)) {
    sim.toast('NOT ON THAT.');
    return true;
  }
  if (allBuildings(sim).some((b) => b.tx === tx && b.ty === ty)) {
    sim.toast('SOMETHING IS ALREADY THERE.');
    return true;
  }
  if (sim.buildings.length >= 60) {
    sim.toast('YOU HAVE ENOUGH CAMPS.');
    return true;
  }
  removeItem(sim.inv, kind, 1);
  const built: Building = { kind, tx, ty };
  sim.buildings.push(built);
  sim.outPlaces.push(built);
  sim.toast(kind === 'camp' ? 'THE FIRE CATCHES. HOUNDS WILL NOTICE.' : 'THE TENT GOES UP.');
  sim.events.push({ t: 'sfx', s: 'place' });
  return true;
}

function allBuildings(sim: Sim): Building[] {
  return sim.buildings.concat(sim.remoteBuildings);
}

function nearKind(sim: Sim, kind: Building['kind'], radius: number): boolean {
  for (const b of allBuildings(sim)) {
    if (b.kind !== kind) continue;
    const x = b.tx * TILE + TILE / 2;
    const y = b.ty * TILE + TILE / 2;
    if (Math.hypot(sim.x - x, sim.y - y) <= radius) return true;
  }
  return false;
}

function nearTile(sim: Sim, tile: number, extra: number): boolean {
  const tx = Math.floor(sim.x / TILE);
  const ty = Math.floor(sim.y / TILE);
  for (let y = -extra; y <= extra; y++) {
    for (let x = -extra; x <= extra; x++) {
      if (tileAt(tx + x, ty + y) === tile) {
        if (extra === 0) return Math.hypot(sim.x - (tx + 0.5) * TILE, sim.y - (ty + 0.5) * TILE) < 14 || (x === 0 && y === 0);
        const cx = (tx + x) * TILE + TILE / 2;
        const cy = (ty + y) * TILE + TILE / 2;
        if (Math.hypot(sim.x - cx, sim.y - cy) < TILE * (extra + 0.8)) return true;
      }
    }
  }
  return false;
}

function swing(sim: Sim) {
  if (sim.attackCd > 0) return;
  const held = sim.gear.hand ? ITEMS[sim.gear.hand] : null;
  const gun = Boolean(held?.gun);
  if (gun && held?.ammo && countItem(sim.inv, held.ammo) <= 0) {
    sim.toast('NO AMMO.');
    sim.events.push({ t: 'sfx', s: 'click' });
    sim.attackCd = 0.35;
    return;
  }
  if (gun && held?.ammo) {
    removeItem(sim.inv, held.ammo, 1);
    sim.noise = 1;
    sim.muzzle = 0.045;
  }
  sim.attackCd = gun ? 0.48 : 0.4;
  sim.attackPose = 0.2;
  const dmg = held?.damage ?? 2;
  const reach = held?.reach ?? 16;
  sim.events.push({ t: 'sfx', s: gun ? 'shot' : held ? 'swing' : 'fist' });
  for (const monster of [...sim.monsters]) {
    if (!inFront(sim, monster.x, monster.y, reach)) continue;
    if (!sim.authority) {
      sim.outHits.push({ uid: monster.uid, dmg, x: sim.x, y: sim.y });
      sim.events.push({ t: 'sfx', s: 'hit' });
      continue;
    }
    monster.hp -= dmg;
    sim.events.push({ t: 'sfx', s: 'hit' });
    if (monster.hp <= 0) killMonster(sim, monster);
  }
}

export function damageMonster(sim: Sim, uid: string, dmg: number, x: number, y: number): boolean {
  const monster = sim.monsters.find((m) => m.uid === uid);
  if (!monster || monster.hp <= 0) return false;
  if (Math.hypot(monster.x - x, monster.y - y) > 220) return false;
  monster.hp -= Math.max(1, Math.min(36, dmg));
  if (monster.hp <= 0) killMonster(sim, monster);
  return true;
}

function inFront(sim: Sim, x: number, y: number, reach: number): boolean {
  const dx = x - sim.x;
  const dy = y - sim.y;
  if (Math.hypot(dx, dy) > reach) return false;
  const dir = DIRS[sim.face] ?? [0, 1];
  return dx * dir[0] + dy * dir[1] > -2;
}

function killMonster(sim: Sim, monster: Monster) {
  const idx = sim.monsters.indexOf(monster);
  if (idx < 0) return;
  sim.monsters.splice(idx, 1);
  const def = monsterById(monster.kind);
  sim.kills += 1;
  sim.score += 4 + monster.ring;
  sim.seen.add(def.id);
  sim.toast(`${def.name} GOES STILL.`);
  sim.events.push({ t: 'sfx', s: 'die' });
  if (def.bonus === 'battery') giveDrop(sim, 'battery', 1, monster.x, monster.y);
  const loot = killLoot(monster.ring, Math.random());
  if (loot) giveDrop(sim, loot.item, loot.n, monster.x + 6, monster.y);
}

function killLoot(ring: number, roll: number): { item: ItemId; n: number } | null {
  if (roll < 0.22) return { item: 'ticket', n: 1 };
  if (roll < 0.4) return { item: ring > 4 ? 'metal' : 'cloth', n: 1 };
  if (roll < 0.55) return { item: 'wood', n: 1 };
  if (roll < 0.68) return { item: 'carpet', n: 1 };
  if (roll < 0.78) return { item: 'tape', n: 1 };
  if (roll < 0.88 && ring > 2) return { item: 'battery', n: 1 };
  if (roll < 0.95) return { item: 'ration', n: 1 };
  return null;
}

function giveDrop(sim: Sim, item: ItemId, n: number, x: number, y: number) {
  const drop: Drop = { id: `d${sim.dropSeq++}`, item, n, x, y };
  sim.drops.push(drop);
  sim.outDrops.push(drop);
  if (sim.drops.length > 40) sim.drops.shift();
}

function markVision(sim: Sim) {
  const village = inVillage(sim);
  const dim = village ? 0 : powerDim(sim.clock);
  const radius = sightTiles(sim.lightOn, sim.glow > 0 || nearKind(sim, 'camp', 52), village, dim);
  const tx = Math.floor(sim.x / TILE);
  const ty = Math.floor(sim.y / TILE);
  const reach = Math.ceil(radius);
  let fresh = 0;
  for (let y = -reach; y <= reach; y++) {
    for (let x = -reach; x <= reach; x++) {
      if (Math.hypot(x, y) > radius) continue;
      const key = `${chunkOfTile(tx + x)},${chunkOfTile(ty + y)}`;
      let bits = sim.explored.get(key);
      if (!bits) {
        bits = emptyBits();
        sim.explored.set(key, bits);
      }
      const lx = ((tx + x) % CHUNK + CHUNK) % CHUNK;
      const ly = ((ty + y) % CHUNK + CHUNK) % CHUNK;
      const bit = ly * CHUNK + lx;
      if (!bitGet(bits, bit)) {
        bitSet(bits, bit);
        fresh++;
      }
    }
  }
  sim.tileAcc += fresh;
  while (sim.tileAcc >= 6) {
    sim.score += 1;
    sim.tileAcc -= 6;
  }
  const ck = `${chunkOfTile(tx)},${chunkOfTile(ty)}`;
  if (!sim.visited.has(ck)) {
    sim.visited.add(ck);
    sim.score += ringHere(sim) === 0 ? 2 : 12;
    sim.mood = moodName(chunkOfTile(tx), chunkOfTile(ty));
    sim.moodT = 2.4;
  }
}

function noteMonsters(sim: Sim) {
  const radius = sightTiles(sim.lightOn, sim.glow > 0, inVillage(sim), inVillage(sim) ? 0 : powerDim(sim.clock)) * TILE;
  for (const monster of sim.monsters) {
    if (Math.hypot(monster.x - sim.x, monster.y - sim.y) <= radius + 8) sim.seen.add(monster.kind);
  }
}

function playerDamage(sim: Sim, dt: number) {
  if (sim.invuln > 0) return;
  for (const monster of [...sim.monsters]) {
    const def = monsterById(monster.kind);
    const dist = Math.hypot(monster.x - sim.x, monster.y - sim.y);
    if (def.sanity > 0 && dist < 3.2 * TILE) sim.sanity = Math.max(0, sim.sanity - def.sanity * dt);
    if (monster.snatch) {
      monster.snatch = false;
      for (const id of ['ration', 'almond', 'moldy'] as ItemId[]) {
        if (countItem(sim.inv, id) <= 0) continue;
        removeItem(sim.inv, id, 1);
        sim.toast('SOMETHING TOOK YOUR FOOD.');
        break;
      }
    }
    if (sim.hurtCd > 0) continue;
    if (dist < def.radius + 6) {
      const raw = Math.max(1, Math.round(def.damage * (1 + monster.ring * 0.08)));
      const dmg = mitigate(raw, sim.gear);
      sim.hp -= dmg;
      sim.hurtCd = 0.65;
      sim.sanity = Math.max(0, sim.sanity - 4);
      sim.events.push({ t: 'hurt' });
      sim.events.push({ t: 'sfx', s: 'hurt' });
      break;
    }
  }
}

function checkUnlocks(sim: Sim) {
  for (const row of UNLOCKS) {
    if (sim.score < row.score || sim.unlocks.has(row.id)) continue;
    sim.unlocks.add(row.id);
    sim.events.push({ t: 'unlock', name: row.name });
    sim.toast(`UNLOCKED ${row.name}.`);
  }
}

function hints(sim: Sim, dt: number) {
  if (sim.hint >= HINTS.length) {
    sim.hintShow = 0;
    return;
  }
  if (sim.hintShow > 0) {
    sim.hintShow -= dt;
    if (sim.hintShow <= 0) sim.hintGap = 2.2;
    return;
  }
  sim.hintGap -= dt;
  if (sim.hintGap <= 0) {
    sim.hint += 1;
    sim.hintShow = 5;
  }
}

export function currentHint(sim: Sim): string {
  if (sim.hintShow <= 0 || sim.hint >= HINTS.length) return '';
  return HINTS[sim.hint] ?? '';
}

function die(sim: Sim) {
  sim.dead = true;
  sim.hp = 0;
  sim.lightOn = false;
  const dropped = halfMaterials(sim.inv);
  for (const row of dropped) giveDrop(sim, row.id, row.n, sim.x, sim.y);
  sim.events.push({ t: 'dead' });
  sim.events.push({ t: 'sfx', s: 'dead' });
}

export function respawn(sim: Sim) {
  sim.dead = false;
  sim.x = SPAWN.x;
  sim.y = SPAWN.y;
  sim.vx = 0;
  sim.vy = 0;
  sim.hp = 100;
  sim.hunger = 72;
  sim.sanity = 58;
  sim.invuln = 2.6;
  sim.timeAlive = 0;
  sim.toast('YOU WAKE ON A COUCH YOU DO NOT REMEMBER.');
}

function runMonsters(sim: Sim, dt: number) {
  const fires = allBuildings(sim)
    .filter((b) => b.kind === 'camp')
    .map((b) => ({ x: b.tx * TILE + TILE / 2, y: b.ty * TILE + TILE / 2 }));
  const slows = allBuildings(sim)
    .filter((b) => b.kind === 'rtent')
    .map((b) => ({ x: b.tx * TILE + TILE / 2, y: b.ty * TILE + TILE / 2 }));
  const ctxBase = {
    dt,
    time: sim.time,
    px: sim.x,
    py: sim.y,
    pvx: sim.vx,
    pvy: sim.vy,
    face: sim.face,
    light: sim.lightOn || sim.glow > 0,
    sanity: sim.sanity,
    history: sim.history,
    fires,
    rng: Math.random,
    noise: Math.max(sim.noise, Math.hypot(sim.vx, sim.vy) > WALK_SPEED + 8 ? 1 : 0.25),
    solid: (tx: number, ty: number) => solidAt(tx, ty, sim.clock) || isVillageTile(tx, ty),
    move: (x: number, y: number, dx: number, dy: number) => {
      const moved = moveBody(x - 5, y - 5, 10, 10, dx, dy, sim.clock, true);
      return { x: moved.x + 5, y: moved.y + 5 };
    },
  };
  for (const monster of sim.monsters) {
    let speedScale = 1;
    for (const zone of slows) {
      if (Math.hypot(monster.x - zone.x, monster.y - zone.y) < 52) speedScale = 0.45;
    }
    const scaled = speedScale === 1 ? ctxBase : { ...ctxBase, dt: dt * speedScale };
    stepMonster(monster, scaled);
  }
  separate(sim, dt);
  sim.spawnTimer -= dt;
  if (sim.spawnTimer <= 0) {
    sim.spawnTimer = ringHere(sim) <= 3 ? 9 : 6.5;
    trySpawn(sim);
  }
  const keep: Monster[] = [];
  for (const monster of sim.monsters) {
    let near = Math.hypot(monster.x - sim.x, monster.y - sim.y);
    for (const remote of sim.remotes) near = Math.min(near, Math.hypot(monster.x - remote.x, monster.y - remote.y));
    if (near < 34 * TILE) keep.push(monster);
  }
  sim.monsters = keep;
  sim.creakScan -= dt;
  if (sim.creakScan <= 0) {
    sim.creakScan = 0.35;
    scanCreaks(sim);
  }
}

function separate(sim: Sim, dt: number) {
  for (let i = 0; i < sim.monsters.length; i++) {
    for (let j = i + 1; j < sim.monsters.length; j++) {
      const a = sim.monsters[i];
      const b = sim.monsters[j];
      if (!a || !b || a.netX != null || b.netX != null) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 0.001;
      if (d > 12) continue;
      const push = ((12 - d) * 0.5 * dt * 30) / d;
      const am = moveBody(a.x - 5, a.y - 5, 10, 10, -dx * push, -dy * push, sim.clock, true);
      const bm = moveBody(b.x - 5, b.y - 5, 10, 10, dx * push, dy * push, sim.clock, true);
      a.x = am.x + 5;
      a.y = am.y + 5;
      b.x = bm.x + 5;
      b.y = bm.y + 5;
    }
  }
}

function guards(sim: Sim, dt: number) {
  const blocked = (tx: number, ty: number) => solidAt(tx, ty, sim.clock);
  for (const guard of sim.guards) {
    guard.cd -= dt;
    guard.leg += dt;
    let best: Monster | null = null;
    let bestD = 1e9;
    for (const monster of sim.monsters) {
      const dist = Math.hypot(monster.x - guard.x, monster.y - guard.y);
      const see = dist < 9 * TILE && lineOfSight(guard.x, guard.y, monster.x, monster.y, blocked);
      const inside = isVillageTile(Math.floor(monster.x / TILE), Math.floor(monster.y / TILE));
      if ((see || inside) && dist < bestD) {
        best = monster;
        bestD = dist;
      }
    }
    if (best) {
      guard.state = 'engage';
      guard.tx = best.x;
      guard.ty = best.y;
      if (guard.cd <= 0 && bestD < 8 * TILE) {
        guard.cd = 0.7;
        if (sim.authority) {
          best.hp -= 16;
          if (best.hp <= 0) killMonster(sim, best);
        }
        sim.shots.push({ x: guard.x, y: guard.y - 6, tx: best.x, ty: best.y, age: 0 });
        sim.events.push({ t: 'sfx', s: 'shot' });
      }
    } else if (Math.hypot(guard.x - guard.homeX, guard.y - guard.homeY) > 10) {
      guard.state = 'return';
      guard.tx = guard.homeX;
      guard.ty = guard.homeY;
    } else if (guard.leg > 3.2) {
      guard.leg = 0;
      guard.state = 'patrol';
      const ang = (guard.homeX + guard.homeY + sim.time) * 0.7;
      guard.tx = guard.homeX + Math.cos(ang) * 18;
      guard.ty = guard.homeY + Math.sin(ang) * 10;
    } else guard.state = 'post';
    if (guard.state === 'post') continue;
    const gx = Math.floor(guard.x / TILE);
    const gy = Math.floor(guard.y / TILE);
    const path = findPath(gx, gy, Math.floor(guard.tx / TILE), Math.floor(guard.ty / TILE), (x, y) => !blocked(x, y));
    const step = path[0];
    const destX = step ? step.x * TILE + TILE / 2 : guard.tx;
    const destY = step ? step.y * TILE + TILE / 2 : guard.ty;
    const dx = destX - guard.x;
    const dy = destY - guard.y;
    const len = Math.hypot(dx, dy) || 1;
    const spd = (guard.state === 'engage' ? 70 : 36) * dt;
    const moved = moveBody(guard.x - 4, guard.y - 4, 8, 8, (dx / len) * spd, (dy / len) * spd, sim.clock, false);
    guard.x = moved.x + 4;
    guard.y = moved.y + 4;
  }
}

export function equipSelected(sim: Sim): boolean {
  const stack = sim.inv[sim.hot];
  if (!stack) return false;
  const slot = equipSlot(stack.id);
  if (!slot) {
    sim.toast('THAT DOES NOT EQUIP.');
    return false;
  }
  const prev = sim.gear[slot];
  removeItem(sim.inv, stack.id, 1);
  sim.gear[slot] = stack.id;
  if (prev) addItem(sim.inv, prev, 1);
  sim.toast(`EQUIPPED ${ITEMS[stack.id].name}.`);
  sim.events.push({ t: 'sfx', s: 'click' });
  return true;
}

function trySpawn(sim: Sim) {
  const ring = ringHere(sim);
  const cap = ring <= 2 ? 1 : ring <= 6 ? 3 : 7;
  if (inVillage(sim) || sim.monsters.length >= cap) return;
  if (ring <= 2 && Math.random() > 0.28) return;
  if (ring <= 0) return;
  let def = pickMonster(ring, Math.random());
  const doppel = MONSTERS.find((m) => m.behavior === 'mirror');
  if (doppel && sim.sanity < 26 && ring >= 6 && !sim.monsters.some((m) => m.kind === doppel.id) && Math.random() < 0.2) {
    def = doppel;
  }
  if (!def) return;
  const sight = sightTiles(sim.lightOn, sim.glow > 0, false, powerDim(sim.clock)) * TILE;
  for (let attempt = 0; attempt < 8; attempt++) {
    const ang = Math.random() * Math.PI * 2;
    const dist = (8.5 + Math.random() * 5.5) * TILE;
    const x = sim.x + Math.cos(ang) * dist;
    const y = sim.y + Math.sin(ang) * dist;
    if (Math.hypot(x - sim.x, y - sim.y) < sight + 12) continue;
    const tx = Math.floor(x / TILE);
    const ty = Math.floor(y / TILE);
    if (isVillageTile(tx, ty) || solidAt(tx, ty, sim.clock)) continue;
    const monster = spawnMonster(def, tx * TILE + TILE / 2, ty * TILE + TILE / 2, ring, `m${sim.spawnSeq++}`, {
      name: sim.name,
      look: sim.look,
    });
    sim.monsters.push(monster);
    return;
  }
}

function scanCreaks(sim: Sim) {
  const tx = Math.floor(sim.x / TILE);
  const ty = Math.floor(sim.y / TILE);
  for (let y = -6; y <= 6; y++) {
    for (let x = -6; x <= 6; x++) {
      if (tileAt(tx + x, ty + y) !== Tile.Living) continue;
      const state = livingState(tx + x, ty + y, sim.clock);
      const key = `${tx + x},${ty + y}`;
      if (state.phase === 'creak') {
        if (!sim.creaked.has(key)) {
          sim.creaked.add(key);
          sim.events.push({ t: 'sfx', s: 'creak' });
        }
      } else sim.creaked.delete(key);
    }
  }
}

export function tryCraft(sim: Sim, recipeId: string): boolean {
  const ok = craft(sim.inv, recipeId, sim.unlocks);
  if (ok) {
    sim.toast('CRAFTED.');
    sim.events.push({ t: 'sfx', s: 'craft' });
  } else sim.toast('MISSING PIECES.');
  return ok;
}

export function tryBuy(sim: Sim, id: ItemId): boolean {
  const ok = buyItem(sim.inv, id);
  sim.toast(ok ? 'CAROL NODS.' : 'NOT ENOUGH TICKETS.');
  if (ok) sim.events.push({ t: 'sfx', s: 'coin' });
  return ok;
}

export function trySell(sim: Sim, id: ItemId): boolean {
  const ok = sellItem(sim.inv, id);
  sim.toast(ok ? 'CAROL TAKES IT.' : 'SHE DOES NOT WANT THAT.');
  if (ok) sim.events.push({ t: 'sfx', s: 'coin' });
  return ok;
}

export function swapInv(sim: Sim, a: number, b: number) {
  swapSlots(sim.inv, a, b);
}

export function seenTile(sim: Sim, tx: number, ty: number): boolean {
  const cx = chunkOfTile(tx);
  const cy = chunkOfTile(ty);
  const bits = sim.explored.get(`${cx},${cy}`);
  if (!bits) return false;
  const lx = ((tx % CHUNK) + CHUNK) % CHUNK;
  const ly = ((ty % CHUNK) + CHUNK) % CHUNK;
  return bitGet(bits, ly * CHUNK + lx) === 1;
}

export function hatOptions(sim: Sim): number[] {
  const hats = [0];
  if (sim.unlocks.has('bandana')) hats.push(1);
  if (sim.unlocks.has('hat')) hats.push(2);
  if (sim.unlocks.has('coat')) hats.push(3);
  if (sim.unlocks.has('eyes')) hats.push(4);
  return hats;
}

function clamp(v: number, a: number, b: number): number {
  return Math.min(b, Math.max(a, v));
}

export function claimId(sim: Sim, id: string) {
  sim.picked.add(id);
  sim.drops = sim.drops.filter((d) => d.id !== id);
}

export function addRemoteDrop(sim: Sim, drop: Drop) {
  if (sim.picked.has(drop.id) || sim.drops.some((d) => d.id === drop.id)) return;
  sim.drops.push(drop);
}
