import { sanitizeName } from './names';
import { lookFromNet, lookToNet, type Look } from './types';

/**
 * No game server. Clients share one public MQTT room and elect a host.
 *
 * Terrain is deterministic, so it is never synced. The host simulates monsters.
 * Everyone is trusted for their own body. The cap is 200 so a crowded hall
 * cannot grow without bound on a free public broker. See the README.
 */
export const MAX_PLAYERS = 200;
export const LOBBY_TOPIC = 'minibackrooms/lobby';
export const REGION = 4;
const POS_LIMIT = 1_000_000;
const STALE_MS = 5000;

export function regionOfChunk(cx: number, cy: number): { rx: number; ry: number } {
  return { rx: Math.floor(cx / REGION), ry: Math.floor(cy / REGION) };
}

export function regionTopic(rx: number, ry: number): string {
  return `minibackrooms/r/${rx}/${ry}`;
}

export function nearbyRegions(rx: number, ry: number): { rx: number; ry: number }[] {
  const out: { rx: number; ry: number }[] = [];
  for (let y = -1; y <= 1; y++) {
    for (let x = -1; x <= 1; x++) out.push({ rx: rx + x, ry: ry + y });
  }
  return out;
}

export function moveHz(playerCount: number): number {
  if (playerCount > 80) return 1;
  if (playerCount > 30) return 2;
  return 4;
}

export function electHost(ids: string[]): string | null {
  if (!ids.length) return null;
  return [...ids].sort()[0] ?? null;
}

export function rejectedIds(members: { id: string; since: number }[]): string[] {
  if (members.length <= MAX_PLAYERS) return [];
  const sorted = [...members].sort((a, b) => a.since - b.since || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return sorted.slice(MAX_PLAYERS).map((m) => m.id);
}

export interface MonsterSnap {
  uid: string;
  kind: number;
  x: number;
  y: number;
  hp: number;
  facing: number;
  mode: string;
  name: string;
  look: number[];
}

export interface SnapPlayer {
  id: string;
  x: number;
  y: number;
  face: number;
  hp: number;
  light: number;
  u: number;
}

export type NetMsg =
  | { t: 'hb'; id: string; since: number; name: string; score: number; x: number; y: number; face: number; hp: number; light: number; look: number[]; peer: string; n: number }
  | { t: 'mv'; id: string; x: number; y: number; face: number; hp: number; light: number; u: number; n: number }
  | { t: 'snap'; id: string; n: number; players: SnapPlayer[]; monsters: MonsterSnap[] }
  | { t: 'place'; id: string; n: number; kind: string; tx: number; ty: number }
  | { t: 'pk'; id: string; n: number; pick: string }
  | { t: 'hit'; id: string; n: number; uid: string; dmg: number; x: number; y: number }
  | { t: 'drop'; id: string; n: number; dropId: string; item: string; qty: number; x: number; y: number }
  | { t: 'full'; id: string; n: number; who: string }
  | { t: 'bye'; id: string; n: number };

export function mapBlips<T extends { kind: string }>(list: T[]): T[] {
  return list.filter((e) => e.kind !== 'monster');
}

export function leaderboard(rows: { name: string; score: number }[]): { name: string; score: number }[] {
  return [...rows].sort((a, b) => b.score - a.score).slice(0, 8);
}

export function packSnap(players: SnapPlayer[], monsters: MonsterSnap[], originX: number, originY: number): { players: SnapPlayer[]; monsters: MonsterSnap[] } {
  const d = (x: number, y: number) => (x - originX) ** 2 + (y - originY) ** 2;
  return {
    players: [...players].sort((a, b) => d(a.x, a.y) - d(b.x, b.y)).slice(0, 40),
    monsters: [...monsters].sort((a, b) => d(a.x, a.y) - d(b.x, b.y)).slice(0, 30),
  };
}

function finite(v: unknown, limit = POS_LIMIT): number | null {
  if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > limit) return null;
  return v;
}

function idOk(v: unknown): string | null {
  if (typeof v !== 'string' || v.length < 1 || v.length > 24) return null;
  if (!/^[a-zA-Z0-9_-]+$/.test(v)) return null;
  return v;
}

function seqOk(v: unknown): number | null {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 1e15) return null;
  return v;
}

export function parseMsg(raw: unknown): NetMsg | null {
  let value = raw;
  if (typeof raw === 'string') {
    if (raw.length > 12000) return null;
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object') return null;
  const msg = value as Record<string, unknown>;
  const id = idOk(msg.id);
  const n = seqOk(msg.n);
  if (!id || n == null || typeof msg.t !== 'string') return null;
  if (msg.t === 'bye') return { t: 'bye', id, n };
  if (msg.t === 'full') {
    const who = idOk(msg.who);
    if (!who) return null;
    return { t: 'full', id, n, who };
  }
  if (msg.t === 'hb') {
    const x = finite(msg.x);
    const y = finite(msg.y);
    const since = finite(msg.since, 1e15);
    const score = finite(msg.score, 1e9);
    const face = finite(msg.face, 8);
    const hp = finite(msg.hp, 500);
    if (x == null || y == null || since == null || score == null || face == null || hp == null) return null;
    const peer = typeof msg.peer === 'string' ? msg.peer.slice(0, 32) : '';
    return {
      t: 'hb',
      id,
      n,
      since,
      name: sanitizeName(typeof msg.name === 'string' ? msg.name : 'WANDERER'),
      score: Math.max(0, score),
      x,
      y,
      face: Math.floor(face),
      hp,
      light: msg.light ? 1 : 0,
      look: lookToNet(lookFromNet(msg.look)),
      peer,
    };
  }
  if (msg.t === 'mv') {
    const x = finite(msg.x);
    const y = finite(msg.y);
    const u = finite(msg.u, 1e15);
    const face = finite(msg.face, 8);
    const hp = finite(msg.hp, 500);
    if (x == null || y == null || u == null || face == null || hp == null) return null;
    return { t: 'mv', id, n, x, y, u, face: Math.floor(face), hp, light: msg.light ? 1 : 0 };
  }
  if (msg.t === 'snap') {
    if (!Array.isArray(msg.players) || !Array.isArray(msg.monsters)) return null;
    const players: SnapPlayer[] = [];
    for (const row of msg.players.slice(0, 40)) {
      if (!row || typeof row !== 'object') continue;
      const p = row as Record<string, unknown>;
      const pid = idOk(p.id);
      const x = finite(p.x);
      const y = finite(p.y);
      const u = finite(p.u, 1e15);
      const face = finite(p.face, 8);
      const hp = finite(p.hp, 500);
      if (!pid || x == null || y == null || u == null || face == null || hp == null) continue;
      players.push({ id: pid, x, y, u, face: Math.floor(face), hp, light: p.light ? 1 : 0 });
    }
    const monsters: MonsterSnap[] = [];
    for (const row of msg.monsters.slice(0, 30)) {
      if (!row || typeof row !== 'object') continue;
      const m = row as Record<string, unknown>;
      const uid = idOk(m.uid);
      const x = finite(m.x);
      const y = finite(m.y);
      const kind = finite(m.kind, 39);
      const hp = finite(m.hp, 5000);
      const facing = finite(m.facing, 8);
      if (!uid || x == null || y == null || kind == null || hp == null || facing == null) continue;
      const mode = typeof m.mode === 'string' ? m.mode.slice(0, 12) : 'idle';
      monsters.push({
        uid,
        kind: Math.floor(kind),
        x,
        y,
        hp: Math.max(0, hp),
        facing: Math.floor(facing),
        mode,
        name: sanitizeName(typeof m.name === 'string' ? m.name : 'THING'),
        look: lookToNet(lookFromNet(m.look)),
      });
    }
    return { t: 'snap', id, n, players, monsters };
  }
  if (msg.t === 'place') {
    const tx = finite(msg.tx, 1e6);
    const ty = finite(msg.ty, 1e6);
    if (tx == null || ty == null) return null;
    if (msg.kind !== 'tent' && msg.kind !== 'camp' && msg.kind !== 'rtent') return null;
    return { t: 'place', id, n, kind: msg.kind, tx: Math.floor(tx), ty: Math.floor(ty) };
  }
  if (msg.t === 'pk') {
    if (typeof msg.pick !== 'string' || msg.pick.length < 1 || msg.pick.length > 32) return null;
    return { t: 'pk', id, n, pick: msg.pick };
  }
  if (msg.t === 'hit') {
    const uid = idOk(msg.uid);
    const dmg = finite(msg.dmg, 40);
    const x = finite(msg.x);
    const y = finite(msg.y);
    if (!uid || dmg == null || x == null || y == null) return null;
    return { t: 'hit', id, n, uid, dmg: Math.max(1, Math.min(36, dmg)), x, y };
  }
  if (msg.t === 'drop') {
    const dropId = idOk(msg.dropId);
    const x = finite(msg.x);
    const y = finite(msg.y);
    const qty = finite(msg.qty, 99);
    if (!dropId || x == null || y == null || qty == null || typeof msg.item !== 'string' || msg.item.length > 16) return null;
    return { t: 'drop', id, n, dropId, item: msg.item, qty: Math.max(1, Math.floor(qty)), x, y };
  }
  return null;
}

export interface Remote {
  id: string;
  since: number;
  name: string;
  score: number;
  x: number;
  y: number;
  face: number;
  hp: number;
  light: boolean;
  look: Look;
  seen: number;
  u: number;
  peer: string;
}

export interface RemoteBuild {
  id: string;
  kind: string;
  tx: number;
  ty: number;
}

export interface RemoteDrop {
  id: string;
  item: string;
  n: number;
  x: number;
  y: number;
}

export class Room {
  readonly selfId: string;
  since: number;
  peers = new Map<string, Remote>();
  hostId: string;
  rejected = false;
  monsters: MonsterSnap[] = [];
  buildings: RemoteBuild[] = [];
  claims = new Set<string>();
  drops: RemoteDrop[] = [];
  hits: { id: string; uid: string; dmg: number; x: number; y: number }[] = [];
  applied = 0;
  private seenN = new Map<string, number>();

  constructor(selfId: string, since: number) {
    this.selfId = selfId;
    this.since = since;
    this.hostId = selfId;
  }

  /** True when this sender is the elected host and may publish monsters. */
  acceptsMonstersFrom(from: string): boolean {
    return from === this.hostId && this.hostId !== '';
  }

  tick(now: number) {
    for (const [id, peer] of this.peers) {
      if (now - peer.seen >= STALE_MS) this.peers.delete(id);
    }
    this.recompute(now);
  }

  handle(msg: NetMsg, now: number) {
    if (msg.id === this.selfId) return;
    const last = this.seenN.get(msg.id) ?? -1;
    if (msg.n <= last) return;
    this.seenN.set(msg.id, msg.n);
    this.applied++;
    if (msg.t === 'hb') {
      const prev = this.peers.get(msg.id);
      const keepMove = Boolean(prev && prev.u > 0);
      this.peers.set(msg.id, {
        id: msg.id,
        since: msg.since,
        name: msg.name,
        score: msg.score,
        x: keepMove && prev ? prev.x : msg.x,
        y: keepMove && prev ? prev.y : msg.y,
        face: keepMove && prev ? prev.face : msg.face,
        hp: msg.hp,
        light: msg.light === 1,
        look: lookFromNet(msg.look),
        seen: now,
        u: prev?.u ?? 0,
        peer: msg.peer,
      });
    } else if (msg.t === 'mv') {
      const peer = this.peers.get(msg.id);
      if (peer && msg.u >= peer.u) {
        peer.x = msg.x;
        peer.y = msg.y;
        peer.face = msg.face;
        peer.hp = msg.hp;
        peer.light = msg.light === 1;
        peer.u = msg.u;
        peer.seen = now;
      }
    } else if (msg.t === 'snap') {
      if (this.acceptsMonstersFrom(msg.id)) {
        for (const pl of msg.players) {
          if (pl.id === this.selfId) continue;
          const peer = this.peers.get(pl.id);
          if (!peer) continue;
          if (pl.u >= peer.u) {
            peer.x = pl.x;
            peer.y = pl.y;
            peer.face = pl.face;
            peer.hp = pl.hp;
            peer.light = pl.light === 1;
            peer.u = pl.u;
            peer.seen = now;
          }
        }
        this.monsters = msg.monsters;
      }
    } else if (msg.t === 'place') {
      if (!this.buildings.some((b) => b.tx === msg.tx && b.ty === msg.ty)) {
        this.buildings.push({ id: msg.id, kind: msg.kind, tx: msg.tx, ty: msg.ty });
      }
    } else if (msg.t === 'pk') {
      this.claims.add(msg.pick);
      this.drops = this.drops.filter((d) => d.id !== msg.pick);
    } else if (msg.t === 'drop') {
      if (msg.id === this.hostId && !this.claims.has(msg.dropId) && !this.drops.some((d) => d.id === msg.dropId)) {
        this.drops.push({ id: msg.dropId, item: msg.item, n: msg.qty, x: msg.x, y: msg.y });
      }
    } else if (msg.t === 'hit') {
      this.hits.push({ id: msg.id, uid: msg.uid, dmg: msg.dmg, x: msg.x, y: msg.y });
    } else if (msg.t === 'full') {
      if (msg.who === this.selfId) this.rejected = true;
    } else if (msg.t === 'bye') {
      this.peers.delete(msg.id);
    }
    this.recompute(now);
  }

  private fresh(now: number): Remote[] {
    return [...this.peers.values()].filter((p) => now - p.seen < STALE_MS);
  }

  private recompute(now: number) {
    const live = this.fresh(now);
    const members = [{ id: this.selfId, since: this.since }, ...live.map((p) => ({ id: p.id, since: p.since }))];
    const bad = new Set(rejectedIds(members));
    if (bad.has(this.selfId)) this.rejected = true;
    const admitted = members.filter((m) => !bad.has(m.id)).map((m) => m.id);
    this.hostId = electHost(admitted) ?? this.selfId;
  }

  get population(): number {
    return (this.rejected ? 0 : 1) + this.peers.size;
  }
}
