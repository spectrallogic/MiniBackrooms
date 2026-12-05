import { INV_SIZE, emptyGear, emptyInv, equipSlot, isItemId, starterInv, type Gear, type Inventory, type ItemId } from './items';
import { funnyName, sanitizeName } from './names';
import { WORLD_SEED } from './rng';
import { clampLook, type Look } from './types';
import { CHUNK, SPAWN, chunkOfTile, localOfTile } from './world';

export interface Kv {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class MemoryKv implements Kv {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

export interface BuildingSave {
  kind: string;
  tx: number;
  ty: number;
}

export interface DropSave {
  id: string;
  item: string;
  n: number;
  x: number;
  y: number;
}

export interface SaveV1 {
  v: 1 | 2;
  slot: 0 | 1 | 2;
  seed: number;
  name: string;
  look: Look;
  x: number;
  y: number;
  hp: number;
  hunger: number;
  sanity: number;
  battery: number;
  stamina: number;
  lightOn: boolean;
  gear: Gear;
  score: number;
  bestDist: number;
  timeAlive: number;
  totalTime: number;
  kills: number;
  inv: Inventory;
  hot: number;
  explored: Record<string, string>;
  picked: string[];
  buildings: BuildingSave[];
  drops: DropSave[];
  unlocks: string[];
  seen: number[];
  hints: number;
  savedAt: number;
}

export interface Settings {
  music: number;
  sfx: number;
  reduceFlashing: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  music: 0.45,
  sfx: 0.65,
  reduceFlashing: true,
};

const SLOT = (slot: number) => `mb-slot-${slot}`;
export const SETTINGS_KEY = 'mb-settings';
export const ID_KEY = 'mb-id';

export function slotKey(slot: number): string {
  return SLOT(slot);
}

function bitsBytes(): number {
  return Math.ceil((CHUNK * CHUNK) / 8);
}

export function emptyBits(): Uint8Array {
  return new Uint8Array(bitsBytes());
}

export function bitGet(bits: Uint8Array, i: number): number {
  return ((bits[i >> 3] ?? 0) >> (i & 7)) & 1;
}

export function bitSet(bits: Uint8Array, i: number): void {
  const idx = i >> 3;
  bits[idx] = (bits[idx] ?? 0) | (1 << (i & 7));
}

export function bytesToB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i] ?? 0);
  return btoa(s);
}

export function b64ToBytes(text: string): Uint8Array | null {
  try {
    const bin = atob(text);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

export function decodeExplored(raw: Record<string, string> | undefined): Map<string, Uint8Array> {
  const map = new Map<string, Uint8Array>();
  if (!raw) return map;
  const need = bitsBytes();
  for (const [key, value] of Object.entries(raw)) {
    const bytes = b64ToBytes(value);
    if (!bytes || bytes.length !== need) continue;
    map.set(key, bytes);
  }
  return map;
}

export function encodeExplored(map: Map<string, Uint8Array>): Record<string, string> {
  const entries = [...map.entries()];
  if (entries.length > 800) {
    entries.sort((a, b) => distKey(b[0]) - distKey(a[0]));
    while (entries.length > 800) {
      const last = entries[entries.length - 1];
      if (!last || distKey(last[0]) <= 1) break;
      entries.pop();
    }
  }
  const out: Record<string, string> = {};
  for (const [key, bits] of entries) out[key] = bytesToB64(bits);
  return out;
}

function distKey(key: string): number {
  const [cx, cy] = key.split(',').map((n) => Number(n));
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) return 0;
  return Math.max(Math.abs(cx ?? 0), Math.abs(cy ?? 0));
}

function parseInv(raw: unknown): Inventory {
  const inv = emptyInv();
  if (!Array.isArray(raw)) return inv;
  for (let i = 0; i < INV_SIZE && i < raw.length; i++) {
    const s = raw[i] as { id?: unknown; n?: unknown } | null;
    if (!s || typeof s !== 'object' || typeof s.id !== 'string' || !isItemId(s.id)) continue;
    if (typeof s.n !== 'number' || !Number.isFinite(s.n)) continue;
    const id = s.id as ItemId;
    inv[i] = { id, n: Math.max(1, Math.min(99, Math.floor(s.n))) };
  }
  return inv;
}

export function newSave(slot: 0 | 1 | 2, name: string, look: Look): SaveV1 {
  return {
    v: 1,
    slot,
    seed: WORLD_SEED,
    name: sanitizeName(name || funnyName(slot + 3)),
    look: clampLook(look),
    x: SPAWN.x,
    y: SPAWN.y,
    hp: 100,
    hunger: 80,
    sanity: 90,
    battery: 70,
    stamina: 100,
    lightOn: false,
    gear: emptyGear(),
    score: 0,
    bestDist: 0,
    timeAlive: 0,
    totalTime: 0,
    kills: 0,
    inv: starterInv(),
    hot: 0,
    explored: {},
    picked: [],
    buildings: [],
    drops: [],
    unlocks: [],
    seen: [],
    hints: 0,
    savedAt: Date.now(),
  };
}

export function readSlot(kv: Kv, slot: number): SaveV1 | null {
  if (slot < 0 || slot > 2) return null;
  const text = kv.getItem(SLOT(slot));
  if (!text) return null;
  try {
    const raw = JSON.parse(text) as Partial<SaveV1>;
    if (!raw || (raw.v !== 1 && raw.v !== 2)) return null;
    const look = clampLook(raw.look ?? null);
    return {
      v: 2,
      slot: slot as 0 | 1 | 2,
      seed: WORLD_SEED,
      name: sanitizeName(typeof raw.name === 'string' ? raw.name : 'LOST GREG'),
      look,
      x: num(raw.x, SPAWN.x),
      y: num(raw.y, SPAWN.y),
      hp: clamp(num(raw.hp, 100), 0, 100),
      hunger: clamp(num(raw.hunger, 80), 0, 100),
      sanity: clamp(num(raw.sanity, 90), 0, 100),
      battery: clamp(num(raw.battery, 70), 0, 100),
      stamina: clamp(num(raw.stamina, 100), 0, 100),
      lightOn: Boolean(raw.lightOn),
      gear: parseGear(raw.gear),
      score: Math.max(0, num(raw.score, 0)),
      bestDist: Math.max(0, num(raw.bestDist, 0)),
      timeAlive: Math.max(0, num(raw.timeAlive, 0)),
      totalTime: Math.max(0, num(raw.totalTime, 0)),
      kills: Math.max(0, Math.floor(num(raw.kills, 0))),
      inv: parseInv(raw.inv),
      hot: clamp(Math.floor(num(raw.hot, 0)), 0, 4),
      explored: raw.explored && typeof raw.explored === 'object' ? raw.explored : {},
      picked: Array.isArray(raw.picked) ? raw.picked.filter((p) => typeof p === 'string').slice(0, 4000) : [],
      buildings: parseBuildings(raw.buildings),
      drops: parseDrops(raw.drops),
      unlocks: Array.isArray(raw.unlocks) ? raw.unlocks.filter((p) => typeof p === 'string').slice(0, 32) : [],
      seen: Array.isArray(raw.seen) ? raw.seen.filter((p) => typeof p === 'number').slice(0, 40) : [],
      hints: Math.max(0, Math.floor(num(raw.hints, 0))),
      savedAt: num(raw.savedAt, 0),
    };
  } catch {
    return null;
  }
}

function parseGear(raw: unknown): Gear {
  const gear = emptyGear();
  if (!raw || typeof raw !== 'object') return gear;
  const row = raw as Partial<Gear>;
  for (const slot of ['head', 'body', 'legs', 'hand'] as const) {
    const id = row[slot];
    if (typeof id === 'string' && isItemId(id) && equipSlot(id) === slot) gear[slot] = id;
  }
  return gear;
}

function parseBuildings(raw: unknown): BuildingSave[] {
  if (!Array.isArray(raw)) return [];
  const out: BuildingSave[] = [];
  for (const b of raw) {
    if (!b || typeof b !== 'object') continue;
    const row = b as BuildingSave;
    if (row.kind !== 'tent' && row.kind !== 'camp' && row.kind !== 'rtent') continue;
    if (!Number.isFinite(row.tx) || !Number.isFinite(row.ty)) continue;
    out.push({ kind: row.kind, tx: Math.floor(row.tx), ty: Math.floor(row.ty) });
    if (out.length >= 80) break;
  }
  return out;
}

function parseDrops(raw: unknown): DropSave[] {
  if (!Array.isArray(raw)) return [];
  const out: DropSave[] = [];
  for (const d of raw) {
    if (!d || typeof d !== 'object') continue;
    const row = d as DropSave;
    if (typeof row.id !== 'string' || typeof row.item !== 'string') continue;
    if (!isItemId(row.item)) continue;
    if (!Number.isFinite(row.x) || !Number.isFinite(row.y) || !Number.isFinite(row.n)) continue;
    out.push({ id: row.id.slice(0, 24), item: row.item, n: Math.max(1, Math.floor(row.n)), x: row.x, y: row.y });
    if (out.length >= 40) break;
  }
  return out;
}

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function clamp(v: number, a: number, b: number): number {
  return Math.min(b, Math.max(a, v));
}

export function writeSlot(kv: Kv, save: SaveV1): void {
  const copy: SaveV1 = { ...save, seed: WORLD_SEED, savedAt: Date.now(), explored: { ...save.explored } };
  kv.setItem(SLOT(save.slot), JSON.stringify(copy));
}

export function deleteSlot(kv: Kv, slot: number): void {
  kv.removeItem(SLOT(slot));
}

export function listSlots(kv: Kv): (SaveV1 | null)[] {
  return [0, 1, 2].map((slot) => readSlot(kv, slot));
}

export function readSettings(kv: Kv): Settings {
  const text = kv.getItem(SETTINGS_KEY);
  if (!text) return { ...DEFAULT_SETTINGS };
  try {
    const raw = JSON.parse(text) as Partial<Settings>;
    return {
      music: clamp(num(raw.music, DEFAULT_SETTINGS.music), 0, 1),
      sfx: clamp(num(raw.sfx, DEFAULT_SETTINGS.sfx), 0, 1),
      reduceFlashing: raw.reduceFlashing !== false,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function writeSettings(kv: Kv, settings: Settings): void {
  kv.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export function readPlayerId(kv: Kv): string {
  const existing = kv.getItem(ID_KEY);
  if (existing && /^[a-z0-9]{6,16}$/.test(existing)) return existing;
  const id = makePlayerId();
  kv.setItem(ID_KEY, id);
  return id;
}

export function makePlayerId(): string {
  const a = Math.random().toString(36).slice(2, 10);
  const b = Date.now().toString(36).slice(-4);
  return `${a}${b}`.replace(/[^a-z0-9]/g, 'x').slice(0, 12);
}

export function tileIndex(tx: number, ty: number): { key: string; bit: number } | null {
  const cx = chunkOfTile(tx);
  const cy = chunkOfTile(ty);
  const lx = localOfTile(tx);
  const ly = localOfTile(ty);
  if (lx < 0 || ly < 0 || lx >= CHUNK || ly >= CHUNK) return null;
  return { key: `${cx},${cy}`, bit: ly * CHUNK + lx };
}
