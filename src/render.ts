import { drawText } from './font';
import { flickerPhase, fixtureBrightness, powerDim, sightTiles } from './fx';
import { ISO_H, ISO_W, worldToScreen } from './iso';
import { ITEMS } from './items';
import { monsterById, type Monster } from './monsters';
import { mix } from './rng';
import { seenTile, type Building, type Drop, type Shot, type Sim } from './sim';
import type { Look } from './types';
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

type Sprite = { depth: number; draw: (ctx: CanvasRenderingContext2D) => void };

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
  ctx.fillStyle = '#07060a';
  ctx.fillRect(0, 0, viewW, viewH);
  const corners = [
    screenToWorld(camX, camY),
    screenToWorld(camX + viewW, camY),
    screenToWorld(camX, camY + viewH),
    screenToWorld(camX + viewW, camY + viewH),
  ];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const c of corners) {
    const tx = Math.floor(c.x / TILE);
    const ty = Math.floor(c.y / TILE);
    minX = Math.min(minX, tx);
    maxX = Math.max(maxX, tx);
    minY = Math.min(minY, ty);
    maxY = Math.max(maxY, ty);
  }
  minX -= 3;
  maxX += 3;
  minY -= 3;
  maxY += 4;
  const ptx = Math.floor(sim.x / TILE);
  const pty = Math.floor(sim.y / TILE);
  const sprites: Sprite[] = [];
  const village = isVillageTile(ptx, pty);
  const dim = village ? 0 : powerDim(sim.clock);
  const radius = sightTiles(sim.lightOn, sim.glow > 0, village, dim);

  for (let ty = minY; ty <= maxY; ty++) {
    for (let tx = minX; tx <= maxX; tx++) {
      if (!seenTile(sim, tx, ty)) continue;
      const at = worldToScreen((tx + 0.5) * TILE, (ty + 0.5) * TILE);
      const sx = at.sx - camX;
      const sy = at.sy - camY;
      if (sx < -40 || sy < -48 || sx > viewW + 40 || sy > viewH + 48) continue;
      const dist = Math.hypot(tx + 0.5 - (sim.x / TILE), ty + 0.5 - (sim.y / TILE));
      const visible = dist <= radius;
      const depth = tx + ty;
      const front = depth > ptx + pty && Math.abs(tx - ptx) <= 2 && Math.abs(ty - pty) <= 2;
      sprites.push({
        depth,
        draw: (g) => {
          g.save();
          drawFloorDiamond(g, sx, sy, tx, ty, sim.clock, reduceFlashing, visible);
          const tile = tileAt(tx, ty);
          const raised = tile === Tile.Wall || (tile === Tile.Living && livingState(tx, ty, sim.clock).phase !== 'down');
          if (raised && front) g.globalAlpha = 0.34;
          if (raised) drawWall(g, sx, sy, tx, ty, sim.clock);
          else {
            g.globalAlpha = 1;
            drawProp(g, sx, sy, tx, ty, tile);
          }
          if (!visible) {
            g.globalAlpha = 1;
            shadeDiamond(g, sx, sy, 'rgba(0,0,0,0.62)');
          } else if (dist > radius * 0.72) {
            g.globalAlpha = 1;
            shadeDiamond(g, sx, sy, `rgba(0,0,0,${(dist / radius) * 0.4})`);
          }
          g.restore();
        },
      });
    }
  }

  const pushActor = (x: number, y: number, draw: (g: CanvasRenderingContext2D, sx: number, sy: number) => void) => {
    const at = worldToScreen(x, y);
    const sx = at.sx - camX;
    const sy = at.sy - camY;
    sprites.push({
      depth: x / TILE + y / TILE + 0.35,
      draw: (g) => draw(g, sx, sy),
    });
  };

  for (const drop of sim.drops) {
    pushActor(drop.x, drop.y, (g, sx, sy) => drawDrop(g, sx, sy, drop));
  }
  for (const building of sim.buildings.concat(sim.remoteBuildings)) {
    pushActor(building.tx * TILE + TILE / 2, building.ty * TILE + TILE / 2, (g, sx, sy) => drawBuilt(g, sx, sy, building));
  }
  for (const monster of sim.monsters) {
    pushActor(monster.x, monster.y, (g, sx, sy) => drawMonster(g, sx, sy, monster, sim.time, sim.attackPose > 0));
  }
  for (const guard of sim.guards) {
    pushActor(guard.x, guard.y, (g, sx, sy) => {
      const moving = guard.state !== 'post';
      drawPerson(g, sx, sy, { skin: 2, hair: 0, style: 1, shirt: 6, pants: 0, hat: 0 }, guard.state === 'engage' ? 0 : 2, sim.time, moving, false, false);
      g.fillStyle = '#c8ccd0';
      g.fillRect(sx + 4, sy - 16, 6, 2);
      tag(g, guard.name, sx, sy - 28, '#f0d78a');
    });
  }
  const merchantAt = worldToScreen(MERCHANT.wx * TILE + TILE / 2, MERCHANT.wy * TILE + TILE / 2);
  sprites.push({
    depth: MERCHANT.wx + MERCHANT.wy + 0.4,
    draw: (g) => {
      const face = Math.floor(sim.time / 2.6) % 4;
      drawPerson(g, merchantAt.sx - camX, merchantAt.sy - camY, { skin: 1, hair: 4, style: 2, shirt: 7, pants: 1, hat: 1 }, face, sim.time, false, false, false);
      tag(g, 'CAROL', merchantAt.sx - camX, merchantAt.sy - camY - 28, '#f0d78a');
    },
  });
  for (const ghost of ghosts) {
    pushActor(ghost.x, ghost.y, (g, sx, sy) => {
      drawPerson(g, sx, sy, ghost.look, ghost.face, sim.time, true, false, false);
      if (ghost.light) pool(g, sx, sy);
      tag(g, ghost.name, sx, sy - 28, '#9fd0ff');
    });
  }
  pushActor(sim.x, sim.y, (g, sx, sy) => {
    const moving = Math.hypot(sim.vx, sim.vy) > 8;
    drawPerson(g, sx, sy, sim.look, sim.face, sim.time, moving, sim.attackPose > 0, sim.hurtCd > 0.35);
    if (sim.lightOn || sim.glow > 0) pool(g, sx, sy);
    if (sim.muzzle > 0 && !reduceFlashing) {
      g.fillStyle = '#f7f3c0';
      g.fillRect(sx + 6, sy - 14, 3, 2);
    }
    tag(g, sim.name, sx, sy - 28, '#f3e6b0');
  });
  if (!reduceFlashing) {
    for (const shot of sim.shots) {
      const t = Math.min(1, shot.age / 0.16);
      const x = shot.x + (shot.tx - shot.x) * t;
      const y = shot.y + (shot.ty - shot.y) * t;
      const at = worldToScreen(x, y);
      sprites.push({
        depth: x / TILE + y / TILE + 0.6,
        draw: (g) => {
          g.fillStyle = '#f4e7a0';
          g.fillRect(at.sx - camX, at.sy - camY - 10, 2, 2);
        },
      });
    }
  }
  sprites.sort((a, b) => a.depth - b.depth);
  for (const sprite of sprites) sprite.draw(ctx);
}

function screenToWorld(sx: number, sy: number): { x: number; y: number } {
  const wx = (sx / (ISO_W / 2) + sy / (ISO_H / 2)) / 2;
  const wy = (sy / (ISO_H / 2) - sx / (ISO_W / 2)) / 2;
  return { x: wx * TILE, y: wy * TILE };
}

function diamond(ctx: CanvasRenderingContext2D, sx: number, sy: number) {
  ctx.beginPath();
  ctx.moveTo(sx, sy - 8);
  ctx.lineTo(sx + 16, sy);
  ctx.lineTo(sx, sy + 8);
  ctx.lineTo(sx - 16, sy);
  ctx.closePath();
}

function shadeDiamond(ctx: CanvasRenderingContext2D, sx: number, sy: number, color: string) {
  ctx.fillStyle = color;
  diamond(ctx, sx, sy);
  ctx.fill();
}

function drawFloorDiamond(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  time: number,
  reduce: boolean,
  visible: boolean,
) {
  const tile = tileAt(tx, ty);
  const mood = chunkMood(chunkOfTile(tx), chunkOfTile(ty));
  const alt = (tx + ty) % 2 === 0;
  let color = alt ? '#6e5840' : '#5c4834';
  if (tile === Tile.Damp || mood === 'damp') color = alt ? '#3c4a44' : '#314038';
  if (mood === 'red') color = alt ? '#6a3036' : '#542830';
  if (mood === 'office') color = alt ? '#3a4464' : '#303a58';
  if (mood === 'dark') color = alt ? '#322c24' : '#28241c';
  if (mood === 'village') color = tile === Tile.Damp ? (alt ? '#4e5a4c' : '#3e4a40') : alt ? '#7a6244' : '#6a5438';
  ctx.fillStyle = color;
  diamond(ctx, sx, sy);
  ctx.fill();
  if (mix(tx, ty, 6) % 6 === 0) {
    ctx.fillStyle = 'rgba(20,12,8,0.35)';
    ctx.fillRect(sx - 4, sy - 1, 5, 2);
    ctx.fillRect(sx + 2, sy + 1, 3, 2);
  }
  if (mix(tx, ty, 8) % 11 === 0) {
    ctx.fillStyle = '#2a2218';
    ctx.fillRect(sx - 6, sy, 2, 1);
    ctx.fillRect(sx + 3, sy - 2, 4, 1);
  }
  if (tile === Tile.Light && visible) {
    const bright = fixtureBrightness(time, flickerPhase(tx, ty), reduce);
    ctx.fillStyle = `rgba(247,243,210,${0.18 * bright})`;
    diamond(ctx, sx, sy);
    ctx.fill();
    ctx.globalAlpha = bright;
    ctx.fillStyle = '#f7f6e2';
    ctx.fillRect(sx - 3, sy - 18, 6, 2);
    ctx.fillStyle = '#d8d2a4';
    ctx.fillRect(sx - 1, sy - 16, 2, 8);
    ctx.globalAlpha = 1;
  }
  if (tile === Tile.Living && livingState(tx, ty, time).phase === 'down') {
    ctx.fillStyle = '#1a1410';
    ctx.fillRect(sx - 4, sy - 1, 8, 3);
  }
}

function drawWall(ctx: CanvasRenderingContext2D, sx: number, sy: number, tx: number, ty: number, time: number) {
  const mood = chunkMood(chunkOfTile(tx), chunkOfTile(ty));
  const red = mood === 'red';
  let h = 20;
  if (tileAt(tx, ty) === Tile.Living) {
    const state = livingState(tx, ty, time);
    h = Math.max(4, Math.round(20 * (1 - state.drop)));
  }
  const paper = red ? '#8a4450' : '#d8c45e';
  const shade = red ? '#5e3038' : '#a89040';
  const stripe = red ? '#9a5460' : '#c9b24c';
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.moveTo(sx - 16, sy);
  ctx.lineTo(sx, sy + 8);
  ctx.lineTo(sx, sy + 8 - h);
  ctx.lineTo(sx - 16, sy - h);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = paper;
  ctx.beginPath();
  ctx.moveTo(sx + 16, sy);
  ctx.lineTo(sx, sy + 8);
  ctx.lineTo(sx, sy + 8 - h);
  ctx.lineTo(sx + 16, sy - h);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = stripe;
  for (let i = 2; i < 14; i += 4) {
    ctx.fillRect(sx + 2 + (i % 3), sy - h + 4 + i, 2, 3);
  }
  ctx.fillStyle = '#5c4a2c';
  ctx.fillRect(sx - 15, sy - 2, 15, 3);
  ctx.fillRect(sx + 1, sy - 2, 14, 3);
  ctx.fillStyle = red ? '#c08088' : '#f0e2a0';
  diamond(ctx, sx, sy - h);
  ctx.fill();
  if (mix(tx, ty, 2) % 9 === 0) {
    ctx.fillStyle = 'rgba(40,30,10,0.45)';
    ctx.fillRect(sx + 6, sy - h + 8, 4, 5);
  }
}

function drawProp(ctx: CanvasRenderingContext2D, sx: number, sy: number, tx: number, ty: number, tile: number) {
  if (tile === Tile.Furniture) {
    const hue = mix(tx, ty, 4) % 3;
    ctx.fillStyle = hue === 0 ? '#8a4030' : hue === 1 ? '#6a5030' : '#4a4038';
    ctx.fillRect(sx - 7, sy - 10, 14, 8);
    ctx.fillStyle = '#e6d7a0';
    ctx.fillRect(sx - 7, sy - 12, 14, 3);
    ctx.fillStyle = '#2a2018';
    ctx.fillRect(sx - 6, sy - 2, 2, 4);
    ctx.fillRect(sx + 4, sy - 2, 2, 4);
  } else if (tile === Tile.Kitchen) {
    ctx.fillStyle = '#4a4034';
    ctx.fillRect(sx - 8, sy - 8, 16, 8);
    ctx.fillStyle = '#d8d4c8';
    ctx.fillRect(sx - 7, sy - 10, 14, 3);
    ctx.fillStyle = '#222';
    ctx.fillRect(sx - 4, sy - 6, 3, 3);
    ctx.fillStyle = '#a33b3b';
    ctx.fillRect(sx + 2, sy - 6, 3, 3);
  } else if (tile === Tile.Bed) {
    ctx.fillStyle = '#6a3038';
    ctx.fillRect(sx - 7, sy - 8, 14, 8);
    ctx.fillStyle = '#efe2cc';
    ctx.fillRect(sx - 6, sy - 7, 5, 3);
  } else if (tile === Tile.Tent) {
    ctx.fillStyle = '#6a7a48';
    ctx.beginPath();
    ctx.moveTo(sx, sy - 14);
    ctx.lineTo(sx - 8, sy);
    ctx.lineTo(sx + 8, sy);
    ctx.fill();
    ctx.fillStyle = '#1a140c';
    ctx.fillRect(sx - 2, sy - 6, 4, 6);
  } else if (tile === Tile.Fence) {
    ctx.fillStyle = '#6a5430';
    ctx.fillRect(sx - 8, sy - 8, 2, 10);
    ctx.fillRect(sx + 6, sy - 8, 2, 10);
    ctx.fillRect(sx - 8, sy - 5, 14, 2);
  } else if (tile === Tile.Sign) {
    ctx.fillStyle = '#888';
    ctx.fillRect(sx - 1, sy - 4, 2, 8);
    ctx.fillStyle = '#c43030';
    ctx.fillRect(sx - 5, sy - 12, 10, 8);
    ctx.fillStyle = '#f4f4f4';
    ctx.fillRect(sx - 3, sy - 9, 6, 2);
  } else if (tile === Tile.Debris) {
    ctx.fillStyle = '#8a7a58';
    ctx.fillRect(sx - 3, sy - 2, 4, 2);
    ctx.fillStyle = '#c4b15a';
    ctx.fillRect(sx + 2, sy - 1, 2, 2);
  } else if (tile === Tile.Gate) {
    ctx.fillStyle = '#3a3428';
    ctx.fillRect(sx - 8, sy + 2, 16, 3);
  }
}

function drawDrop(ctx: CanvasRenderingContext2D, sx: number, sy: number, drop: Drop) {
  const gear = ITEMS[drop.item];
  ctx.fillStyle = gear?.gun ? '#c8ccd0' : gear?.kind === 'armor' ? '#6a7a90' : '#f0d78a';
  ctx.fillRect(sx - 3, sy - 8, 6, 5);
  ctx.fillStyle = '#1a140c';
  ctx.fillRect(sx - 1, sy - 6, 2, 2);
}

function drawBuilt(ctx: CanvasRenderingContext2D, sx: number, sy: number, building: Building) {
  if (building.kind === 'camp') {
    ctx.fillStyle = '#6a5430';
    ctx.fillRect(sx - 5, sy - 2, 10, 3);
    ctx.fillStyle = '#e07030';
    ctx.fillRect(sx - 2, sy - 8, 4, 6);
    ctx.fillStyle = '#f0d78a';
    ctx.fillRect(sx - 1, sy - 10, 2, 3);
    return;
  }
  ctx.fillStyle = building.kind === 'rtent' ? '#8a6840' : '#5a7a48';
  ctx.beginPath();
  ctx.moveTo(sx, sy - 16);
  ctx.lineTo(sx - 9, sy);
  ctx.lineTo(sx + 9, sy);
  ctx.fill();
  ctx.fillStyle = '#1a140c';
  ctx.fillRect(sx - 2, sy - 7, 4, 7);
}

function pool(ctx: CanvasRenderingContext2D, sx: number, sy: number) {
  ctx.fillStyle = 'rgba(247,243,210,0.16)';
  ctx.beginPath();
  ctx.ellipse(sx, sy, 18, 9, 0, 0, Math.PI * 2);
  ctx.fill();
}

function tag(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, color: string) {
  drawText(ctx, name.slice(0, 14), Math.round(x), Math.round(y), 1, color, 'center', true);
}

export function drawHero(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  look: Look,
  face: number,
  time: number,
  hurt: boolean,
) {
  const at = { sx: x, sy: y };
  drawPerson(ctx, at.sx, at.sy, look, face, time, true, false, hurt);
}

function drawPerson(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  look: Look,
  face: number,
  time: number,
  moving: boolean,
  attack: boolean,
  hurt: boolean,
) {
  const step = moving ? Math.floor(time * 2) % 2 : 0;
  const bob = moving ? step : Math.floor(time) % 2 === 0 ? 0 : 1;
  const lunge = attack ? 3 : 0;
  const px = Math.round(sx);
  const py = Math.round(sy) - 16 - bob;
  const skin = SKIN[look.skin] ?? SKIN[0]!;
  const hair = HAIR[look.hair] ?? HAIR[0]!;
  const shirt = look.hat === 3 ? '#e6d36a' : (SHIRT[look.shirt] ?? SHIRT[0]!);
  const pants = PANTS[look.pants] ?? PANTS[0]!;
  const flip = face === 1 ? -1 : 1;
  ctx.fillStyle = '#1a140c';
  ctx.fillRect(px - 4, py + 12, 3, 2);
  ctx.fillRect(px + 1, py + 12, 3, 2);
  ctx.fillStyle = pants;
  ctx.fillRect(px - 3, py + 6, 2, 6 + (step ? 1 : 0));
  ctx.fillRect(px + 1, py + 6, 2, 6 + (step ? 0 : 1));
  ctx.fillStyle = shirt;
  ctx.fillRect(px - 4, py + 1, 8, 6);
  if (attack) {
    ctx.fillStyle = skin;
    ctx.fillRect(px + 4 * flip + lunge, py + 2, 4, 2);
  }
  ctx.fillStyle = skin;
  ctx.fillRect(px - 3, py - 4, 6, 6);
  ctx.fillStyle = '#1a140c';
  if (face === 3) {
    ctx.fillStyle = hair;
  } else if (face === 1) ctx.fillRect(px - 2, py - 2, 1, 1);
  else if (face === 2) ctx.fillRect(px + 1, py - 2, 1, 1);
  else {
    ctx.fillRect(px - 2, py - 2, 1, 1);
    ctx.fillRect(px + 1, py - 2, 1, 1);
    ctx.fillRect(px - 1, py, 3, 1);
  }
  if (look.hat === 4) {
    ctx.fillStyle = '#f4f0c0';
    ctx.fillRect(px - 2, py - 2, 1, 1);
    ctx.fillRect(px + 1, py - 2, 1, 1);
  }
  if (look.style !== 0) {
    ctx.fillStyle = hair;
    ctx.fillRect(px - 3, py - 6, 6, 3);
    if (look.style === 2) ctx.fillRect(px - 4, py - 4, 2, 4);
    if (look.style === 3) ctx.fillRect(px - 5, py - 7, 2, 2);
  }
  if (look.hat === 1) {
    ctx.fillStyle = '#6a3038';
    ctx.fillRect(px - 4, py - 6, 8, 2);
  } else if (look.hat === 2) {
    ctx.fillStyle = '#e23b6a';
    ctx.fillRect(px - 1, py - 10, 2, 4);
    ctx.fillStyle = '#f0d78a';
    ctx.fillRect(px - 3, py - 6, 6, 2);
  }
  if (hurt) {
    ctx.fillStyle = 'rgba(90,16,16,0.4)';
    ctx.fillRect(px - 5, py - 8, 10, 18);
  }
}

export function drawMonster(ctx: CanvasRenderingContext2D, x: number, y: number, monster: Monster, time: number, _attack: boolean) {
  const def = monsterById(monster.kind);
  const moving = monster.mode === 'chase' || monster.mode === 'wander' || monster.mode === 'investigate' || monster.mode === 'stalk' || monster.mode === 'flee';
  const step = moving ? Math.floor(time * 2) % 2 : 0;
  const sx = Math.round(x);
  const sy = Math.round(y) - 8 - step;
  if ((def.behavior === 'ambush' || def.behavior === 'trap') && monster.mode === 'wait' && def.draw !== 'person') {
    if (def.draw === 'crab') {
      ctx.fillStyle = '#6a5030';
      ctx.fillRect(sx - 6, sy - 4, 12, 6);
      ctx.fillRect(sx - 5, sy - 8, 2, 4);
      ctx.fillRect(sx + 3, sy - 8, 2, 4);
      return;
    }
    ctx.fillStyle = '#241810';
    ctx.fillRect(sx - 6, sy - 2, 12, 3);
    return;
  }
  if (def.draw === 'doppel' || (def.behavior === 'ambush' && def.draw === 'person' && monster.mode === 'wait')) {
    const look = monster.look ?? { skin: 1, hair: 2, style: 1, shirt: 3, pants: 1, hat: 0 };
    drawPerson(ctx, x, y, look, monster.facing, time, moving, monster.mode === 'chase', false);
    if (def.draw === 'doppel') {
      ctx.fillStyle = '#1a140c';
      ctx.fillRect(sx - 3, y - 18, 6, 1);
    }
    tag(ctx, monster.name, x, y - 30, '#f3e6b0');
    return;
  }
  if (def.draw === 'echo') {
    ctx.globalAlpha = 0.5;
    drawPerson(ctx, x, y, { skin: 4, hair: 3, style: 1, shirt: 6, pants: 2, hat: 0 }, monster.facing, time, moving, false, false);
    ctx.globalAlpha = 1;
    return;
  }
  if (def.draw === 'guard') {
    drawPerson(ctx, x, y, { skin: 2, hair: 0, style: 1, shirt: 6, pants: 0, hat: 0 }, monster.facing, time, moving, false, false);
    ctx.fillStyle = '#a33b3b';
    ctx.fillRect(sx - 1, sy - 10, 2, 2);
    tag(ctx, monster.name, x, y - 30, '#f0d78a');
    return;
  }
  ctx.fillStyle = def.color;
  if (def.draw === 'eyes') {
    ctx.fillStyle = '#100e0a';
    ctx.fillRect(sx - 7, sy - 8, 14, 10);
    ctx.fillStyle = def.color;
    ctx.fillRect(sx - 4, sy - 5, 2, 2);
    ctx.fillRect(sx + 2, sy - 5, 2, 2);
    ctx.fillRect(sx - 4, sy - 1, 8, 1);
    ctx.fillRect(sx - 5, sy - 12, 2, 4);
    ctx.fillRect(sx + 3, sy - 12, 2, 4);
  } else if (def.draw === 'dog') {
    ctx.fillRect(sx - 8, sy - 4, 14, 5);
    ctx.fillRect(sx + 4, sy - 7, 5, 4);
    ctx.fillStyle = '#1a140c';
    ctx.fillRect(sx + 7, sy - 6, 1, 1);
    ctx.fillStyle = def.color;
    ctx.fillRect(sx - 6, sy + 1, 2, 3 + step);
    ctx.fillRect(sx + 2, sy + 1, 2, 3 + (1 - step));
  } else if (def.draw === 'party') {
    ctx.fillRect(sx - 5, sy - 10, 10, 10);
    ctx.fillStyle = '#f0d78a';
    ctx.fillRect(sx - 7, sy - 4, 3, 3);
    ctx.fillStyle = '#3a6ea5';
    ctx.fillRect(sx + 4, sy - 7, 3, 3);
    ctx.fillStyle = '#1a140c';
    ctx.fillRect(sx - 2, sy - 6, 1, 1);
    ctx.fillRect(sx + 1, sy - 6, 1, 1);
  } else if (def.draw === 'moth') {
    const wing = step ? 7 : 5;
    ctx.fillStyle = def.color;
    ctx.fillRect(sx - wing - 2, sy - 6, wing, 5);
    ctx.fillRect(sx + 2, sy - 6, wing, 5);
    ctx.fillStyle = '#2a2418';
    ctx.fillRect(sx - 1, sy - 8, 2, 8);
  } else if (def.draw === 'blob' || def.draw === 'boss') {
    const r = def.draw === 'boss' ? 12 : 7;
    ctx.fillRect(sx - r, sy - r, r * 2, r + 2);
    ctx.fillStyle = '#1a140c';
    ctx.fillRect(sx - 4, sy - 4, 2, 2);
    ctx.fillRect(sx + 2, sy - 4, 2, 2);
    if (def.draw === 'boss') {
      ctx.fillStyle = def.color;
      ctx.fillRect(sx - r - 2, sy - 2, 3, 6);
      ctx.fillRect(sx + r - 1, sy - 2, 3, 6);
      ctx.fillRect(sx - 2, sy - r - 4, 4, 4);
    }
  } else if (def.draw === 'howl') {
    ctx.fillRect(sx - 5, sy - 14, 10, 14);
    ctx.fillStyle = '#1a0808';
    ctx.fillRect(sx - 3, sy - 6, 6, monster.mode === 'windup' ? 4 : 2);
  } else if (def.draw === 'tall') {
    ctx.fillRect(sx - 3, sy - 26, 6, 26);
    ctx.fillStyle = '#f0e2a8';
    ctx.fillRect(sx - 2, sy - 24, 4, 4);
    ctx.fillStyle = '#1a140c';
    ctx.fillRect(sx - 1, sy - 23, 1, 1);
    ctx.fillRect(sx + 1, sy - 23, 1, 1);
  } else if (def.draw === 'door') {
    ctx.fillStyle = '#243828';
    ctx.fillRect(sx - 6, sy - 18, 12, 18);
    drawText(ctx, 'EXIT', sx, sy - 12, 1, '#f0d78a', 'center', false);
    ctx.fillStyle = '#1a140c';
    ctx.fillRect(sx - 3, sy - 4, 6, 2);
  } else if (def.draw === 'person') {
    drawPerson(ctx, x, y, { skin: 3, hair: monster.kind % 6, style: 1, shirt: monster.kind % 8, pants: monster.kind % 6, hat: 0 }, monster.facing, time, moving, monster.mode === 'chase', false);
  } else {
    ctx.fillRect(sx - 5, sy - 8, 10, 8);
    ctx.fillStyle = '#1a140c';
    ctx.fillRect(sx - 2, sy - 5, 1, 1);
    ctx.fillRect(sx + 1, sy - 5, 1, 1);
  }
  if (monster.hp < monster.maxHp) {
    ctx.fillStyle = '#1a140c';
    ctx.fillRect(sx - 6, sy - 20, 12, 2);
    ctx.fillStyle = '#d4544a';
    ctx.fillRect(sx - 6, sy - 20, Math.max(0, Math.round(12 * (monster.hp / monster.maxHp))), 2);
  }
}

function blip(ctx: CanvasRenderingContext2D, wx: number, wy: number, originX: number, originY: number, color: string, camX: number, camY: number) {
  const at = worldToScreen(wx, wy);
  const px = at.sx - camX;
  const py = at.sy - camY;
  if (px < originX || py < originY || px > originX + 80 || py > originY + 70) return;
  ctx.fillStyle = color;
  ctx.fillRect(px - 1, py - 1, 3, 3);
}

export function drawMinimap(ctx: CanvasRenderingContext2D, sim: Sim, ghosts: Ghost[], x: number, y: number, size: number) {
  ctx.fillStyle = '#120e08';
  ctx.fillRect(x - 2, y - 2, size + 4, size + 4);
  ctx.fillStyle = '#07060a';
  ctx.fillRect(x, y, size, size);
  const scale = 1.15;
  const cam = worldToScreen(sim.x, sim.y);
  const half = size / 2;
  const tx0 = Math.floor(sim.x / TILE) - 18;
  const ty0 = Math.floor(sim.y / TILE) - 18;
  for (let ty = ty0; ty < ty0 + 36; ty++) {
    for (let tx = tx0; tx < tx0 + 36; tx++) {
      if (!seenTile(sim, tx, ty)) continue;
      const at = worldToScreen((tx + 0.5) * TILE, (ty + 0.5) * TILE);
      const px = x + half + (at.sx - cam.sx) * scale;
      const py = y + half + (at.sy - cam.sy) * scale;
      if (px < x || py < y || px > x + size - 1 || py > y + size - 1) continue;
      const mood = chunkMood(chunkOfTile(tx), chunkOfTile(ty));
      ctx.fillStyle = mood === 'red' ? '#6a3038' : mood === 'village' ? '#c4b15a' : '#6a5438';
      ctx.fillRect(px, py, 2, 1);
    }
  }
  const mark = (wx: number, wy: number, color: string) => {
    const at = worldToScreen(wx, wy);
    const px = x + half + (at.sx - cam.sx) * scale;
    const py = y + half + (at.sy - cam.sy) * scale;
    if (px < x || py < y || px > x + size || py > y + size) return;
    ctx.fillStyle = color;
    ctx.fillRect(px - 1, py - 1, 3, 3);
  };
  for (const guard of guardSpots()) mark(guard.wx * TILE, guard.wy * TILE, '#8fba6a');
  mark(MERCHANT.wx * TILE, MERCHANT.wy * TILE, '#f0d78a');
  for (const ghost of ghosts) mark(ghost.x, ghost.y, '#9fd0ff');
  mark(sim.x, sim.y, '#ffffff');
  void blip;
}

export function drawBigMap(ctx: CanvasRenderingContext2D, sim: Sim, ghosts: Ghost[], viewW: number, viewH: number) {
  ctx.fillStyle = '#100e0a';
  ctx.fillRect(0, 0, viewW, viewH);
  const scale = viewW > 280 ? 1.4 : 1;
  const cam = worldToScreen(sim.x, sim.y);
  const halfX = viewW / 2;
  const halfY = viewH / 2;
  const span = Math.ceil(viewW / scale / 8);
  const tx0 = Math.floor(sim.x / TILE) - span;
  const ty0 = Math.floor(sim.y / TILE) - span;
  for (let ty = ty0; ty < ty0 + span * 2; ty++) {
    for (let tx = tx0; tx < tx0 + span * 2; tx++) {
      if (!seenTile(sim, tx, ty)) continue;
      const at = worldToScreen((tx + 0.5) * TILE, (ty + 0.5) * TILE);
      const px = halfX + (at.sx - cam.sx) * scale;
      const py = halfY + (at.sy - cam.sy) * scale;
      if (px < 0 || py < 12 || px > viewW || py > viewH - 20) continue;
      const tile = tileAt(tx, ty);
      const mood = chunkMood(chunkOfTile(tx), chunkOfTile(ty));
      let color = '#6a5438';
      if (tile === Tile.Wall || tile === Tile.Living) color = mood === 'red' ? '#7a3844' : '#d6c15a';
      else if (mood === 'red') color = '#6e3438';
      else if (mood === 'office') color = '#3e4a68';
      else if (mood === 'damp' || tile === Tile.Damp) color = '#3e4c44';
      else if (mood === 'village') color = '#8a7048';
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(px, py - 2 * scale);
      ctx.lineTo(px + 4 * scale, py);
      ctx.lineTo(px, py + 2 * scale);
      ctx.lineTo(px - 4 * scale, py);
      ctx.fill();
    }
  }
  const mark = (wx: number, wy: number, color: string) => {
    const at = worldToScreen(wx, wy);
    const px = halfX + (at.sx - cam.sx) * scale;
    const py = halfY + (at.sy - cam.sy) * scale;
    ctx.fillStyle = color;
    ctx.fillRect(px - 2, py - 2, 4, 4);
  };
  for (const guard of guardSpots()) mark(guard.wx * TILE, guard.wy * TILE, '#8fba6a');
  mark(MERCHANT.wx * TILE, MERCHANT.wy * TILE, '#f0d78a');
  for (const ghost of ghosts) mark(ghost.x, ghost.y, '#9fd0ff');
  mark(sim.x, sim.y, '#ffffff');
  drawText(ctx, 'MAP  YOU WHITE  PLAYERS BLUE  PEOPLE GREEN', 8, 6, 1, '#f3e6b0', 'left', false);
}
