import { drawText } from './font';
import { flickerPhase, fixtureBrightness, powerDim, sightTiles } from './fx';
import { monsterById, type Monster } from './monsters';
import { seenTile, type Building, type Drop, type Shot, type Sim } from './sim';
import type { Look } from './types';
import { mix } from './rng';
import {
  CHUNK,
  TILE,
  Tile,
  chunkMood,
  chunkOfTile,
  guardSpots,
  isVillageTile,
  livingState,
  MERCHANT,
  tileAt,
} from './world';

export interface Ghost {
  x: number;
  y: number;
  face: number;
  look: Look;
  name: string;
  light: boolean;
}

const SKIN = ['#f2c7a0', '#e0aa7a', '#c68642', '#8d5524', '#5a3a22', '#3b2418'];
const HAIR = ['#2a2118', '#c4a15a', '#8a3a2a', '#3a3a3a', '#d8d8d8', '#6a8a4a'];
const SHIRT = ['#3a6ea5', '#a33b3b', '#3a7a4a', '#c4b15a', '#6a4a8a', '#c46a3a', '#2a2a2a', '#d8d4c8'];
const PANTS = ['#2c3a55', '#4a3728', '#333333', '#5a5a3a', '#6a3030', '#1e3a4a'];

export function drawWorld(
  ctx: CanvasRenderingContext2D,
  sim: Sim,
  camX: number,
  camY: number,
  viewW: number,
  viewH: number,
  ghosts: Ghost[],
  reduceFlashing: boolean,
) {
  const x0 = Math.floor(camX / TILE) - 1;
  const y0 = Math.floor(camY / TILE) - 1;
  const x1 = Math.ceil((camX + viewW) / TILE) + 1;
  const y1 = Math.ceil((camY + viewH) / TILE) + 1;
  ctx.save();
  ctx.translate(-Math.round(camX), -Math.round(camY));
  for (let ty = y0; ty <= y1; ty++) {
    for (let tx = x0; tx <= x1; tx++) {
      const sx = tx * TILE;
      const sy = ty * TILE;
      if (!seenTile(sim, tx, ty)) {
        ctx.fillStyle = '#07060a';
        ctx.fillRect(sx, sy, TILE, TILE);
        continue;
      }
      drawTile(ctx, tx, ty, sim.clock, reduceFlashing);
      const village = isVillageTile(tx, ty);
      const dim = village ? 0 : powerDim(sim.clock);
      const radius = sightTiles(sim.lightOn, sim.glow > 0, villageNow(sim), dim) * TILE;
      const dist = Math.hypot((tx + 0.5) * TILE - sim.x, (ty + 0.5) * TILE - sim.y);
      if (dist > radius) {
        ctx.fillStyle = 'rgba(0,0,0,0.66)';
        ctx.fillRect(sx, sy, TILE, TILE);
      } else {
        const shade = (dist / radius) ** 2 * 0.55 + dim * 0.22;
        if (shade > 0.02) {
          ctx.fillStyle = `rgba(0,0,0,${shade})`;
          ctx.fillRect(sx, sy, TILE, TILE);
        }
      }
    }
  }
  for (const drop of sim.drops) drawDrop(ctx, drop);
  for (const building of sim.buildings) drawBuilt(ctx, building);
  for (const building of sim.remoteBuildings) drawBuilt(ctx, building);
  for (const monster of sim.monsters) drawMonster(ctx, monster, sim.time, reduceFlashing);
  for (const guard of sim.guards) drawGuard(ctx, guard.x, guard.y, guard.name);
  drawMerchant(ctx);
  if (!reduceFlashing) {
    for (const shot of sim.shots) drawShot(ctx, shot);
  }
  for (const ghost of ghosts) {
    drawHero(ctx, ghost.x, ghost.y, ghost.look, ghost.face, sim.time, false);
    if (ghost.light) drawHalo(ctx, ghost.x, ghost.y);
    tag(ctx, ghost.name, ghost.x, ghost.y - 16, '#9fd0ff');
  }
  const hurt = sim.hurtCd > 0.4;
  drawHero(ctx, sim.x, sim.y, sim.look, sim.face, sim.time, hurt);
  if (sim.lightOn || sim.glow > 0) drawHalo(ctx, sim.x, sim.y);
  tag(ctx, sim.name, sim.x, sim.y - 16, '#f3e6b0');
  ctx.restore();
}

function villageNow(sim: Sim): boolean {
  return isVillageTile(Math.floor(sim.x / TILE), Math.floor(sim.y / TILE));
}

function drawTile(ctx: CanvasRenderingContext2D, tx: number, ty: number, time: number, reduce: boolean) {
  const tile = tileAt(tx, ty);
  const mood = chunkMood(chunkOfTile(tx), chunkOfTile(ty));
  const sx = tx * TILE;
  const sy = ty * TILE;
  if (tile === Tile.Living) {
    paintFloor(ctx, sx, sy, tx, ty, mood, Tile.Floor);
    const state = livingState(tx, ty, time);
    if (state.phase === 'down') {
      ctx.fillStyle = '#1a1410';
      ctx.fillRect(sx + 3, sy + 10, 10, 4);
      return;
    }
    const h = Math.max(3, Math.round(16 * (1 - state.drop)));
    paintWall(ctx, sx, sy + (16 - h), 16, h, mood);
    return;
  }
  if (tile === Tile.Wall) {
    paintWall(ctx, sx, sy, 16, 16, mood);
    return;
  }
  paintFloor(ctx, sx, sy, tx, ty, mood, tile);
  if (tile === Tile.Light) {
    const bright = fixtureBrightness(time, flickerPhase(tx, ty), reduce);
    ctx.fillStyle = `rgba(247,243,210,${0.22 * bright})`;
    ctx.fillRect(sx + 1, sy + 1, 14, 14);
    ctx.globalAlpha = bright;
    ctx.fillStyle = '#f7f6e4';
    ctx.fillRect(sx + 4, sy + 1, 8, 2);
    ctx.globalAlpha = 1;
  } else if (tile === Tile.Debris) {
    ctx.fillStyle = '#2a2418';
    ctx.fillRect(sx + 3, sy + 8, 3, 2);
    ctx.fillStyle = '#8a7a58';
    ctx.fillRect(sx + 9, sy + 5, 4, 3);
    ctx.fillStyle = '#c4b15a';
    ctx.fillRect(sx + 6, sy + 11, 2, 2);
  } else if (tile === Tile.Furniture) {
    const hue = mix(tx, ty, 4) % 3;
    ctx.fillStyle = hue === 0 ? '#8a4030' : hue === 1 ? '#6a5030' : '#4a4038';
    ctx.fillRect(sx + 2, sy + 4, 12, 8);
    ctx.fillStyle = '#e6d7a0';
    ctx.fillRect(sx + 2, sy + 4, 12, 2);
  } else if (tile === Tile.Kitchen) {
    ctx.fillStyle = '#4a4034';
    ctx.fillRect(sx + 1, sy + 2, 14, 12);
    ctx.fillStyle = '#d0d4c8';
    ctx.fillRect(sx + 2, sy + 3, 12, 3);
    ctx.fillStyle = '#222';
    ctx.fillRect(sx + 4, sy + 8, 3, 3);
    ctx.fillStyle = '#a33b3b';
    ctx.fillRect(sx + 9, sy + 8, 3, 3);
  } else if (tile === Tile.Bed) {
    ctx.fillStyle = '#6a3038';
    ctx.fillRect(sx + 2, sy + 3, 12, 10);
    ctx.fillStyle = '#e6d8c0';
    ctx.fillRect(sx + 3, sy + 4, 5, 3);
  } else if (tile === Tile.Tent) {
    ctx.fillStyle = '#6a7a48';
    ctx.fillRect(sx + 3, sy + 8, 10, 5);
    ctx.fillStyle = '#c4b15a';
    ctx.fillRect(sx + 6, sy + 4, 4, 5);
  } else if (tile === Tile.Fence) {
    ctx.fillStyle = '#6a5430';
    ctx.fillRect(sx + 2, sy + 4, 2, 10);
    ctx.fillRect(sx + 12, sy + 4, 2, 10);
    ctx.fillRect(sx + 2, sy + 7, 8, 2);
  } else if (tile === Tile.Sign) {
    ctx.fillStyle = '#888';
    ctx.fillRect(sx + 7, sy + 8, 2, 6);
    ctx.fillStyle = '#c43030';
    ctx.fillRect(sx + 3, sy + 2, 10, 8);
    ctx.fillStyle = '#f4f4f4';
    ctx.fillRect(sx + 5, sy + 5, 6, 2);
  } else if (tile === Tile.Gate) {
    ctx.fillStyle = '#3a3428';
    ctx.fillRect(sx, sy + 12, 16, 4);
  }
}

function paintFloor(ctx: CanvasRenderingContext2D, sx: number, sy: number, tx: number, ty: number, mood: string, tile: number) {
  const alt = (tx + ty) % 2 === 0;
  let color = alt ? '#6a5438' : '#5a4630';
  if (tile === Tile.Damp || mood === 'damp') color = alt ? '#3e4c44' : '#334038';
  if (mood === 'red') color = alt ? '#6e3438' : '#5a282e';
  if (mood === 'office') color = alt ? '#3e4a68' : '#344060';
  if (mood === 'dark') color = alt ? '#3a3228' : '#2e2820';
  if (mood === 'village' && tile === Tile.Damp) color = alt ? '#4a5648' : '#3e4a40';
  ctx.fillStyle = color;
  ctx.fillRect(sx, sy, 16, 16);
  if (mix(tx, ty, 6) % 7 === 0) {
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.fillRect(sx + 4, sy + 9, 5, 3);
  }
}

function paintWall(ctx: CanvasRenderingContext2D, sx: number, sy: number, w: number, h: number, mood: string) {
  const red = mood === 'red';
  ctx.fillStyle = red ? '#7a3844' : '#d6c15a';
  ctx.fillRect(sx, sy, w, h);
  ctx.fillStyle = red ? '#8a4450' : '#c9b24c';
  for (let i = 0; i < w; i += 4) ctx.fillRect(sx + i, sy, 2, h);
  ctx.fillStyle = red ? '#f0c0b0' : '#f0e2a0';
  ctx.fillRect(sx, sy, w, 1);
  if (h > 4) {
    ctx.fillStyle = '#5c4a2c';
    ctx.fillRect(sx, sy + h - 3, w, 3);
  }
}

function drawDrop(ctx: CanvasRenderingContext2D, drop: Drop) {
  ctx.fillStyle = '#f0d78a';
  ctx.fillRect(drop.x - 3, drop.y - 3, 6, 6);
  ctx.fillStyle = '#1a140c';
  ctx.fillRect(drop.x - 1, drop.y - 1, 2, 2);
}

function drawBuilt(ctx: CanvasRenderingContext2D, building: Building) {
  const x = building.tx * TILE;
  const y = building.ty * TILE;
  if (building.kind === 'camp') {
    ctx.fillStyle = '#6a5430';
    ctx.fillRect(x + 3, y + 10, 10, 3);
    ctx.fillStyle = '#e07030';
    ctx.fillRect(x + 6, y + 6, 4, 5);
    ctx.fillStyle = '#f0d78a';
    ctx.fillRect(x + 7, y + 4, 2, 3);
    return;
  }
  ctx.fillStyle = building.kind === 'rtent' ? '#8a6840' : '#5a7a48';
  ctx.fillRect(x + 2, y + 8, 12, 6);
  ctx.fillStyle = building.kind === 'rtent' ? '#d8c080' : '#d6c15a';
  ctx.beginPath();
  ctx.moveTo(x + 8, y + 2);
  ctx.lineTo(x + 2, y + 9);
  ctx.lineTo(x + 14, y + 9);
  ctx.fill();
}

function drawShot(ctx: CanvasRenderingContext2D, shot: Shot) {
  const t = Math.min(1, shot.age / 0.16);
  const x = shot.x + (shot.tx - shot.x) * t;
  const y = shot.y + (shot.ty - shot.y) * t;
  ctx.fillStyle = '#f7f3c0';
  ctx.fillRect(x - 1, y - 1, 2, 2);
}

function drawHalo(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.fillStyle = 'rgba(247,243,210,0.18)';
  ctx.beginPath();
  ctx.arc(x, y, 18, 0, Math.PI * 2);
  ctx.fill();
}

function tag(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, color: string) {
  drawText(ctx, name.slice(0, 14), Math.round(x), Math.round(y), 1, color, 'center', true);
}

export function drawHero(ctx: CanvasRenderingContext2D, x: number, y: number, look: Look, face: number, time: number, hurt: boolean) {
  const bob = Math.floor(time * 8) % 2;
  const px = Math.round(x);
  const py = Math.round(y) - 8 + bob;
  const skin = SKIN[look.skin] ?? SKIN[0]!;
  const hair = HAIR[look.hair] ?? HAIR[0]!;
  const shirt = look.hat === 3 ? '#e6d36a' : (SHIRT[look.shirt] ?? SHIRT[0]!);
  const pants = PANTS[look.pants] ?? PANTS[0]!;
  ctx.fillStyle = pants;
  ctx.fillRect(px - 3, py + 8, 2, 4);
  ctx.fillRect(px + 1, py + 8, 2, 4);
  ctx.fillStyle = shirt;
  ctx.fillRect(px - 4, py + 3, 8, 6);
  ctx.fillStyle = skin;
  ctx.fillRect(px - 3, py - 1, 6, 5);
  if (face !== 3) {
    ctx.fillStyle = '#1a140c';
    if (face === 1) ctx.fillRect(px - 2, py + 1, 1, 1);
    else if (face === 2) ctx.fillRect(px + 1, py + 1, 1, 1);
    else {
      ctx.fillRect(px - 2, py + 1, 1, 1);
      ctx.fillRect(px + 1, py + 1, 1, 1);
    }
    if (look.hat === 4) {
      ctx.fillStyle = '#f4f0c0';
      ctx.fillRect(px - 2, py + 1, 1, 1);
      ctx.fillRect(px + 1, py + 1, 1, 1);
    }
  }
  if (look.style !== 0) {
    ctx.fillStyle = hair;
    ctx.fillRect(px - 3, py - 3, 6, 3);
    if (look.style === 2) ctx.fillRect(px - 4, py - 1, 2, 4);
    if (look.style === 3) ctx.fillRect(px - 4, py - 4, 2, 2);
  }
  if (look.hat === 1) {
    ctx.fillStyle = '#6a3038';
    ctx.fillRect(px - 4, py - 3, 8, 2);
  } else if (look.hat === 2) {
    ctx.fillStyle = '#e23b6a';
    ctx.fillRect(px - 1, py - 6, 2, 4);
    ctx.fillStyle = '#f0d78a';
    ctx.fillRect(px - 3, py - 3, 6, 2);
  }
  if (hurt) {
    ctx.fillStyle = 'rgba(120,20,20,0.45)';
    ctx.fillRect(px - 4, py - 4, 8, 16);
  }
}

function drawGuard(ctx: CanvasRenderingContext2D, x: number, y: number, name: string) {
  drawHero(ctx, x, y, { skin: 2, hair: 0, style: 1, shirt: 6, pants: 0, hat: 0 }, 0, 0, false);
  ctx.fillStyle = '#222';
  ctx.fillRect(Math.round(x) + 3, Math.round(y) - 2, 5, 2);
  tag(ctx, name, x, y - 16, '#f0d78a');
}

function drawMerchant(ctx: CanvasRenderingContext2D) {
  const x = MERCHANT.wx * TILE + TILE / 2;
  const y = MERCHANT.wy * TILE + TILE / 2;
  drawHero(ctx, x, y, { skin: 1, hair: 4, style: 2, shirt: 7, pants: 1, hat: 1 }, 0, 0, false);
  tag(ctx, 'CAROL', x, y - 16, '#f0d78a');
}

export function drawMonster(ctx: CanvasRenderingContext2D, monster: Monster, time: number, _reduce: boolean) {
  const def = monsterById(monster.kind);
  const x = Math.round(monster.x);
  const y = Math.round(monster.y);
  if ((def.behavior === 'ambush' || def.behavior === 'trap') && monster.mode === 'wait' && def.draw !== 'person') {
    if (def.draw === 'crab') {
      ctx.fillStyle = '#6a5030';
      ctx.fillRect(x - 5, y - 2, 10, 6);
      ctx.fillRect(x - 4, y - 6, 2, 4);
      ctx.fillRect(x + 2, y - 6, 2, 4);
      return;
    }
    if (def.draw === 'maw' || def.draw === 'crawl') {
      ctx.fillStyle = '#241810';
      ctx.fillRect(x - 5, y - 2, 10, 4);
      return;
    }
  }
  if (def.draw === 'doppel' || (def.draw === 'person' && def.behavior === 'ambush' && monster.mode === 'wait')) {
    const look = monster.look ?? { skin: 1, hair: 2, style: 1, shirt: 3, pants: 1, hat: 0 };
    drawHero(ctx, x, y, look, monster.facing, time, false);
    if (def.draw === 'doppel') {
      ctx.fillStyle = '#1a140c';
      ctx.fillRect(x - 3, y - 4, 6, 1);
    }
    tag(ctx, monster.name, x, y - 16, '#f3e6b0');
    return;
  }
  if (def.draw === 'echo') {
    ctx.globalAlpha = 0.55;
    drawHero(ctx, x, y, { skin: 4, hair: 3, style: 1, shirt: 6, pants: 2, hat: 0 }, monster.facing, time, false);
    ctx.globalAlpha = 1;
    return;
  }
  if (def.draw === 'guard') {
    drawGuard(ctx, x, y, monster.name);
    ctx.fillStyle = '#a33b3b';
    ctx.fillRect(x - 1, y - 8, 2, 2);
    return;
  }
  ctx.fillStyle = def.color;
  if (def.draw === 'eyes') {
    ctx.fillStyle = '#120e08';
    ctx.fillRect(x - 6, y - 4, 12, 8);
    ctx.fillStyle = def.color;
    ctx.fillRect(x - 4, y - 2, 2, 2);
    ctx.fillRect(x + 2, y - 2, 2, 2);
    ctx.fillRect(x - 3, y + 2, 6, 1);
  } else if (def.draw === 'dog') {
    ctx.fillRect(x - 7, y - 3, 12, 5);
    ctx.fillRect(x + 4, y - 5, 4, 4);
    ctx.fillStyle = '#1a140c';
    ctx.fillRect(x + 6, y - 4, 1, 1);
    ctx.fillStyle = def.color;
    ctx.fillRect(x - 5, y + 2, 2, 3);
    ctx.fillRect(x + 2, y + 2, 2, 3);
  } else if (def.draw === 'party') {
    ctx.fillRect(x - 4, y - 6, 8, 8);
    ctx.fillStyle = '#f0d78a';
    ctx.fillRect(x - 6, y - 2, 3, 3);
    ctx.fillStyle = '#3a6ea5';
    ctx.fillRect(x + 3, y - 4, 3, 3);
  } else if (def.draw === 'moth') {
    ctx.fillStyle = def.color;
    ctx.fillRect(x - 8, y - 3, 6, 4);
    ctx.fillRect(x + 2, y - 3, 6, 4);
    ctx.fillStyle = '#2a2418';
    ctx.fillRect(x - 1, y - 2, 2, 5);
  } else if (def.draw === 'blob' || def.draw === 'boss') {
    const r = def.draw === 'boss' ? 10 : 6;
    ctx.fillRect(x - r, y - r + 2, r * 2, r);
    ctx.fillStyle = '#1a140c';
    ctx.fillRect(x - 3, y - 2, 2, 2);
    ctx.fillRect(x + 2, y - 2, 2, 2);
    if (def.draw === 'boss') {
      ctx.fillRect(x - 6, y + 1, 2, 2);
      ctx.fillRect(x + 5, y, 2, 2);
    }
  } else if (def.draw === 'crawl' || def.draw === 'worm') {
    ctx.fillRect(x - 6, y - 1, 12, 4);
    ctx.fillRect(x - 3, y - 3, 4, 2);
  } else if (def.draw === 'howl') {
    ctx.fillRect(x - 4, y - 8, 8, 10);
    ctx.fillStyle = '#1a0808';
    ctx.fillRect(x - 2, y - 2, 4, 3);
  } else if (def.draw === 'saint') {
    ctx.fillRect(x - 3, y - 8, 6, 10);
    ctx.fillStyle = '#c43030';
    ctx.fillRect(x + 3, y - 6, 6, 6);
  } else if (def.draw === 'choir') {
    ctx.fillStyle = '#e8e0d0';
    ctx.fillRect(x - 6, y - 4, 4, 4);
    ctx.fillRect(x - 1, y - 6, 4, 4);
    ctx.fillRect(x + 3, y - 3, 4, 4);
  } else if (def.draw === 'tall') {
    ctx.fillRect(x - 3, y - 16, 6, 18);
    ctx.fillStyle = '#f0e2a8';
    ctx.fillRect(x - 2, y - 14, 4, 3);
  } else if (def.draw === 'glitch') {
    ctx.fillRect(x - 4, y - 6, 8, 8);
    ctx.fillStyle = '#f4f4f4';
    ctx.fillRect(x + 3, y - 8, 3, 2);
  } else if (def.draw === 'nest') {
    ctx.fillRect(x - 6, y - 4, 12, 8);
    ctx.strokeStyle = '#f0d78a';
    ctx.strokeRect(x - 4, y - 2, 8, 4);
  } else if (def.draw === 'crab') {
    ctx.fillRect(x - 5, y - 3, 10, 5);
    ctx.fillRect(x - 7, y - 1, 3, 2);
    ctx.fillRect(x + 4, y - 1, 3, 2);
  } else if (def.draw === 'door') {
    ctx.fillStyle = '#243828';
    ctx.fillRect(x - 5, y - 10, 10, 14);
    ctx.fillStyle = '#f0d78a';
    drawText(ctx, 'EXIT', x, y - 6, 1, '#f0d78a', 'center', false);
  } else if (def.draw === 'person') {
    drawHero(ctx, x, y, { skin: 3, hair: 0, style: 1, shirt: monster.kind % 8, pants: monster.kind % 6, hat: 0 }, monster.facing, time, false);
  } else {
    ctx.fillRect(x - 4, y - 4, 8, 8);
  }
  if (monster.hp < monster.maxHp) {
    ctx.fillStyle = '#1a140c';
    ctx.fillRect(x - 6, y - 14, 12, 2);
    ctx.fillStyle = '#d4544a';
    ctx.fillRect(x - 6, y - 14, Math.max(0, Math.round(12 * (monster.hp / monster.maxHp))), 2);
  }
}

export function drawMinimap(ctx: CanvasRenderingContext2D, sim: Sim, ghosts: Ghost[], x: number, y: number, size: number) {
  ctx.fillStyle = '#120e08';
  ctx.fillRect(x - 2, y - 2, size + 4, size + 4);
  ctx.fillStyle = '#07060a';
  ctx.fillRect(x, y, size, size);
  const pcx = chunkOfTile(Math.floor(sim.x / TILE));
  const pcy = chunkOfTile(Math.floor(sim.y / TILE));
  const cells = 7;
  const cell = size / cells;
  const half = (cells / 2) | 0;
  for (let cy = -half; cy <= half; cy++) {
    for (let cx = -half; cx <= half; cx++) {
      if (!sim.explored.has(`${pcx + cx},${pcy + cy}`)) continue;
      const mood = chunkMood(pcx + cx, pcy + cy);
      ctx.fillStyle = mood === 'red' ? '#6a3038' : mood === 'office' ? '#3a4868' : mood === 'village' ? '#c4b15a' : '#6a5438';
      ctx.fillRect(x + (cx + half) * cell, y + (cy + half) * cell, Math.ceil(cell), Math.ceil(cell));
    }
  }
  const scale = cell / (CHUNK * TILE);
  const originX = x + half * cell - pcx * CHUNK * TILE * scale;
  const originY = y + half * cell - pcy * CHUNK * TILE * scale;
  const dot = (wx: number, wy: number, color: string) => {
    const px = originX + wx * scale;
    const py = originY + wy * scale;
    if (px < x || py < y || px > x + size || py > y + size) return;
    ctx.fillStyle = color;
    ctx.fillRect(px - 1, py - 1, 3, 3);
  };
  for (const guard of guardSpots()) dot(guard.wx * TILE, guard.wy * TILE, '#8fba6a');
  dot(MERCHANT.wx * TILE, MERCHANT.wy * TILE, '#f0d78a');
  for (const ghost of ghosts) dot(ghost.x, ghost.y, '#9fd0ff');
  dot(sim.x, sim.y, '#f4f4f4');
}

export function drawBigMap(ctx: CanvasRenderingContext2D, sim: Sim, ghosts: Ghost[], viewW: number, viewH: number) {
  ctx.fillStyle = '#100e0a';
  ctx.fillRect(0, 0, viewW, viewH);
  const scale = viewW > 280 ? 3 : 2;
  const cols = Math.floor(viewW / scale);
  const rows = Math.floor((viewH - 28) / scale);
  const tx0 = Math.floor(sim.x / TILE) - (cols >> 1);
  const ty0 = Math.floor(sim.y / TILE) - (rows >> 1);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const tx = tx0 + x;
      const ty = ty0 + y;
      if (!seenTile(sim, tx, ty)) continue;
      const mood = chunkMood(chunkOfTile(tx), chunkOfTile(ty));
      const tile = tileAt(tx, ty);
      let color = '#6a5438';
      if (tile === Tile.Wall || tile === Tile.Living) color = mood === 'red' ? '#7a3844' : '#d6c15a';
      else if (mood === 'red') color = '#6e3438';
      else if (mood === 'office') color = '#3e4a68';
      else if (mood === 'damp' || tile === Tile.Damp) color = '#3e4c44';
      else if (mood === 'village') color = '#8a7048';
      ctx.fillStyle = color;
      ctx.fillRect(x * scale, 16 + y * scale, scale, scale);
    }
  }
  const mark = (wx: number, wy: number, color: string) => {
    const px = (Math.floor(wx / TILE) - tx0) * scale;
    const py = 16 + (Math.floor(wy / TILE) - ty0) * scale;
    ctx.fillStyle = color;
    ctx.fillRect(px, py, Math.max(2, scale), Math.max(2, scale));
  };
  for (const guard of guardSpots()) mark(guard.wx * TILE, guard.wy * TILE, '#8fba6a');
  mark(MERCHANT.wx * TILE, MERCHANT.wy * TILE, '#f0d78a');
  for (const ghost of ghosts) mark(ghost.x, ghost.y, '#9fd0ff');
  mark(sim.x, sim.y, '#ffffff');
  drawText(ctx, 'MAP  YOU WHITE  PLAYERS BLUE  PEOPLE GREEN', 8, 4, 1, '#f3e6b0', 'left', false);
}
