import { BUILD } from './build';
import { Sound } from './audio';
import { drawText } from './font';
import { Link } from './link';
import { ITEMS, RECIPES, SHOP, addItem, type ItemId } from './items';
import { MONSTERS } from './monsters';
import { moveHz } from './netmsg';
import { worldToScreen } from './iso';
import { drawBigMap, drawHero, drawMinimap, drawWorld, type Ghost } from './render';
import {
  claimId,
  addRemoteDrop,
  adoptMonsters,
  createSim,
  currentHint,
  damageMonster,
  equipSelected,
  forceSpawn,
  hatOptions,
  respawn,
  simToSave,
  stepSim,
  takeAuthority,
  tryBuy,
  tryCraft,
  trySell,
  swapInv,
  type Sim,
  type SimInput,
} from './sim';
import {
  deleteSlot,
  listSlots,
  newSave,
  readPlayerId,
  readSettings,
  readSlot,
  writeSettings,
  writeSlot,
  type Kv,
  type SaveV1,
  type Settings,
} from './save';
import { funnyName, sanitizeName } from './names';
import { randomLook, type Look } from './types';
import { button, hitAt, meter, slider, type Hit } from './ui';
import {
  CHUNK,
  MERCHANT_LINES,
  chunkOfTile,
  SPAWN,
  TILE,
  Tile,
  getChunk,
  isVillageTile,
  livingState,
  structuralWalk,
} from './world';

type Screen = 'title' | 'slots' | 'custom' | 'help' | 'settings' | 'play' | 'inv' | 'map' | 'shop' | 'pause' | 'bestiary' | 'dead' | 'confirm';

const browserKv: Kv = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: (key) => localStorage.removeItem(key),
};

export class Game {
  private screen: Screen = 'title';
  private sim: Sim | null = null;
  private settings: Settings;
  private link: Link | null = null;
  private sound = new Sound();
  private hits: Hit[] = [];
  private keys = new Set<string>();
  private pressed = new Set<string>();
  private pointers = new Map<number, { x: number; y: number; sx: number; sy: number; stick: boolean }>();
  private stick = { on: false, x: 0, y: 0, cx: 0, cy: 0 };
  private forceTouch = false;
  private sawTouch = false;
  private camX = 0;
  private camY = 0;
  private shake = 0;
  private viewW = 320;
  private viewH = 180;
  private scale = 2;
  private preview: string | null = null;
  private clockLock: number | null = null;
  private saveT = 0;
  private hbT = 0;
  private mvT = 0;
  private snapT = 0;
  private toasts: { text: string; age: number }[] = [];
  private menu = 0;
  private slotSel = 0;
  private bestiaryPage = 0;
  private shopLine = 0;
  private swapFrom = -1;
  private confirm: { text: string; yes: () => void } | null = null;
  private customSlot: 0 | 1 | 2 = 0;
  private customLook: Look = randomLook(1);
  private nameBox = { x: 0, y: 0, w: 0, h: 0 };
  private drag: string | null = null;
  private playerId: string;
  private netId: string;
  private status = 'ALONE';
  private ghosts = new Map<string, Ghost & { tx: number; ty: number }>();
  private liveText = '';
  private last = 0;
  private settingsBack: Screen = 'title';

  constructor(
    private canvas: HTMLCanvasElement,
    private nameEl: HTMLInputElement,
    private live: HTMLElement,
  ) {
    this.settings = readSettings(browserKv);
    this.playerId = readPlayerId(browserKv);
    this.netId = `${this.playerId.slice(0, 8)}${Math.random().toString(36).slice(2, 5)}`;
    this.preview = new URLSearchParams(location.search).get('preview');
    this.forceTouch = this.preview === 'touch' || window.matchMedia('(pointer: coarse)').matches;
  }

  start() {
    this.layout();
    window.addEventListener('resize', () => this.layout());
    window.addEventListener('keydown', (ev) => this.onKey(ev, true));
    window.addEventListener('keyup', (ev) => this.onKey(ev, false));
    this.canvas.addEventListener('pointerdown', (ev) => this.onDown(ev));
    this.canvas.addEventListener('pointermove', (ev) => this.onMove(ev));
    window.addEventListener('pointerup', (ev) => this.onUp(ev));
    this.canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.autosave(true);
    });
    if (this.preview && this.preview !== 'title') this.bootPreview(this.preview);
    requestAnimationFrame((t) => this.frame(t));
  }

  private layout() {
    const cssW = Math.max(320, window.innerWidth);
    const cssH = Math.max(240, window.innerHeight);
    // Keep the pixels chunky, and keep enough of them for menus and the HUD.
    let scale = Math.floor(cssH / 300);
    scale = Math.max(1, Math.min(3, scale));
    if (cssW / scale < 168) scale = Math.max(1, Math.floor(cssW / 168));
    this.scale = scale;
    this.viewW = Math.max(168, Math.floor(cssW / this.scale));
    this.viewH = Math.max(200, Math.floor(cssH / this.scale));
    this.canvas.width = this.viewW;
    this.canvas.height = this.viewH;
    this.canvas.style.width = `${this.viewW * this.scale}px`;
    this.canvas.style.height = `${this.viewH * this.scale}px`;
  }

  private frame(t: number) {
    const dt = Math.min(0.05, this.last ? (t - this.last) / 1000 : 0.016);
    this.last = t;
    this.update(dt);
    this.draw();
    requestAnimationFrame((now) => this.frame(now));
  }

  private update(dt: number) {
    const sim = this.sim;
    if (sim) {
      sim.paused = this.screen !== 'play';
      sim.clock = this.clockLock ?? Date.now() / 1000;
      this.syncNet(dt);
      const playing = this.screen === 'play';
      const axis = this.axis();
      const input: SimInput = {
        x: playing ? axis.x : 0,
        y: playing ? axis.y : 0,
        run: playing && (this.keys.has('shift') || (this.stick.on && Math.hypot(this.stick.x, this.stick.y) > 0.9)),
        attack: playing && this.consume('attack'),
        interact: playing && this.consume('interact'),
        light: playing && this.consume('light'),
        hot: this.consumeHot(),
      };
      stepSim(sim, input, dt);
      this.flushNet();
      this.drain(sim);
      this.lerpGhosts(dt);
      const focus = worldToScreen(sim.x, sim.y);
      const targetX = focus.sx - this.viewW / 2;
      const targetY = focus.sy - this.viewH / 2;
      this.camX += (targetX - this.camX) * Math.min(1, dt * 8);
      this.camY += (targetY - this.camY) * Math.min(1, dt * 8);
      if (!this.preview && this.screen !== 'title') {
        this.saveT += dt;
        if (this.saveT > 8) this.autosave(false);
      }
    }
    for (const toast of this.toasts) toast.age += dt;
    this.toasts = this.toasts.filter((toast) => toast.age < 3.2);
    this.sound.setVolumes(this.settings.music, this.settings.sfx);
    this.sound.update(sim, (this.last || 0) / 1000);
    this.placeName();
    const spoken = this.screen === 'play' && sim ? `Playing as ${sim.name}. ${this.status}` : this.screen;
    if (spoken !== this.liveText) {
      this.live.textContent = spoken;
      this.liveText = spoken;
    }
  }

  private draw() {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    this.hits = [];
    ctx.fillStyle = '#100e0a';
    ctx.fillRect(0, 0, this.viewW, this.viewH);
    if (this.screen === 'title') this.drawTitle(ctx);
    else if (this.screen === 'slots') this.drawSlots(ctx);
    else if (this.screen === 'custom') this.drawCustom(ctx);
    else if (this.screen === 'help') this.drawHelp(ctx);
    else if (this.screen === 'settings') this.drawSettings(ctx);
    else if (this.screen === 'confirm') this.drawConfirm(ctx);
    else if (this.sim) this.drawRun(ctx, this.sim);
    this.placeName();
  }

  private drawTitle(ctx: CanvasRenderingContext2D) {
    this.paintRoom(ctx);
    const saves = listSlots(browserKv).filter((s): s is SaveV1 => Boolean(s));
    const items = saves.length ? ['CONTINUE', 'SLOTS', 'HOW TO PLAY', 'SETTINGS'] : ['PLAY', 'HOW TO PLAY', 'SETTINGS'];
    const titleSize = this.viewW < 280 ? 2 : this.viewH < 280 ? 3 : 4;
    const top = 16;
    ctx.fillStyle = 'rgba(16,12,8,0.82)';
    ctx.fillRect(Math.max(8, this.viewW / 2 - 110), top - 4, Math.min(220, this.viewW - 16), titleSize * 24 + 8);
    drawText(ctx, 'MINI', this.viewW / 2, top, titleSize, '#f4e7a4', 'center');
    drawText(ctx, 'BACKROOMS', this.viewW / 2, top + titleSize * 9, titleSize, '#f4e7a4', 'center');
    drawText(ctx, 'NOCLIP. SURVIVE. REMEMBER.', this.viewW / 2, top + titleSize * 18 + 4, 1, '#d8c888', 'center', false);
    this.menu = Math.max(0, Math.min(items.length - 1, this.menu));
    const btnH = 22;
    const gap = 6;
    const block = items.length * (btnH + gap);
    let y = this.viewH - block - 20;
    const textBottom = top + titleSize * 20 + 8;
    if (y < textBottom) y = textBottom;
    items.forEach((label, i) => {
      button(ctx, this.hits, `title-${i}`, this.viewW / 2 - 74, y, 148, btnH, label, i === this.menu);
      y += btnH + gap;
    });
    drawText(ctx, `BUILD ${BUILD}`, 8, this.viewH - 10, 1, '#8a7a58', 'left', false);
    drawText(ctx, this.settings.reduceFlashing ? 'STEADY LAMPS' : 'SOFT LAMP DIM', this.viewW - 8, this.viewH - 10, 1, '#8a7a58', 'right', false);
  }

  private paintRoom(ctx: CanvasRenderingContext2D) {
    for (let y = 0; y < this.viewH; y += 8) {
      for (let x = 0; x < this.viewW; x += 8) {
        ctx.fillStyle = (x / 8 + y / 8) % 2 === 0 ? '#6a5438' : '#5a4630';
        if (y < 36 || y > this.viewH - 28 || x < 8 || x > this.viewW - 16) ctx.fillStyle = (x / 4) % 2 === 0 ? '#d6c15a' : '#c9b24c';
        ctx.fillRect(x, y, 8, 8);
      }
    }
    ctx.fillStyle = '#07060a';
    ctx.fillRect(this.viewW - 36, 8, 24, 28);
    ctx.fillStyle = '#f4f0c8';
    ctx.fillRect(this.viewW - 30, 16, 3, 3);
    ctx.fillRect(this.viewW - 20, 16, 3, 3);
    ctx.fillRect(this.viewW - 28, 26, 10, 2);
    drawHero(ctx, 46, this.viewH - 48, randomLook(2), 2, (this.last || 0) / 1000, false);
    ctx.fillStyle = '#f7f6e4';
    ctx.fillRect(this.viewW / 2 - 10, 8, 20, 3);
  }

  private drawSlots(ctx: CanvasRenderingContext2D) {
    drawText(ctx, 'THREE BEDS', this.viewW / 2, 16, 2, '#f4e7a4', 'center');
    const slots = listSlots(browserKv);
    this.slotSel = Math.max(0, Math.min(2, this.slotSel));
    slots.forEach((save, i) => {
      const y = 40 + i * 36;
      button(ctx, this.hits, `slot-${i}`, 16, y, this.viewW - 32, 30, save ? `${i + 1} ${save.name} ${Math.floor(save.score)}` : `${i + 1} EMPTY`, i === this.slotSel);
    });
    const chosen = slots[this.slotSel];
    let x = 16;
    if (chosen) {
      button(ctx, this.hits, 'load', x, this.viewH - 70, 70, 24, 'LOAD', false);
      x += 76;
    }
    button(ctx, this.hits, 'new', x, this.viewH - 70, 78, 24, 'NEW GAME', false);
    x += 84;
    if (chosen) button(ctx, this.hits, 'delete', x, this.viewH - 70, 70, 24, 'DELETE', false);
    button(ctx, this.hits, 'back', 16, this.viewH - 36, 70, 24, 'BACK', false);
  }

  private drawCustom(ctx: CanvasRenderingContext2D) {
    drawText(ctx, 'WHO ARE YOU', this.viewW / 2, 14, 2, '#f4e7a4', 'center');
    this.nameBox = { x: this.viewW / 2 - 80, y: 36, w: 160, h: 22 };
    ctx.fillStyle = '#241c10';
    ctx.fillRect(this.nameBox.x, this.nameBox.y, this.nameBox.w, this.nameBox.h);
    button(ctx, this.hits, 'random', this.viewW / 2 - 50, 64, 100, 22, 'RANDOM NAME', false);
    const rows: [string, string, number][] = [
      ['SKIN', 'skin', 5],
      ['HAIR', 'hair', 5],
      ['CUT', 'style', 3],
      ['SHIRT', 'shirt', 7],
      ['PANTS', 'pants', 5],
    ];
    rows.forEach((row, i) => {
      const y = 96 + i * 22;
      button(ctx, this.hits, `${row[1]}-`, 16, y, 22, 18, '-', false);
      drawText(ctx, `${row[0]} ${this.lookValue(row[1]) + 1}`, 48, y + 4, 1, '#f3e6b0', 'left', false);
      button(ctx, this.hits, `${row[1]}+`, 120, y, 22, 18, '+', false);
    });
    drawHero(ctx, this.viewW - 48, 150, this.customLook, 0, (this.last || 0) / 1000, false);
    button(ctx, this.hits, 'start', this.viewW / 2 - 50, this.viewH - 36, 100, 24, 'WAKE UP', false);
    button(ctx, this.hits, 'back', 12, this.viewH - 36, 60, 24, 'BACK', false);
  }

  private lookValue(field: string): number {
    if (field === 'skin') return this.customLook.skin;
    if (field === 'hair') return this.customLook.hair;
    if (field === 'style') return this.customLook.style;
    if (field === 'shirt') return this.customLook.shirt;
    return this.customLook.pants;
  }

  private drawHelp(ctx: CanvasRenderingContext2D) {
    const lines = [
      'WALK THE YELLOW HALLS.',
      'EAT FROM THE KITCHENS.',
      'CAROL TRADES TICKETS.',
      'GUARDS HOLD THE GATES.',
      'HUNGER, HURT, AND DREAD',
      'ALL RUN OUT TOGETHER.',
      'CRAFT A TENT TO CAMP.',
      'FIRES CALM YOU AND CALL HOUNDS.',
      'FARTHER OUT, IT GETS STRANGER.',
      'THE MAP HIDES MONSTERS.',
      'WASD OR ARROWS. E USE. F LIGHT.',
      'SPACE HITS. I BAG. M MAP. ESC PAUSE.',
      'TOUCH: STICK AND THE BUTTONS.',
    ];
    lines.forEach((line, i) => drawText(ctx, line, 12, 16 + i * 12, 1, '#f3e6b0', 'left', false));
    button(ctx, this.hits, 'back', 16, this.viewH - 32, 70, 24, 'BACK', false);
  }

  private drawSettings(ctx: CanvasRenderingContext2D) {
    drawText(ctx, 'SETTINGS', this.viewW / 2, 16, 2, '#f4e7a4', 'center');
    slider(ctx, this.hits, 'music', 20, 48, this.viewW - 40, this.settings.music, `MUSIC ${Math.round(this.settings.music * 100)}`);
    slider(ctx, this.hits, 'sfx', 20, 84, this.viewW - 40, this.settings.sfx, `SFX ${Math.round(this.settings.sfx * 100)}`);
    button(
      ctx,
      this.hits,
      'flash',
      20,
      130,
      this.viewW - 40,
      28,
      this.settings.reduceFlashing ? 'REDUCE FLASHING ON' : 'REDUCE FLASHING OFF',
      this.settings.reduceFlashing,
    );
    const note = this.settings.reduceFlashing ? 'LAMPS STAY STEADY. NO SCREEN SHAKE.' : 'LAMPS DIM A LITTLE, SLOWLY, ON ONE TILE.';
    drawText(ctx, note, this.viewW / 2, 168, 1, '#d8c888', 'center', false);
    button(ctx, this.hits, 'back', 16, this.viewH - 36, 70, 24, 'BACK', false);
  }

  private drawConfirm(ctx: CanvasRenderingContext2D) {
    drawText(ctx, this.confirm?.text ?? 'SURE?', this.viewW / 2, this.viewH / 2 - 30, 1, '#f3e6b0', 'center');
    button(ctx, this.hits, 'yes', this.viewW / 2 - 78, this.viewH / 2, 70, 24, 'YES', false);
    button(ctx, this.hits, 'no', this.viewW / 2 + 8, this.viewH / 2, 70, 24, 'NO', false);
  }

  private drawRun(ctx: CanvasRenderingContext2D, sim: Sim) {
    const camX = this.camX;
    const camY = this.camY;
    drawWorld(ctx, sim, camX, camY, this.viewW, this.viewH, [...this.ghosts.values()], this.settings.reduceFlashing);
    if (this.screen === 'play' || this.screen === 'dead') this.drawHud(ctx, sim);
    if (this.screen === 'inv') this.drawInv(ctx, sim);
    else if (this.screen === 'map') drawBigMap(ctx, sim, [...this.ghosts.values()], this.viewW, this.viewH);
    else if (this.screen === 'shop') this.drawShop(ctx, sim);
    else if (this.screen === 'pause') this.drawPause(ctx, sim);
    else if (this.screen === 'bestiary') this.drawBestiary(ctx, sim);
    else if (this.screen === 'dead') this.drawDead(ctx);
    if (this.screen === 'map' || this.screen === 'inv' || this.screen === 'shop' || this.screen === 'pause' || this.screen === 'bestiary') {
      if (this.screen !== 'map') {
        /* panels draw their own close */
      }
    }
    if (this.screen === 'map') button(ctx, this.hits, 'close', this.viewW - 62, this.viewH - 28, 54, 22, 'CLOSE', false);
  }

  private drawHud(ctx: CanvasRenderingContext2D, sim: Sim) {
    meter(ctx, 8, 8, 70, 6, sim.hp, 100, '#d4544a');
    meter(ctx, 8, 16, 70, 6, sim.hunger, 100, '#e0a04a');
    meter(ctx, 8, 24, 70, 6, sim.sanity, 100, '#7f96d2');
    meter(ctx, 8, 32, 70, 6, sim.stamina, 100, '#d8d4a0');
    drawText(ctx, `HP ${Math.ceil(sim.hp)}`, 82, 6, 1, '#f3e6b0', 'left', false);
    drawText(ctx, `FOOD ${Math.ceil(sim.hunger)}`, 82, 14, 1, '#f3e6b0', 'left', false);
    drawText(ctx, `MIND ${Math.ceil(sim.sanity)}`, 82, 22, 1, '#f3e6b0', 'left', false);
    drawText(ctx, `RUN ${Math.ceil(sim.stamina)}`, 82, 30, 1, '#f3e6b0', 'left', false);
    const away = Math.floor(Math.hypot((sim.x - SPAWN.x) / TILE, (sim.y - SPAWN.y) / TILE));
    drawText(ctx, `${Math.floor(sim.score)} PTS`, this.viewW - 8, 6, 1, '#f3e6b0', 'right', false);
    drawText(ctx, `AWAY ${away}`, this.viewW - 8, 16, 1, '#d8c888', 'right', false);
    drawText(ctx, this.status, this.viewW - 8, 26, 1, '#8a7a58', 'right', false);
    if (sim.moodT > 0) drawText(ctx, sim.mood, this.viewW / 2, 40, 1, '#f4e7a4', 'center');
    const hint = currentHint(sim);
    if (hint && this.screen === 'play') {
      const hintY = this.showTouch ? this.viewH - 156 : this.viewH - 50;
      drawText(ctx, hint, this.viewW / 2, hintY, 1, '#f3e6b0', 'center');
    }
    this.toasts.forEach((toast, i) => {
      drawText(ctx, toast.text, this.viewW / 2, 54 + i * 12, 1, '#f4e7a4', 'center');
    });
    if (sim.lightOn) drawText(ctx, `CELL ${Math.ceil(sim.battery)}`, 8, 44, 1, '#f7f3c0', 'left', false);
    else if (sim.glow > 0) drawText(ctx, `GLOW ${Math.ceil(sim.glow)}`, 8, 44, 1, '#c8e0a0', 'left', false);
    const slots = 5;
    const w = 22;
    const total = slots * (w + 2);
    const x0 = Math.round(this.viewW / 2 - total / 2);
    const y = this.viewH - 26;
    for (let i = 0; i < slots; i++) {
      const stack = sim.inv[i];
      ctx.fillStyle = i === sim.hot ? '#f0d78a' : '#1a140e';
      ctx.fillRect(x0 + i * (w + 2), y, w, w);
      ctx.fillStyle = i === sim.hot ? '#3a2c16' : '#3a3228';
      ctx.fillRect(x0 + i * (w + 2) + 1, y + 1, w - 2, w - 2);
      if (stack) {
        drawText(ctx, stack.id.slice(0, 2), x0 + i * (w + 2) + 3, y + 4, 1, '#f3e6b0', 'left', false);
        if (stack.n > 1) drawText(ctx, String(stack.n), x0 + i * (w + 2) + w - 2, y + 12, 1, '#f0d78a', 'right', false);
      }
      this.hits.push({ id: `hot-${i}`, x: x0 + i * (w + 2), y, w, h: w });
    }
    const mapSize = 52;
    const narrow = this.viewW < 280;
    const mapX = narrow ? 8 : this.viewW - mapSize - 8;
    const mapY = narrow ? 58 : 44;
    drawMinimap(ctx, sim, [...this.ghosts.values()], mapX, mapY, mapSize);
    this.hits.push({ id: 'minimap', x: mapX, y: mapY, w: mapSize, h: mapSize });
    if (this.showTouch && this.screen === 'play') this.drawTouch(ctx);
    else if (this.screen === 'play') drawText(ctx, 'E USE  F LIGHT  SPACE HIT  I BAG  M MAP', this.viewW / 2, this.viewH - 34, 1, '#8a7a58', 'center', false);
  }

  private get showTouch(): boolean {
    return this.forceTouch || this.sawTouch;
  }

  private drawTouch(ctx: CanvasRenderingContext2D) {
    const cx = 46;
    const cy = this.viewH - 86;
    this.stick.cx = cx;
    this.stick.cy = cy;
    ctx.fillStyle = 'rgba(20,16,10,0.55)';
    ctx.beginPath();
    ctx.arc(cx, cy, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#f0d78a';
    ctx.beginPath();
    ctx.arc(cx + this.stick.x * 14, cy + this.stick.y * 14, 9, 0, Math.PI * 2);
    ctx.fill();
    this.hits.push({ id: 'stick', x: cx - 30, y: cy - 30, w: 60, h: 60 });
    const labels: [string, string][] = [
      ['USE', 'use'],
      ['LIGHT', 'light'],
      ['HIT', 'hit'],
      ['BAG', 'bag'],
      ['MAP', 'map'],
    ];
    labels.forEach((row, i) => {
      const col = i % 2;
      const line = Math.floor(i / 2);
      const x = this.viewW - 100 + col * 48;
      const y = this.viewH - 132 + line * 24;
      button(ctx, this.hits, row[1], x, y, 46, 20, row[0], false);
    });
  }

  private drawInv(ctx: CanvasRenderingContext2D, sim: Sim) {
    ctx.fillStyle = 'rgba(10,8,6,0.88)';
    ctx.fillRect(0, 0, this.viewW, this.viewH);
    drawText(ctx, 'POCKETS', 12, 10, 2, '#f4e7a4', 'left');
    for (let i = 0; i < sim.inv.length; i++) {
      const col = i % 5;
      const row = Math.floor(i / 5);
      const x = 12 + col * 24;
      const y = 32 + row * 24;
      ctx.fillStyle = i === sim.hot ? '#f0d78a' : '#3a2c16';
      ctx.fillRect(x, y, 22, 22);
      const stack = sim.inv[i];
      if (stack) drawText(ctx, stack.id.slice(0, 2), x + 2, y + 4, 1, '#f3e6b0', 'left', false);
      this.hits.push({ id: `slot-${i}`, x, y, w: 22, h: 22 });
    }
    const stack = sim.inv[sim.hot];
    drawText(ctx, stack ? `${ITEMS[stack.id].name} X${stack.n}` : 'EMPTY HAND', 12, 132, 1, '#f3e6b0', 'left', false);
    if (stack) drawText(ctx, ITEMS[stack.id].blurb, 12, 144, 1, '#d8c888', 'left', false);
    let y = 32;
    for (const recipe of RECIPES) {
      const known = !recipe.unlock || sim.unlocks.has(recipe.unlock);
      const label = known ? recipe.name : '????';
      button(ctx, this.hits, `craft-${recipe.id}`, this.viewW - 110, y, 96, 18, label, false);
      y += 20;
      if (y > this.viewH - 70) break;
    }
    const gear = `H ${sim.gear.head ? ITEMS[sim.gear.head].name : '-'}  B ${sim.gear.body ? ITEMS[sim.gear.body].name : '-'}  L ${sim.gear.legs ? ITEMS[sim.gear.legs].name : '-'}  W ${sim.gear.hand ? ITEMS[sim.gear.hand].name : 'FISTS'}`;
    drawText(ctx, gear, 12, 156, 1, '#d8c888', 'left', false);
    button(ctx, this.hits, 'use', 12, this.viewH - 28, 50, 22, 'USE', false);
    button(ctx, this.hits, 'equip', 66, this.viewH - 28, 58, 22, 'EQUIP', false);
    button(ctx, this.hits, 'swap', 128, this.viewH - 28, 54, 22, this.swapFrom >= 0 ? 'WITH' : 'SWAP', false);
    button(ctx, this.hits, 'close', this.viewW - 70, this.viewH - 28, 58, 22, 'CLOSE', false);
  }

  private drawShop(ctx: CanvasRenderingContext2D, sim: Sim) {
    ctx.fillStyle = 'rgba(10,8,6,0.9)';
    ctx.fillRect(0, 0, this.viewW, this.viewH);
    drawText(ctx, 'CAROL THE CLERK', 12, 8, 1, '#f4e7a4', 'left', false);
    drawText(ctx, MERCHANT_LINES[this.shopLine] ?? MERCHANT_LINES[0]!, 12, 20, 1, '#d8c888', 'left', false);
    drawText(ctx, `TICKETS ${sim.inv.reduce((n, s) => n + (s?.id === 'ticket' ? s.n : 0), 0)}`, 12, 34, 1, '#f3e6b0', 'left', false);
    SHOP.forEach((offer, i) => {
      const y = 48 + i * 16;
      if (y > this.viewH - 40) return;
      drawText(ctx, ITEMS[offer.id].name, 12, y, 1, '#f3e6b0', 'left', false);
      if (offer.buy) button(ctx, this.hits, `buy-${offer.id}`, this.viewW - 108, y - 2, 48, 14, `${offer.buy}T`, false);
      if (offer.sell) button(ctx, this.hits, `sell-${offer.id}`, this.viewW - 56, y - 2, 44, 14, 'SELL', false);
    });
    button(ctx, this.hits, 'close', 12, this.viewH - 28, 58, 22, 'CLOSE', false);
  }

  private drawPause(ctx: CanvasRenderingContext2D, sim: Sim) {
    ctx.fillStyle = 'rgba(10,8,6,0.88)';
    ctx.fillRect(0, 0, this.viewW, this.viewH);
    drawText(ctx, 'THE HALLS WAIT', this.viewW / 2, 12, 2, '#f4e7a4', 'center');
    button(ctx, this.hits, 'resume', this.viewW / 2 - 60, 36, 120, 22, 'RESUME', false);
    button(ctx, this.hits, 'bestiary', this.viewW / 2 - 60, 62, 120, 22, 'BESTIARY', false);
    button(ctx, this.hits, 'settings', this.viewW / 2 - 60, 88, 120, 22, 'SETTINGS', false);
    if (hatOptions(sim).length > 1) button(ctx, this.hits, 'hat', this.viewW / 2 - 60, 114, 120, 22, 'NEXT HAT', false);
    button(ctx, this.hits, 'quit', this.viewW / 2 - 60, 140, 120, 22, 'SAVE AND QUIT', false);
    const rows = [{ name: sim.name, score: Math.floor(sim.score) }, ...[...this.ghosts.values()].map((g) => ({ name: g.name, score: this.link?.room.peers.get(this.ghostId(g) ?? '')?.score ?? 0 }))];
    drawText(ctx, 'NEARBY', 12, 172, 1, '#d8c888', 'left', false);
    const board = [...this.linkPeers(sim)].sort((a, b) => b.score - a.score).slice(0, 5);
    board.forEach((row, i) => drawText(ctx, `${row.name} ${row.score}`, 12, 184 + i * 10, 1, '#f3e6b0', 'left', false));
    void rows;
  }

  private ghostId(ghost: Ghost): string | null {
    for (const [id, g] of this.ghosts) if (g === ghost) return id;
    return null;
  }

  private linkPeers(sim: Sim): { name: string; score: number }[] {
    const rows = [{ name: sim.name, score: Math.floor(sim.score) }];
    if (!this.link) return rows;
    for (const peer of this.link.room.peers.values()) rows.push({ name: peer.name, score: Math.floor(peer.score) });
    return rows;
  }

  private drawBestiary(ctx: CanvasRenderingContext2D, sim: Sim) {
    ctx.fillStyle = 'rgba(10,8,6,0.92)';
    ctx.fillRect(0, 0, this.viewW, this.viewH);
    drawText(ctx, `SEEN ${sim.seen.size} / 40`, 12, 8, 1, '#f4e7a4', 'left', false);
    const page = this.bestiaryPage;
    for (let i = 0; i < 4; i++) {
      const def = MONSTERS[page * 4 + i];
      if (!def) continue;
      const y = 24 + i * 28;
      if (sim.seen.has(def.id)) {
        drawText(ctx, def.name, 12, y, 1, '#f3e6b0', 'left', false);
        drawText(ctx, def.tell, 12, y + 10, 1, '#d8c888', 'left', false);
      } else drawText(ctx, '????', 12, y, 1, '#8a7a58', 'left', false);
    }
    button(ctx, this.hits, 'prev', 12, this.viewH - 28, 50, 22, 'PREV', false);
    button(ctx, this.hits, 'next', 68, this.viewH - 28, 50, 22, 'NEXT', false);
    button(ctx, this.hits, 'close', this.viewW - 70, this.viewH - 28, 58, 22, 'CLOSE', false);
  }

  private drawDead(ctx: CanvasRenderingContext2D) {
    ctx.fillStyle = 'rgba(10,8,6,0.72)';
    ctx.fillRect(0, 40, this.viewW, 80);
    drawText(ctx, 'YOU WAKE ON A COUCH', this.viewW / 2, 52, 1, '#f4e7a4', 'center');
    drawText(ctx, 'YOU DO NOT REMEMBER.', this.viewW / 2, 66, 1, '#d8c888', 'center', false);
    button(ctx, this.hits, 'wake', this.viewW / 2 - 40, 84, 80, 22, 'GET UP', false);
  }

  private onKey(ev: KeyboardEvent, down: boolean) {
    if (document.activeElement === this.nameEl) return;
    const key = ev.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key)) ev.preventDefault();
    if (down) {
      if (!this.keys.has(key)) this.pressed.add(key);
      this.keys.add(key);
      this.sound.unlock();
      if (key === 'escape') this.onEsc();
      if (key === 'enter') this.onEnter();
      if (key === 'e') this.pressed.add('interact');
      if (key === 'f') this.pressed.add('light');
      if (key === ' ') this.pressed.add('attack');
      if (key === 'i') this.toggle('inv');
      if (key === 'm') this.toggle('map');
      if (key === 'arrowup' || key === 'w') this.nudgeMenu(-1);
      if (key === 'arrowdown' || key === 's') this.nudgeMenu(1);
      if (key >= '1' && key <= '5' && this.sim) this.sim.hot = Number(key) - 1;
    } else this.keys.delete(key);
  }

  private nudgeMenu(dir: number) {
    if (this.screen === 'title') this.menu += dir;
    if (this.screen === 'slots') this.slotSel = Math.max(0, Math.min(2, this.slotSel + dir));
  }

  private onEnter() {
    if (this.screen === 'title') this.titleGo(this.menu);
    else if (this.screen === 'dead' && this.sim) this.wake();
    else if (this.screen === 'confirm') this.confirm?.yes();
  }

  private onEsc() {
    if (this.screen === 'play') this.screen = 'pause';
    else if (this.screen === 'pause' || this.screen === 'inv' || this.screen === 'map' || this.screen === 'shop' || this.screen === 'bestiary') this.screen = 'play';
    else if (this.screen === 'settings') this.screen = this.settingsBack;
    else if (this.screen === 'help' || this.screen === 'slots' || this.screen === 'custom' || this.screen === 'confirm') this.screen = 'title';
    else if (this.screen === 'dead') this.wake();
  }

  private toggle(screen: 'inv' | 'map') {
    if (!this.sim || this.screen === 'title') return;
    this.screen = this.screen === screen ? 'play' : screen;
  }

  private onDown(ev: PointerEvent) {
    if (ev.pointerType === 'touch') this.sawTouch = true;
    this.sound.unlock();
    const p = this.pos(ev);
    this.pointers.set(ev.pointerId, { ...p, sx: p.x, sy: p.y, stick: false });
    const id = hitAt(this.hits, p.x, p.y);
    if (id === 'music' || id === 'sfx') this.drag = id;
    if (this.screen === 'play' && this.showTouch && this.stickHit(p.x, p.y)) {
      const ptr = this.pointers.get(ev.pointerId);
      if (ptr) ptr.stick = true;
      this.stick.on = true;
      this.dragStick(p.x, p.y);
    }
    if (id === 'use') this.pressed.add('interact');
    if (id === 'light') this.pressed.add('light');
    if (id === 'hit') this.pressed.add('attack');
    if (id === 'bag') this.toggle('inv');
    if (id === 'map' || id === 'minimap') this.toggle('map');
  }

  private onMove(ev: PointerEvent) {
    const ptr = this.pointers.get(ev.pointerId);
    if (!ptr) return;
    const p = this.pos(ev);
    ptr.x = p.x;
    ptr.y = p.y;
    if (ptr.stick) this.dragStick(p.x, p.y);
    if (this.drag) this.dragSlider(this.drag, p.x);
  }

  private onUp(ev: PointerEvent) {
    const ptr = this.pointers.get(ev.pointerId);
    this.pointers.delete(ev.pointerId);
    if (ptr?.stick) {
      this.stick.on = [...this.pointers.values()].some((p) => p.stick);
      if (!this.stick.on) {
        this.stick.x = 0;
        this.stick.y = 0;
      }
      return;
    }
    this.drag = null;
    if (!ptr) return;
    if (Math.hypot(ptr.x - ptr.sx, ptr.y - ptr.sy) > 8) return;
    const id = hitAt(this.hits, ptr.x, ptr.y);
    if (id && id !== 'use' && id !== 'light' && id !== 'hit' && id !== 'stick') this.activate(id);
  }

  private stickHit(x: number, y: number): boolean {
    return Math.hypot(x - this.stick.cx, y - this.stick.cy) < 36;
  }

  private dragStick(x: number, y: number) {
    let dx = x - this.stick.cx;
    let dy = y - this.stick.cy;
    const len = Math.hypot(dx, dy) || 1;
    const max = 28;
    if (len > max) {
      dx = (dx / len) * max;
      dy = (dy / len) * max;
    }
    this.stick.x = dx / max;
    this.stick.y = dy / max;
  }

  private dragSlider(id: string, x: number) {
    const hit = this.hits.find((h) => h.id === id);
    if (!hit) return;
    const value = Math.min(1, Math.max(0, (x - hit.x) / hit.w));
    if (id === 'music') this.settings.music = value;
    if (id === 'sfx') this.settings.sfx = value;
    writeSettings(browserKv, this.settings);
  }

  private activate(id: string) {
    if (id.startsWith('title-')) this.titleGo(Number(id.slice(6)));
    else if (id.startsWith('slot-') && this.screen === 'slots') this.slotSel = Number(id.slice(5));
    else if (id.startsWith('hot-') && this.sim) this.sim.hot = Number(id.slice(4));
    else if (id.startsWith('slot-') && this.screen === 'inv' && this.sim) this.pickSlot(Number(id.slice(5)));
    else if (id === 'load') this.loadSlot(this.slotSel as 0 | 1 | 2);
    else if (id === 'new') this.newSlot(this.slotSel as 0 | 1 | 2);
    else if (id === 'delete') this.askDelete();
    else if (id === 'back') this.screen = this.screen === 'settings' ? this.settingsBack : 'title';
    else if (id === 'random') this.randomize();
    else if (id === 'start') this.begin();
    else if (id === 'yes') this.confirm?.yes();
    else if (id === 'no') this.screen = 'slots';
    else if (id === 'flash') {
      this.settings.reduceFlashing = !this.settings.reduceFlashing;
      if (this.settings.reduceFlashing) this.shake = 0;
      writeSettings(browserKv, this.settings);
    } else if (id.endsWith('-') || id.endsWith('+')) this.cycleLook(id);
    else if (id === 'resume' || id === 'close') this.screen = 'play';
    else if (id === 'wake') this.wake();
    else if (id === 'quit') this.quit();
    else if (id === 'bestiary') this.screen = 'bestiary';
    else if (id === 'settings') {
      this.settingsBack = this.sim ? 'pause' : 'title';
      this.screen = 'settings';
    } else if (id === 'hat' && this.sim) this.nextHat();
    else if (id === 'use' && this.sim) {
      this.screen = 'play';
      this.pressed.add('interact');
    } else if (id === 'equip' && this.sim) equipSelected(this.sim);
    else if (id === 'swap' && this.sim) this.swapFrom = this.swapFrom >= 0 ? -1 : this.sim.hot;
    else if (id.startsWith('craft-') && this.sim) tryCraft(this.sim, id.slice(6));
    else if (id.startsWith('buy-') && this.sim) tryBuy(this.sim, id.slice(4) as ItemId);
    else if (id.startsWith('sell-') && this.sim) trySell(this.sim, id.slice(5) as ItemId);
    else if (id === 'prev') this.bestiaryPage = Math.max(0, this.bestiaryPage - 1);
    else if (id === 'next') this.bestiaryPage = Math.min(9, this.bestiaryPage + 1);
  }

  private titleGo(index: number) {
    const saves = listSlots(browserKv).some(Boolean);
    const items = saves ? ['continue', 'slots', 'help', 'settings'] : ['slots', 'help', 'settings'];
    const pick = items[index] ?? 'slots';
    if (pick === 'continue') {
      const slots = listSlots(browserKv);
      let best = 0;
      let when = -1;
      slots.forEach((save, i) => {
        if (save && save.savedAt >= when) {
          when = save.savedAt;
          best = i;
        }
      });
      this.loadSlot(best as 0 | 1 | 2);
    } else if (pick === 'slots') this.screen = 'slots';
    else if (pick === 'help') this.screen = 'help';
    else {
      this.settingsBack = 'title';
      this.screen = 'settings';
    }
  }

  private askDelete() {
    const save = readSlot(browserKv, this.slotSel);
    if (!save) return;
    this.confirm = {
      text: 'DELETE THIS SAVE?',
      yes: () => {
        deleteSlot(browserKv, this.slotSel);
        this.screen = 'slots';
      },
    };
    this.screen = 'confirm';
  }

  private newSlot(slot: 0 | 1 | 2) {
    const open = () => {
      this.customSlot = slot;
      this.randomize();
      this.screen = 'custom';
      this.nameEl.hidden = false;
    };
    if (readSlot(browserKv, slot)) {
      this.confirm = { text: 'NEW GAME CLEARS THIS SLOT.', yes: open };
      this.screen = 'confirm';
    } else open();
  }

  private randomize() {
    const n = Math.floor(Math.random() * 100000);
    this.customLook = randomLook(n);
    this.nameEl.value = funnyName(n);
  }

  private cycleLook(id: string) {
    const dir = id.endsWith('+') ? 1 : -1;
    const field = id.slice(0, -1);
    const max = field === 'shirt' ? 7 : field === 'style' ? 3 : 5;
    const cur = this.lookValue(field);
    const next = (cur + dir + max + 1) % (max + 1);
    if (field === 'skin') this.customLook.skin = next;
    else if (field === 'hair') this.customLook.hair = next;
    else if (field === 'style') this.customLook.style = next;
    else if (field === 'shirt') this.customLook.shirt = next;
    else this.customLook.pants = next;
  }

  private begin() {
    const name = sanitizeName(this.nameEl.value || funnyName(1));
    deleteSlot(browserKv, this.customSlot);
    const save = newSave(this.customSlot, name, this.customLook);
    writeSlot(browserKv, save);
    this.nameEl.hidden = true;
    this.enter(save);
  }

  private loadSlot(slot: 0 | 1 | 2) {
    const save = readSlot(browserKv, slot);
    if (!save) return;
    this.nameEl.hidden = true;
    this.enter(save);
  }

  private enter(save: SaveV1) {
    this.sim = createSim(save);
    this.snapCamera(this.sim);
    this.screen = 'play';
    this.connect();
  }

  private bootPreview(kind: string) {
    const save = newSave(0, funnyName(9), randomLook(4));
    const sim = createSim(save);
    this.sim = sim;
    if (kind === 'far') this.placeFar(sim);
    if (kind === 'village' || kind === 'touch' || kind === 'loot') this.parkInHeap(sim);
    if (kind === 'loot') {
      addItem(sim.inv, 'pistol', 1);
      addItem(sim.inv, 'pistol_ammo', 6);
      addItem(sim.inv, 'vest', 1);
      addItem(sim.inv, 'knife', 1);
      sim.gear.hand = 'knife';
    }
    if (kind === 'touch') this.forceTouch = true;
    this.screen = kind === 'map' ? 'map' : kind === 'loot' ? 'inv' : 'play';
    this.snapCamera(sim);
  }

  private snapCamera(sim: Sim) {
    const focus = worldToScreen(sim.x, sim.y);
    this.camX = focus.sx - this.viewW / 2;
    this.camY = focus.sy - this.viewH / 2;
  }

  private placeFar(sim: Sim) {
    let spot: { tx: number; ty: number; px: number; py: number } | null = null;
    for (let cy = 0; cy <= 8 && !spot; cy++) {
      for (let cx = 9; cx <= 18 && !spot; cx++) {
        const chunk = getChunk(cx, cy);
        for (let i = 0; i < chunk.tiles.length; i++) {
          if (chunk.tiles[i] !== Tile.Living) continue;
          const lx = i % CHUNK;
          const ly = (i / CHUNK) | 0;
          const tx = cx * CHUNK + lx;
          const ty = cy * CHUNK + ly;
          for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ]) {
            if (!structuralWalk(tx + dx, ty + dy)) continue;
            spot = { tx: tx + dx, ty: ty + dy, px: tx, py: ty };
            break;
          }
          if (spot) break;
        }
      }
    }
    if (!spot) return;
    sim.x = spot.tx * TILE + TILE / 2;
    sim.y = spot.ty * TILE + TILE / 2;
    for (let t = 0; t < 180; t += 0.5) {
      if (livingState(spot.px, spot.py, t).phase === 'down') {
        this.clockLock = t + 6;
        break;
      }
    }
    sim.lightOn = true;
    sim.battery = 90;
    sim.bestDist = Math.hypot((sim.x - SPAWN.x) / TILE, (sim.y - SPAWN.y) / TILE);
    sim.score = 0;
    const put = (kind: number, ox: number, oy: number) => {
      for (let r = 0; r < 5; r++) {
        for (let y = -r; y <= r; y++) {
          for (let x = -r; x <= r; x++) {
            const tx = spot.tx + ox + x;
            const ty = spot.ty + oy + y;
            if (Math.abs(tx - spot.tx) + Math.abs(ty - spot.ty) < 5) continue;
            if (!structuralWalk(tx, ty) || isVillageTile(tx, ty)) continue;
            forceSpawn(sim, kind, tx * TILE + 8, ty * TILE + 8);
            return;
          }
        }
      }
    };
    put(1, 6, 1);
    put(0, -6, 2);
    put(9, 2, -6);
  }

  private parkInHeap(sim: Sim) {
    for (let y = -12; y <= 10; y++) {
      for (let x = 18; x <= 30; x++) {
        if (!structuralWalk(x, y)) continue;
        sim.x = x * TILE + TILE / 2;
        sim.y = y * TILE + TILE / 2;
        return;
      }
    }
  }

  private wake() {
    if (!this.sim) return;
    respawn(this.sim);
    this.screen = 'play';
  }

  private quit() {
    this.autosave(true);
    this.link?.destroy();
    this.link = null;
    this.sim = null;
    this.ghosts.clear();
    this.screen = 'title';
    this.status = 'ALONE';
  }

  private connect() {
    if (this.preview || this.link) return;
    this.link = new Link(this.netId, Date.now());
    void this.link.start().then(() => {
      this.status = this.link?.status ?? 'OFFLINE';
    });
  }

  private syncNet(dt: number) {
    const sim = this.sim;
    const link = this.link;
    if (!sim || !link || this.preview) {
      if (sim) sim.authority = true;
      return;
    }
    link.room.tick(Date.now());
    link.setInterest(chunkOfTile(Math.floor(sim.x / TILE)), chunkOfTile(Math.floor(sim.y / TILE)));
    if (link.room.rejected || !link.connected) {
      if (!sim.authority) takeAuthority(sim);
      sim.authority = true;
    } else if (link.isHost) {
      if (!sim.authority) takeAuthority(sim);
      sim.authority = true;
    } else {
      sim.authority = false;
      adoptMonsters(sim, link.room.monsters);
    }
    sim.remotes = [...link.room.peers.values()].map((p) => ({ x: p.x, y: p.y }));
    sim.remoteBuildings = link.room.buildings
      .filter((b) => b.id !== this.netId && (b.kind === 'tent' || b.kind === 'camp' || b.kind === 'rtent'))
      .map((b) => ({ kind: b.kind as 'tent' | 'camp' | 'rtent', tx: b.tx, ty: b.ty }));
    for (const id of link.room.claims) claimId(sim, id);
    if (!sim.authority) {
      for (const drop of link.room.drops) {
        if (drop.item in ITEMS) addRemoteDrop(sim, { id: drop.id, item: drop.item as ItemId, n: drop.n, x: drop.x, y: drop.y });
      }
    }
    for (const hit of link.room.hits.splice(0)) {
      if (sim.authority) damageMonster(sim, hit.uid, hit.dmg, hit.x, hit.y);
    }
    if (!link.room.rejected && link.connected) {
      this.hbT -= dt;
      if (this.hbT <= 0) {
        this.hbT = 1;
        link.heartbeat(sim);
      }
      this.mvT -= dt;
      if (this.mvT <= 0) {
        this.mvT = 1 / moveHz(link.room.peers.size + 1);
        sim.moveU += 1;
        link.move(sim, sim.moveU);
      }
      this.snapT -= dt;
      if (this.snapT <= 0 && link.isHost) {
        this.snapT = 0.25;
        link.snap(sim);
      }
    }
    this.status = link.connected ? link.status : 'OFFLINE';
  }

  private flushNet() {
    const sim = this.sim;
    const link = this.link;
    if (!sim || !link || link.room.rejected) {
      sim?.outPlaces.splice(0);
      sim?.outClaims.splice(0);
      sim?.outDrops.splice(0);
      sim?.outHits.splice(0);
      return;
    }
    for (const place of sim.outPlaces.splice(0)) link.place(place.kind, place.tx, place.ty);
    for (const id of sim.outClaims.splice(0)) link.claim(id, sim.x, sim.y);
    for (const drop of sim.outDrops.splice(0)) link.drop(drop.id, drop.item, drop.n, drop.x, drop.y);
    for (const hit of sim.outHits.splice(0)) link.hit(hit.uid, hit.dmg, hit.x, hit.y);
  }

  private drain(sim: Sim) {
    for (const ev of sim.events.splice(0)) {
      if (ev.t === 'toast') this.toast(ev.text);
      if (ev.t === 'unlock') this.toast(ev.name);
      if (ev.t === 'sfx') this.sound.play(ev.s);
      if (ev.t === 'shop' && this.screen === 'play') {
        this.shopLine = Math.floor(Math.random() * MERCHANT_LINES.length);
        this.screen = 'shop';
      }
      if (ev.t === 'hurt') {
        /* A steady red tint on the sprite. No luminance strobe. */
      }
      if (ev.t === 'dead') this.screen = 'dead';
    }
  }

  private lerpGhosts(dt: number) {
    if (!this.link) {
      this.ghosts.clear();
      return;
    }
    const next = new Map<string, Ghost & { tx: number; ty: number }>();
    for (const peer of this.link.room.peers.values()) {
      const prev = this.ghosts.get(peer.id);
      const ghost = prev ?? { x: peer.x, y: peer.y, tx: peer.x, ty: peer.y, face: peer.face, look: peer.look, name: peer.name, light: peer.light };
      ghost.tx = peer.x;
      ghost.ty = peer.y;
      ghost.face = peer.face;
      ghost.look = peer.look;
      ghost.name = peer.name;
      ghost.light = peer.light;
      const k = Math.min(1, dt * 8);
      ghost.x += (ghost.tx - ghost.x) * k;
      ghost.y += (ghost.ty - ghost.y) * k;
      next.set(peer.id, ghost);
    }
    this.ghosts = next;
  }

  private autosave(reset: boolean) {
    if (this.preview || !this.sim) return;
    writeSlot(browserKv, simToSave(this.sim));
    if (reset) this.saveT = 0;
  }

  private pickSlot(index: number) {
    if (!this.sim) return;
    if (this.swapFrom >= 0 && this.swapFrom !== index) {
      swapInv(this.sim, this.swapFrom, index);
      this.swapFrom = -1;
      return;
    }
    this.sim.hot = index < 5 ? index : this.sim.hot;
    if (index >= 5) swapInv(this.sim, this.sim.hot, index);
  }

  private nextHat() {
    if (!this.sim) return;
    const hats = hatOptions(this.sim);
    const i = Math.max(0, hats.indexOf(this.sim.look.hat));
    this.sim.look.hat = hats[(i + 1) % hats.length] ?? 0;
  }

  private axis(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    if (this.keys.has('a') || this.keys.has('arrowleft')) x -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) x += 1;
    if (this.keys.has('w') || this.keys.has('arrowup')) y -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) y += 1;
    if (this.stick.on) return { x: this.stick.x, y: this.stick.y };
    return { x, y };
  }

  private consume(name: string): boolean {
    if (!this.pressed.has(name)) return false;
    this.pressed.delete(name);
    return true;
  }

  private consumeHot(): number | null {
    return null;
  }

  private toast(text: string) {
    this.toasts.push({ text, age: 0 });
    if (this.toasts.length > 3) this.toasts.shift();
  }

  private pos(ev: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((ev.clientX - rect.left) / rect.width) * this.canvas.width,
      y: ((ev.clientY - rect.top) / rect.height) * this.canvas.height,
    };
  }

  private placeName() {
    const show = this.screen === 'custom';
    this.nameEl.hidden = !show;
    if (!show) return;
    const rect = this.canvas.getBoundingClientRect();
    const sx = rect.width / this.canvas.width;
    const sy = rect.height / this.canvas.height;
    this.nameEl.style.left = `${rect.left + this.nameBox.x * sx}px`;
    this.nameEl.style.top = `${rect.top + this.nameBox.y * sy}px`;
    this.nameEl.style.width = `${this.nameBox.w * sx}px`;
    this.nameEl.style.height = `${this.nameBox.h * sy}px`;
    this.nameEl.style.fontSize = `${Math.max(10, 6 * this.scale)}px`;
  }
}
