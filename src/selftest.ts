import { fixtureBrightness, FLICKER_HZ, powerDim } from './fx';
import { findPath, pacedSpeed, screenToWorldDir, SPRINT_SPEED, WALK_SPEED } from './iso';
import { addItem, buyItem, canCraft, countItem, craft, emptyInv, RECIPES, sellItem, starterInv, swapSlots } from './items';
import { MONSTERS, pickMonster, spawnMonster, stepMonster } from './monsters';
import {
  electHost,
  leaderboard,
  mapBlips,
  MAX_PLAYERS,
  moveHz,
  nearbyRegions,
  packSnap,
  parseMsg,
  regionOfChunk,
  regionTopic,
  rejectedIds,
  Room,
} from './netmsg';
import { mix } from './rng';
import { deleteSlot, emptyBits, listSlots, MemoryKv, newSave, readSlot, writeSlot, bitGet, bitSet, bytesToB64, b64ToBytes } from './save';
import { createSim, currentHint, respawn, simToSave, stepSim, tryCraft, tryInteract, type SimInput } from './sim';
import { randomLook } from './types';
import {
  CHUNK,
  Tile,
  chunkHash,
  chunkOfTile,
  generateChunk,
  isPortalLocal,
  isVillageChunk,
  livingState,
  localOfTile,
  MERCHANT,
  outerPortals,
  ringOf,
  solidAt,
  structuralWalk,
  tileAt,
  tileWalkable,
  wantsPocket,
  type Chunk,
} from './world';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const idle: SimInput = { x: 0, y: 0, run: false, attack: false, interact: false, light: false, hot: null };

function mainDegree(chunk: Chunk, index: number): number {
  const x = index % CHUNK;
  const y = (index / CHUNK) | 0;
  let n = 0;
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (const [dx, dy] of dirs) {
    const nx = x + (dx ?? 0);
    const ny = y + (dy ?? 0);
    if (nx < 0 || ny < 0 || nx >= CHUNK || ny >= CHUNK) {
      if (isPortalLocal(x, y) && ((nx < 0 && dx === -1) || (nx >= CHUNK && dx === 1) || (ny < 0 && dy === -1) || (ny >= CHUNK && dy === 1))) n++;
      continue;
    }
    const j = ny * CHUNK + nx;
    if ((chunk.pocket[j] ?? 0) === 0 && tileWalkable(chunk.tiles[j] ?? Tile.Wall)) n++;
  }
  return n;
}

function assertChunkConnected(chunk: Chunk) {
  const seen = new Set<number>();
  const start = chunk.tiles.findIndex((t, i) => tileWalkable(t) && (chunk.pocket[i] ?? 0) === 0 && isPortalLocal(i % CHUNK, (i / CHUNK) | 0));
  assert(start >= 0, `no portal in ${chunk.cx},${chunk.cy}`);
  const q = [start];
  while (q.length) {
    const i = q.pop();
    if (i == null || seen.has(i)) continue;
    if ((chunk.pocket[i] ?? 0) !== 0) continue;
    if (!tileWalkable(chunk.tiles[i] ?? Tile.Wall)) continue;
    seen.add(i);
    const x = i % CHUNK;
    const y = (i / CHUNK) | 0;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + (dx ?? 0);
      const ny = y + (dy ?? 0);
      if (nx < 0 || ny < 0 || nx >= CHUNK || ny >= CHUNK) continue;
      q.push(ny * CHUNK + nx);
    }
  }
  for (let i = 0; i < CHUNK * CHUNK; i++) {
    const walk = tileWalkable(chunk.tiles[i] ?? Tile.Wall) && (chunk.pocket[i] ?? 0) === 0;
    if (!walk) continue;
    assert(seen.has(i), `main tile disconnected ${chunk.cx},${chunk.cy} local ${i % CHUNK},${(i / CHUNK) | 0}`);
    assert(mainDegree(chunk, i) >= 2, `dead end ${chunk.cx},${chunk.cy} at ${i % CHUNK},${(i / CHUNK) | 0} deg ${mainDegree(chunk, i)}`);
  }
  for (const [lx, ly] of [
    [0, 11],
    [0, 12],
    [0, 13],
    [23, 11],
    [23, 12],
    [23, 13],
    [11, 0],
    [12, 0],
    [13, 0],
    [11, 23],
    [12, 23],
    [13, 23],
  ]) {
    const t = chunk.tiles[(ly ?? 0) * CHUNK + (lx ?? 0)];
    assert(tileWalkable(t ?? Tile.Wall), `portal blocked ${chunk.cx},${chunk.cy} ${lx},${ly}`);
    assert(t !== Tile.Living, `living portal ${chunk.cx},${chunk.cy}`);
  }
}

function pocketDoors(chunk: Chunk): number {
  let doors = 0;
  for (let i = 0; i < CHUNK * CHUNK; i++) {
    if ((chunk.pocket[i] ?? 0) === 0) continue;
    const x = i % CHUNK;
    const y = (i / CHUNK) | 0;
    assert(x > 0 && y > 0 && x < CHUNK - 1 && y < CHUNK - 1, 'pocket touches the border');
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = x + (dx ?? 0);
      const ny = y + (dy ?? 0);
      const j = ny * CHUNK + nx;
      if ((chunk.pocket[j] ?? 0) === 0 && tileWalkable(chunk.tiles[j] ?? Tile.Wall)) doors++;
    }
  }
  return doors;
}

function testWorld() {
  assert(localOfTile(-1) === 23 && chunkOfTile(-1) === -1, 'negative local');
  assert(localOfTile(-24) === 0 && chunkOfTile(-24) === -1, 'negative chunk edge');
  assert(localOfTile(24) === 0 && chunkOfTile(24) === 1, 'positive edge');
  assert(mix(1, 2, 3) === mix(1, 2, 3) && mix(1, 2, 3) !== mix(2, 1, 3), 'mix stable');

  const a = generateChunk(3, -7);
  const b = generateChunk(3, -7);
  assert(chunkHash(a) === chunkHash(b), 'same chunk twice');
  assert(JSON.stringify(a.pickups) === JSON.stringify(b.pickups), 'pickups stable');
  const c = generateChunk(4, -7);
  assert(chunkHash(a) !== chunkHash(c), 'neighbors differ');

  const samples = [
    [2, 2],
    [8, 0],
    [-5, 4],
    [12, -9],
    [40, 3],
    [-20, -8],
    [100, -40],
  ];
  for (const [cx, cy] of samples) {
    if (cx == null || cy == null || isVillageChunk(cx, cy)) continue;
    assertChunkConnected(generateChunk(cx, cy));
  }

  let pocket: Chunk | null = null;
  let plain: Chunk | null = null;
  for (let cy = 2; cy < 40 && (!pocket || !plain); cy++) {
    for (let cx = 2; cx < 40 && (!pocket || !plain); cx++) {
      const chunk = generateChunk(cx, cy);
      if (wantsPocket(cx, cy) && !pocket) pocket = chunk;
      if (!wantsPocket(cx, cy) && !plain) plain = chunk;
    }
  }
  assert(pocket && plain, 'found pocket and plain chunks');
  assert(pocketDoors(pocket) === 1, `pocket doors ${pocketDoors(pocket)}`);
  assert(!plain.pocket.some((v) => v === 1), 'plain chunk has a pocket');
  assertChunkConnected(pocket);

  let living: { tx: number; ty: number } | null = null;
  for (let cy = 0; cy < 12 && !living; cy++) {
    for (let cx = 6; cx < 16 && !living; cx++) {
      const chunk = generateChunk(cx, cy);
      for (let i = 0; i < chunk.tiles.length; i++) {
        if (chunk.tiles[i] !== Tile.Living) continue;
        const lx = i % CHUNK;
        const ly = (i / CHUNK) | 0;
        assert(!isPortalLocal(lx, ly), 'pillar on portal');
        assert(!(lx >= 10 && lx <= 14) && !(ly >= 10 && ly <= 14), 'pillar on highway');
        living = { tx: cx * CHUNK + lx, ty: cy * CHUNK + ly };
        break;
      }
    }
  }
  assert(living, 'far chunk has a living pillar');
  let up = false;
  let down = false;
  const first = livingState(living.tx, living.ty, 10);
  assert(JSON.stringify(first) === JSON.stringify(livingState(living.tx, living.ty, 10)), 'sink stable');
  assert(JSON.stringify(first) === JSON.stringify(livingState(living.tx, living.ty, 10 + 180)), 'sink cycle');
  for (let t = 0; t < 180; t++) {
    const phase = livingState(living.tx, living.ty, t).phase;
    if (phase === 'up') up = true;
    if (phase === 'down') down = true;
  }
  assert(up && down, 'pillar both stands and sinks');
  assert(ringOf(0, 0) === 0 && ringOf(2, 0) === 1 && ringOf(8, -6) >= 5, 'rings');

  const near = generateChunk(2, 0);
  assert(!near.tiles.includes(Tile.Living), 'no sinking walls beside the village');

  const portals = outerPortals();
  assert(portals.length === 12, 'twelve gates');
  const seen = new Set<string>();
  const q = [12 * CHUNK + 12];
  const startX = 12;
  const startY = 12;
  const queue: [number, number][] = [[startX, startY]];
  while (queue.length) {
    const next = queue.pop();
    if (!next) break;
    const [x, y] = next;
    const key = `${x},${y}`;
    if (seen.has(key)) continue;
    if (x < -26 || y < -26 || x > 49 || y > 49) continue;
    if (!structuralWalk(x, y)) continue;
    seen.add(key);
    queue.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  for (const portal of portals) {
    assert(seen.has(`${portal.wx},${portal.wy}`), `gate unreachable ${portal.wx},${portal.wy}`);
    assert(structuralWalk(portal.ix, portal.iy), 'guard tile blocked');
  }
  assert(structuralWalk(MERCHANT.wx, MERCHANT.wy), 'merchant blocked');
  let kitchens = 0;
  let beds = 0;
  let tents = 0;
  let signs = 0;
  let fences = 0;
  let furniture = 0;
  for (let ty = -24; ty <= 47; ty++) {
    for (let tx = -24; tx <= 47; tx++) {
      const t = tileAt(tx, ty);
      if (t === Tile.Kitchen) kitchens++;
      if (t === Tile.Bed) beds++;
      if (t === Tile.Tent) tents++;
      if (t === Tile.Sign) signs++;
      if (t === Tile.Fence) fences++;
      if (t === Tile.Furniture) furniture++;
    }
  }
  assert(kitchens > 20, `kitchens ${kitchens}`);
  assert(beds > 4, `beds ${beds}`);
  assert(tents >= 3, `tents ${tents}`);
  assert(signs >= 4, `signs ${signs}`);
  assert(fences >= 4, `fences ${fences}`);
  assert(furniture > 8, `furniture ${furniture}`);
  assert(!solidAt(12, 12, 0), 'spawn blocked');

  let crossed = false;
  const goalX = 4 * CHUNK + 12;
  const goalY = 3 * CHUNK + 12;
  const box = new Set<string>();
  const wq: [number, number][] = [[2 * CHUNK + 12, 2 * CHUNK + 12]];
  let guard = 0;
  while (wq.length && guard < 20000) {
    guard++;
    const next = wq.pop();
    if (!next) break;
    const [x, y] = next;
    if (x === goalX && y === goalY) {
      crossed = true;
      break;
    }
    const key = `${x},${y}`;
    if (box.has(key)) continue;
    if (x < 40 || y < 40 || x > 130 || y > 110) continue;
    if (!structuralWalk(x, y)) continue;
    box.add(key);
    wq.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  assert(crossed, 'cannot walk between far chunks');
  void q;
}

function testItems() {
  const inv = emptyInv();
  assert(addItem(inv, 'cloth', 3) === 0, 'cloth fits');
  assert(addItem(inv, 'wood', 2) === 0, 'wood fits');
  assert(addItem(inv, 'tape', 1) === 0, 'tape fits');
  const recipe = RECIPES.find((r) => r.id === 'tent');
  assert(recipe && canCraft(inv, recipe, new Set()), 'can craft tent');
  assert(craft(inv, 'tent', new Set()), 'craft tent');
  assert(countItem(inv, 'tent') === 1, 'got tent');
  assert(countItem(inv, 'cloth') === 0 && countItem(inv, 'tape') === 0, 'spent parts');
  assert(!canCraft(inv, recipe, new Set()), 'cannot craft twice');
  assert(!craft(inv, 'glow', new Set(['glow'])), 'glow needs parts');
  addItem(inv, 'battery', 1);
  addItem(inv, 'carpet', 1);
  assert(!craft(inv, 'glow', new Set()), 'glow locked');
  assert(craft(inv, 'glow', new Set(['glow'])), 'glow unlock');
  const full = emptyInv();
  for (let i = 0; i < full.length; i++) full[i] = { id: 'ticket', n: 99 };
  assert(addItem(full, 'cloth', 4) === 4, 'leftover when full');
  const stack = emptyInv();
  addItem(stack, 'cloth', 2);
  addItem(stack, 'wood', 1);
  swapSlots(stack, 0, 1);
  assert(stack[0]?.id === 'wood' && stack[1]?.id === 'cloth', 'swap');
  const shop = emptyInv();
  addItem(shop, 'ticket', 3);
  assert(buyItem(shop, 'ration'), 'buy ration');
  assert(countItem(shop, 'ration') === 1 && countItem(shop, 'ticket') === 1, 'paid 2');
  assert(!buyItem(shop, 'spear'), 'spear costs more');
  addItem(shop, 'cloth', 2);
  assert(sellItem(shop, 'cloth'), 'sell cloth');
  assert(countItem(shop, 'cloth') === 0 && countItem(shop, 'ticket') === 2, 'sold for a ticket');
  const start = starterInv();
  assert(countItem(start, 'flashlight') === 1 && countItem(start, 'ration') === 2, 'starter kit');
}

function testSaves() {
  const kv = new MemoryKv();
  assert(listSlots(kv).every((s) => s === null), 'three empty slots');
  const made = newSave(0, 'damp greg', randomLook(4));
  made.score = 42;
  writeSlot(kv, made);
  const back = readSlot(kv, 0);
  assert(back?.name === 'DAMP GREG' && back.score === 42 && back.slot === 0, 'load slot 0');
  assert(readSlot(kv, 1) === null, 'slot 1 untouched');
  const other = newSave(1, 'carpet pat', randomLook(9));
  writeSlot(kv, other);
  assert(readSlot(kv, 1)?.name === 'CARPET PAT', 'slot 1 saved');
  deleteSlot(kv, 0);
  assert(readSlot(kv, 0) === null, 'new game clears the slot');
  assert(readSlot(kv, 1)?.name === 'CARPET PAT', 'delete is per slot');
  writeSlot(kv, made);
  kv.setItem('mb-slot-2', '{not json');
  assert(readSlot(kv, 2) === null, 'corrupt slot');
  const sim = createSim(made);
  sim.score = 77;
  sim.name = 'YELLOW ADA';
  writeSlot(kv, simToSave(sim));
  const again = createSim(readSlot(kv, 0)!);
  assert(again.score === 77 && again.name === 'YELLOW ADA', 'sim roundtrip');
  const bits = emptyBits();
  bitSet(bits, 3);
  const text = bytesToB64(bits);
  const decoded = b64ToBytes(text);
  assert(decoded && bitGet(decoded, 3) === 1 && bitGet(decoded, 4) === 0, 'explored bits');
  again.x = 0;
  again.y = 0;
  const safe = createSim(simToSave(again));
  assert(Number.isFinite(safe.x) && !Number.isNaN(safe.hp), 'rescued position');
}

function testNet() {
  assert(electHost(['b', 'a', 'c']) === 'a', 'lowest id hosts');
  assert(nearbyRegions(0, 0).length === 9, 'nine regions');
  assert(regionTopic(1, -2) === 'minibackrooms/r/1/-2', 'region topic');
  assert(regionOfChunk(4, -1).rx === 1 && regionOfChunk(4, -1).ry === -1, 'region of chunk');
  assert(moveHz(4) === 4 && moveHz(40) === 2 && moveHz(90) === 1, 'rates');
  const members = Array.from({ length: MAX_PLAYERS + 1 }, (_, i) => ({ id: `p${String(i).padStart(3, '0')}`, since: i + 1 }));
  const rejected = rejectedIds(members);
  assert(rejected.length === 1 && rejected[0] === 'p200', 'newest is turned away');
  assert(rejectedIds(members.slice(0, MAX_PLAYERS)).length === 0, 'two hundred fit');

  const parsed = parseMsg({ t: 'mv', id: 'abc', n: 3, x: 10, y: 12, face: 1, hp: 80, light: 1, u: 4 });
  assert(parsed?.t === 'mv' && parsed.n === 3, 'parse move');
  assert(parseMsg({ t: 'nope', id: 'abc', n: 1 }) === null, 'reject unknown');
  assert(parseMsg('not json') === null, 'reject junk');
  assert(parseMsg({ t: 'mv', id: 'abc', n: 1, x: 1e12, y: 0, face: 0, hp: 1, light: 0, u: 1 }) === null, 'reject far coordinates');

  const now = 10_000;
  const room = new Room('m', 50);
  const hello = parseMsg({
    t: 'hb',
    id: 'a',
    n: 1,
    since: 10,
    name: 'DAMP GREG',
    score: 12,
    x: 4,
    y: 8,
    face: 2,
    hp: 90,
    light: 0,
    look: [1, 2, 0, 3, 1, 0],
    peer: 'peer',
  });
  assert(hello, 'hello parses');
  room.handle(hello, now);
  assert(room.hostId === 'a', 'earlier id hosts');
  assert(room.peers.get('a')?.name === 'DAMP GREG', 'name stored');
  const snapOk = parseMsg({
    t: 'snap',
    id: 'a',
    n: 2,
    players: [],
    monsters: [{ uid: 'm1', kind: 1, x: 30, y: 40, hp: 10, facing: 0, mode: 'idle', name: 'HOUND', look: [0, 0, 0, 0, 0, 0] }],
  });
  assert(snapOk?.t === 'snap', 'snap parses');
  room.handle(snapOk, now);
  assert(room.monsters.length === 1 && room.monsters[0]?.uid === 'm1', 'host snap applied');
  const applied = room.applied;
  room.handle(snapOk, now);
  assert(room.applied === applied && room.monsters.length === 1, 'duplicate sequence ignored');
  const liar = parseMsg({
    t: 'snap',
    id: 'z',
    n: 1,
    players: [],
    monsters: [{ uid: 'm9', kind: 0, x: 1, y: 1, hp: 5, facing: 0, mode: 'idle', name: 'SMILER', look: [] }],
  });
  assert(liar, 'liar parses');
  room.handle(liar, now);
  assert(!room.acceptsMonstersFrom('z') && room.monsters[0]?.uid === 'm1', 'non-host snap ignored');
  const move = parseMsg({ t: 'mv', id: 'a', n: 3, x: 80, y: 90, face: 1, hp: 70, light: 1, u: 9 });
  assert(move, 'move parses');
  room.handle(move, now);
  assert(room.peers.get('a')?.x === 80 && room.peers.get('a')?.light === true, 'move applied');

  const late = new Room('zzz', 99999);
  for (let i = 0; i < MAX_PLAYERS; i++) {
    const hb = parseMsg({
      t: 'hb',
      id: `p${String(i).padStart(3, '0')}`,
      n: 1,
      since: i,
      name: 'PAT',
      score: 0,
      x: 0,
      y: 0,
      face: 0,
      hp: 100,
      light: 0,
      look: [],
      peer: '',
    });
    assert(hb, 'crowd hello');
    late.handle(hb, now);
  }
  assert(late.rejected, '201st wanderer is rejected');
  assert(mapBlips([{ kind: 'player' }, { kind: 'monster' }, { kind: 'npc' }]).every((b) => b.kind !== 'monster'), 'map hides monsters');
  const board = leaderboard([
    { name: 'A', score: 2 },
    { name: 'B', score: 9 },
  ]);
  assert(board[0]?.name === 'B', 'leaderboard sorts');
  const packed = packSnap(
    Array.from({ length: 50 }, (_, i) => ({ id: `p${i}`, x: i, y: 0, face: 0, hp: 1, light: 0, u: i })),
    Array.from({ length: 40 }, (_, i) => ({ uid: `m${i}`, kind: 0, x: i * 10, y: 0, hp: 1, facing: 0, mode: 'idle', name: 'X', look: [] })),
    0,
    0,
  );
  assert(packed.players.length === 40 && packed.monsters.length === 30, 'snap caps');
  assert(packed.players[0]?.id === 'p0', 'closest player kept');
}

function testFlicker() {
  let prev = fixtureBrightness(0, 0.2, false);
  let prevD = 0;
  let peaks = 0;
  let min = 1;
  for (let t = 0.02; t <= 10; t += 0.02) {
    const v = fixtureBrightness(t, 0.2, false);
    min = Math.min(min, v);
    const d = v - prev;
    if (prevD > 0 && d <= 0) peaks++;
    prevD = d;
    prev = v;
  }
  assert(peaks < 30, `too many peaks ${peaks}`);
  assert(peaks <= Math.ceil(FLICKER_HZ * 10) + 1, `rate ${peaks}`);
  assert(min >= 0.8, `lamp went too dark ${min}`);
  for (let t = 0; t < 5; t += 0.25) assert(fixtureBrightness(t, 1, true) === 1, 'reduce flashing is steady');
  let crosses = 0;
  let above = powerDim(0) >= 0.5;
  for (let t = 0; t <= 240; t += 0.05) {
    const now = powerDim(t) >= 0.5;
    if (now !== above) crosses++;
    above = now;
  }
  assert(crosses === 2, `brownout crosses ${crosses}`);
}

function testPlay() {
  assert(MONSTERS.length === 40, 'forty monsters');
  const ids = new Set(MONSTERS.map((m) => m.id));
  assert(ids.size === 40, 'unique ids');
  assert(MONSTERS.some((m) => m.behavior === 'mirror' && m.name === 'DOPPELGANGER'), 'doppelganger');
  for (let i = 0; i < 80; i++) {
    const low = pickMonster(1, i / 80);
    assert(low && low.minRing <= 1, 'ring 1 pool');
    assert(pickMonster(0, i / 80) === null, 'village spawns nothing');
  }
  let charm = false;
  for (let y = 0; y < 220 && !charm; y++) {
    for (let x = 0; x < 220 && !charm; x++) {
      const { lootFor } = requireLoot();
      const high = lootFor(x, y, 12);
      const low = lootFor(x, y, 1);
      if (high?.item === 'charm') {
        charm = true;
        assert(!low || low.item !== 'charm', 'charm is deep loot');
      }
    }
  }
  assert(charm, 'deep halls can drop a charm');

  const hound = spawnMonster(MONSTERS[1]!, 0, 0, 1, 't');
  for (let i = 0; i < 30; i++) {
    stepMonster(hound, {
      dt: 0.05,
      time: i,
      px: 200,
      py: 0,
      pvx: 0,
      pvy: 0,
      face: 2,
      light: false,
      sanity: 80,
      history: [],
      fires: [],
      rng: () => 0.2,
      move: (x, y, dx, dy) => ({ x: x + dx, y: y + dy }),
    });
  }
  assert(hound.x > 20, `hound chased ${hound.x}`);
  const smiler = spawnMonster(MONSTERS[0]!, 0, 0, 2, 's');
  for (let i = 0; i < 20; i++) {
    stepMonster(smiler, {
      dt: 0.05,
      time: i,
      px: 40,
      py: 0,
      pvx: 0,
      pvy: 0,
      face: 1,
      light: true,
      sanity: 40,
      history: [],
      fires: [],
      rng: () => 0.4,
      move: (x, y, dx, dy) => ({ x: x + dx, y: y + dy }),
    });
  }
  assert(smiler.x < 0, 'smiler leaves the light');

  const sim = createSim(newSave(0, 'TEST', randomLook(2)));
  sim.authority = true;
  sim.clock = 20;
  const x0 = sim.x;
  for (let i = 0; i < 20; i++) stepSim(sim, { ...idle, x: 1 }, 0.05);
  assert(sim.x > x0 + 10, 'player moves');
  assert(sim.monsters.length === 0, 'village stays empty');
  assert(Number.isFinite(sim.hp) && Number.isFinite(sim.hunger) && Number.isFinite(sim.sanity), 'meters finite');
  sim.x = (-9 + 0.5) * 16;
  sim.y = (18 + 0.5) * 16;
  const before = countItem(sim.inv, 'ration');
  assert(tryInteract(sim), 'kitchen interacts');
  assert(countItem(sim.inv, 'ration') === before + 1, 'unlimited kitchen');
  addItem(sim.inv, 'cloth', 3);
  addItem(sim.inv, 'wood', 2);
  addItem(sim.inv, 'tape', 1);
  assert(tryCraft(sim, 'tent'), 'sim craft');
  assert(countItem(sim.inv, 'tent') === 1, 'tent in bag');
  assert(currentHint(sim).length > 0, 'hint shows');
  assert(pacedSpeed(112, 1) < WALK_SPEED, 'near monsters are slower than a walk');
  assert(pacedSpeed(148, 10) > SPRINT_SPEED, 'far monsters can outpace a sprint');
  const dir = screenToWorldDir(0, -1);
  assert(dir.x < 0 && dir.y < 0, 'screen up walks northwest');
  const right = screenToWorldDir(1, 0);
  assert(right.x > 0 && right.y < 0, 'screen right walks northeast');
  const path = findPath(0, 0, 4, 0, (x, y) => Math.abs(y) <= 2 && x >= 0 && x <= 4 && !(x === 2 && y === 0));
  assert(path.length > 2 && path.some((p) => p.y !== 0), 'path goes around a wall');
  sim.gear.hand = 'knife';
  sim.stamina = 40;
  const bag = new MemoryKv();
  writeSlot(bag, simToSave(sim));
  const geared = createSim(readSlot(bag, 0)!);
  assert(geared.gear.hand === 'knife' && geared.stamina === 40, 'gear and stamina save');
  sim.hp = 0;
  stepSim(sim, idle, 0.05);
  assert(sim.dead, 'death');
  respawn(sim);
  assert(!sim.dead && sim.hp === 100, 'respawn at full health');
  for (let i = 0; i < 40; i++) stepSim(sim, idle, 0.05);
  assert(Number.isFinite(sim.x) && Number.isFinite(sim.y), 'respawn stable');
}

function requireLoot(): { lootFor: typeof import('./world').lootFor } {
  return { lootFor: (wx, wy, ring) => importLoot(wx, wy, ring) };
}

function importLoot(wx: number, wy: number, ring: number) {
  return worldLoot(wx, wy, ring);
}

import { lootFor as worldLoot } from './world';

async function main() {
  testWorld();
  testItems();
  testSaves();
  testNet();
  testFlicker();
  testPlay();
  console.log('selftest ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
