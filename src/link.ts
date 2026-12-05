import Peer, { type DataConnection } from 'peerjs';
import {
  LOBBY_TOPIC,
  nearbyRegions,
  parseMsg,
  regionOfChunk,
  regionTopic,
  Room,
  type NetMsg,
} from './netmsg';
import { Relay } from './relay';
import type { Sim } from './sim';
import { monsterSnaps } from './sim';
import { lookToNet } from './types';
import { TILE, chunkOfTile } from './world';

/**
 * Star plus a public relay. Heartbeats stay on MQTT so everyone can elect a host.
 * Moves prefer a WebRTC data channel to that host when it opens, and fall back to MQTT.
 */
export class Link {
  readonly room: Room;
  readonly netId: string;
  status = 'CONNECTING';
  peerId = '';
  private relay = new Relay();
  private peer: Peer | null = null;
  private conns = new Map<string, DataConnection>();
  private subs = new Set<string>();
  private seq = 1;
  private hostPeer = '';
  private triedHost = '';
  private webrtcUp = false;

  constructor(netId: string, since: number) {
    this.netId = netId;
    this.room = new Room(netId, since);
  }

  get connected(): boolean {
    return this.relay.connected;
  }

  get isHost(): boolean {
    return this.room.hostId === this.netId && !this.room.rejected;
  }

  async start(): Promise<void> {
    this.relay.onMessage = (payload) => this.ingest(payload.toString());
    try {
      await this.relay.connect();
      this.relay.subscribe(LOBBY_TOPIC);
      this.subs.add(LOBBY_TOPIC);
      this.status = `RELAY ${this.relay.label.toUpperCase()}`;
      this.openPeer();
    } catch (err) {
      this.status = 'OFFLINE';
      this.relay.lastError = err instanceof Error ? err.message : 'offline';
    }
  }

  destroy() {
    this.send(LOBBY_TOPIC, { t: 'bye', id: this.netId, n: 0 });
    this.relay.close();
    try {
      this.peer?.destroy();
    } catch {
      /* already gone */
    }
    this.peer = null;
    this.conns.clear();
  }

  setInterest(cx: number, cy: number) {
    const want = new Set<string>([LOBBY_TOPIC]);
    const here = regionOfChunk(cx, cy);
    for (const region of nearbyRegions(here.rx, here.ry)) want.add(regionTopic(region.rx, region.ry));
    if (this.isHost) {
      for (const peer of this.room.peers.values()) {
        const rx = regionOfChunk(chunkOfTile(Math.floor(peer.x / TILE)), chunkOfTile(Math.floor(peer.y / TILE)));
        for (const region of nearbyRegions(rx.rx, rx.ry)) want.add(regionTopic(region.rx, region.ry));
      }
    }
    for (const topic of want) {
      if (!this.subs.has(topic)) {
        this.relay.subscribe(topic);
        this.subs.add(topic);
      }
    }
    for (const topic of [...this.subs]) {
      if (!want.has(topic)) {
        this.relay.unsubscribe(topic);
        this.subs.delete(topic);
      }
    }
    this.tryHostLink();
  }

  heartbeat(sim: Sim) {
    this.send(LOBBY_TOPIC, {
      t: 'hb',
      id: this.netId,
      since: this.room.since,
      name: sim.name,
      score: Math.floor(sim.score),
      x: sim.x,
      y: sim.y,
      face: sim.face,
      hp: sim.hp,
      light: sim.lightOn ? 1 : 0,
      look: lookToNet(sim.look),
      peer: this.peerId,
      n: 0,
    });
  }

  move(sim: Sim, u: number) {
    const msg: NetMsg = {
      t: 'mv',
      id: this.netId,
      x: sim.x,
      y: sim.y,
      face: sim.face,
      hp: sim.hp,
      light: sim.lightOn ? 1 : 0,
      u,
      n: 0,
    };
    if (this.webrtcUp) this.fanout(msg);
    else {
      const region = regionOfChunk(chunkOfTile(Math.floor(sim.x / TILE)), chunkOfTile(Math.floor(sim.y / TILE)));
      this.send(regionTopic(region.rx, region.ry), msg);
    }
  }

  snap(sim: Sim) {
    const monsters = monsterSnaps(sim);
    const players = [
      { id: this.netId, x: sim.x, y: sim.y, face: sim.face, hp: sim.hp, light: sim.lightOn ? 1 : 0, u: sim.moveU },
      ...[...this.room.peers.values()].map((p) => ({
        id: p.id,
        x: p.x,
        y: p.y,
        face: p.face,
        hp: p.hp,
        light: p.light ? 1 : 0,
        u: p.u,
      })),
    ];
    const regions = new Set<string>();
    const add = (x: number, y: number) => {
      const region = regionOfChunk(chunkOfTile(Math.floor(x / TILE)), chunkOfTile(Math.floor(y / TILE)));
      regions.add(regionTopic(region.rx, region.ry));
    };
    add(sim.x, sim.y);
    for (const peer of this.room.peers.values()) add(peer.x, peer.y);
    for (const topic of regions) {
      this.send(topic, { t: 'snap', id: this.netId, n: 0, players, monsters });
    }
  }

  place(kind: string, tx: number, ty: number) {
    const region = regionOfChunk(chunkOfTile(tx), chunkOfTile(ty));
    this.send(regionTopic(region.rx, region.ry), { t: 'place', id: this.netId, n: 0, kind, tx, ty });
  }

  claim(pick: string, x: number, y: number) {
    const region = regionOfChunk(chunkOfTile(Math.floor(x / TILE)), chunkOfTile(Math.floor(y / TILE)));
    this.send(regionTopic(region.rx, region.ry), { t: 'pk', id: this.netId, n: 0, pick });
  }

  drop(dropId: string, item: string, qty: number, x: number, y: number) {
    const region = regionOfChunk(chunkOfTile(Math.floor(x / TILE)), chunkOfTile(Math.floor(y / TILE)));
    this.send(regionTopic(region.rx, region.ry), { t: 'drop', id: this.netId, n: 0, dropId, item, qty, x, y });
  }

  hit(uid: string, dmg: number, x: number, y: number) {
    const msg: NetMsg = { t: 'hit', id: this.netId, n: 0, uid, dmg, x, y };
    if (this.webrtcUp) this.fanout(msg);
    else this.send(LOBBY_TOPIC, msg);
  }

  private send(topic: string, msg: NetMsg) {
    const stamped = { ...msg, n: this.seq++ } as NetMsg;
    const body = JSON.stringify({ from: this.netId, msg: stamped });
    this.relay.publish(topic, body);
    if (topic !== LOBBY_TOPIC) this.fanout(stamped);
  }

  private fanout(msg: NetMsg) {
    const stamped = msg.n ? msg : ({ ...msg, n: this.seq++ } as NetMsg);
    for (const conn of this.conns.values()) {
      if (!conn.open) continue;
      try {
        conn.send(stamped);
      } catch {
        this.webrtcUp = false;
      }
    }
    return stamped;
  }

  private ingest(text: string) {
    try {
      const body = JSON.parse(text) as { from?: string; msg?: unknown };
      if (!body || body.from === this.netId) return;
      const msg = parseMsg(body.msg);
      if (!msg) return;
      this.room.handle(msg, Date.now());
      this.noteHost();
    } catch {
      /* public topic junk */
    }
  }

  private noteHost() {
    if (this.room.rejected) this.status = 'ROOMS FULL - SOLO';
    else if (this.isHost) this.status = `HOST ${this.room.peers.size + 1}`;
    else this.status = `GUEST ${this.room.peers.size + 1}`;
    if (this.webrtcUp) this.status += ' + LINK';
  }

  private openPeer() {
    const id = `mb${this.netId.replace(/[^a-z0-9]/gi, '').slice(0, 18)}`;
    try {
      const peer = new Peer(id, {
        debug: 0,
        config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] },
      });
      this.peer = peer;
      peer.on('open', (openId) => {
        this.peerId = openId;
      });
      peer.on('connection', (conn) => this.accept(conn));
      peer.on('error', () => {
        this.webrtcUp = false;
      });
    } catch {
      this.peer = null;
    }
  }

  private tryHostLink() {
    if (this.isHost || !this.peer || this.webrtcUp) return;
    const host = this.room.peers.get(this.room.hostId);
    const peerId = host?.peer ?? '';
    if (!peerId || peerId === this.triedHost) return;
    this.triedHost = peerId;
    try {
      const conn = this.peer.connect(peerId, { reliable: true });
      this.watch(conn);
    } catch {
      this.triedHost = '';
    }
  }

  private accept(conn: DataConnection) {
    if (this.conns.size >= 16) {
      conn.close();
      return;
    }
    this.watch(conn);
  }

  private watch(conn: DataConnection) {
    const key = `${this.conns.size}-${Date.now()}`;
    this.conns.set(key, conn);
    conn.on('open', () => {
      this.webrtcUp = true;
      this.noteHost();
    });
    conn.on('data', (data) => {
      const msg = parseMsg(data);
      if (!msg || msg.id === this.netId) return;
      this.room.handle(msg, Date.now());
      this.noteHost();
    });
    conn.on('close', () => {
      this.conns.delete(key);
      this.webrtcUp = [...this.conns.values()].some((c) => c.open);
      this.noteHost();
    });
    conn.on('error', () => {
      this.conns.delete(key);
      this.webrtcUp = false;
    });
  }
}
