import { lineOfSight } from './iso';
import type { Sim } from './sim';
import { TILE, chunkOfTile, isVillageTile, ringOf, solidAt } from './world';

/** Procedural hum and noises. Nothing here is a recording. */
export class Sound {
  private ctx: AudioContext | null = null;
  private music: GainNode | null = null;
  private sfx: GainNode | null = null;
  private bed: GainNode | null = null;
  private weird: GainNode | null = null;
  private started = false;
  private stepAt = 0;
  private howlFor = '';
  private verb: ConvolverNode | null = null;
  private monsterAt = new Map<string, number>();

  get on(): boolean {
    return this.started;
  }

  unlock() {
    if (this.started) {
      void this.ctx?.resume();
      return;
    }
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(ctx.destination);
    this.music = ctx.createGain();
    this.music.gain.value = 0.45;
    this.music.connect(master);
    this.sfx = ctx.createGain();
    this.sfx.gain.value = 0.65;
    this.sfx.connect(master);

    const hum = ctx.createOscillator();
    hum.type = 'sine';
    hum.frequency.value = 52;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.045;
    hum.connect(humGain).connect(this.music);

    const fifth = ctx.createOscillator();
    fifth.type = 'sine';
    fifth.frequency.value = 104;
    const fifthGain = ctx.createGain();
    fifthGain.gain.value = 0.012;
    fifth.connect(fifthGain).connect(this.music);

    const weird = ctx.createOscillator();
    weird.type = 'triangle';
    weird.frequency.value = 73;
    this.weird = ctx.createGain();
    this.weird.gain.value = 0;
    weird.connect(this.weird).connect(this.music);

    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let brown = 0;
    for (let i = 0; i < data.length; i++) {
      brown = (brown + Math.random() * 0.04 - 0.02) * 0.98;
      data[i] = brown * 3.2;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    this.bed = ctx.createGain();
    this.bed.gain.value = 0.03;
    noise.connect(filter).connect(this.bed).connect(this.music);

    const verb = ctx.createConvolver();
    const seconds = 1.5;
    const impulse = ctx.createBuffer(2, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < data.length; i++) {
        const t = i / data.length;
        const echo = Math.pow(1 - t, 2.2);
        data[i] = (Math.random() * 2 - 1) * echo * (i % 7 === ch ? 0.9 : 0.35);
      }
    }
    verb.buffer = impulse;
    const verbGain = ctx.createGain();
    verbGain.gain.value = 0.85;
    verb.connect(verbGain).connect(this.sfx);
    this.verb = verb;

    hum.start();
    fifth.start();
    weird.start();
    noise.start();
    this.started = true;
    void ctx.resume();
  }

  setVolumes(music: number, sfx: number) {
    if (this.music) this.music.gain.value = music;
    if (this.sfx) this.sfx.gain.value = sfx;
  }

  update(sim: Sim | null, now: number) {
    if (!this.started || !this.weird || !this.bed || !sim || sim.paused) return;
    const tx = Math.floor(sim.x / TILE);
    const ty = Math.floor(sim.y / TILE);
    const ring = isVillageTile(tx, ty) ? 0 : ringOf(chunkOfTile(tx), chunkOfTile(ty));
    this.weird.gain.value = Math.min(0.03, ring * 0.0025);
    this.bed.gain.value = 0.02 + Math.min(0.03, ring * 0.002);
    if (Math.hypot(sim.vx, sim.vy) > 30 && now - this.stepAt > 0.36) {
      this.stepAt = now;
      this.blip(180 + (tx % 5) * 20, 0.03, 'triangle', 0.04);
    }
    let howling = '';
    for (const monster of sim.monsters) {
      const dx = monster.x - sim.x;
      const dy = monster.y - sim.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 320 || dist < 1) continue;
      if (monster.mode === 'windup') howling = monster.uid;
      const gap = 1.35 + (monster.kind % 5) * 0.18;
      const last = this.monsterAt.get(monster.uid) ?? 0;
      if (now - last < gap) continue;
      this.monsterAt.set(monster.uid, now);
      const near = 1 / (1 + dist / 90);
      const pan = Math.max(-1, Math.min(1, (dx - dy) / 140));
      const muffled = !lineOfSight(sim.x, sim.y, monster.x, monster.y, (tx, ty) => solidAt(tx, ty, sim.clock));
      this.hallVoice(monster.kind, near, pan, muffled, monster.mode === 'chase');
    }
    if (howling && howling !== this.howlFor) {
      this.howlFor = howling;
      this.slide(180, 420, 0.55, 0.05);
    }
    if (!howling) this.howlFor = '';
  }

  /** A short call through the hall reverb. Louder and brighter when it is close. */
  private hallVoice(kind: number, near: number, pan: number, muffled: boolean, urgent: boolean) {
    const ctx = this.ctx;
    const bus = this.sfx;
    const verb = this.verb;
    if (!ctx || !bus || !verb) return;
    const osc = ctx.createOscillator();
    const types: OscillatorType[] = ['sine', 'triangle', 'sawtooth', 'square'];
    osc.type = types[kind % 4] ?? 'sine';
    const base = 90 + (kind * 17) % 180;
    osc.frequency.setValueAtTime(base, ctx.currentTime);
    osc.frequency.linearRampToValueAtTime(urgent ? base * 1.4 : base * 0.8, ctx.currentTime + 0.28);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = muffled ? 420 : 1400 + near * 1800;
    const g = ctx.createGain();
    const loud = Math.min(0.12, 0.015 + near * near * 0.1);
    g.gain.setValueAtTime(loud, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    const wet = ctx.createGain();
    wet.gain.value = 0.9;
    const dry = ctx.createGain();
    dry.gain.value = 0.35 + near * 0.4;
    osc.connect(filter).connect(g).connect(panner);
    panner.connect(dry).connect(bus);
    panner.connect(wet).connect(verb);
    osc.start();
    osc.stop(ctx.currentTime + 0.5);
  }

  play(name: string) {
    if (!this.started) return;
    if (name === 'click') this.blip(520, 0.05, 'square', 0.04);
    else if (name === 'eat') this.blip(300, 0.08, 'triangle', 0.05);
    else if (name === 'hurt') this.blip(110, 0.12, 'sawtooth', 0.05);
    else if (name === 'swing' || name === 'fist') this.noise(0.05, 0.04);
    else if (name === 'hit') this.blip(240, 0.06, 'square', 0.05);
    else if (name === 'pickup') {
      this.blip(660, 0.05, 'square', 0.04);
      this.blip(880, 0.07, 'square', 0.03);
    } else if (name === 'creak') this.slide(90, 48, 0.45, 0.04);
    else if (name === 'shot') this.noise(0.04, 0.03);
    else if (name === 'dead') this.slide(220, 60, 0.6, 0.05);
    else if (name === 'craft' || name === 'place') this.blip(420, 0.08, 'triangle', 0.05);
    else if (name === 'coin') this.blip(760, 0.06, 'square', 0.04);
    else if (name === 'rest') this.blip(200, 0.2, 'sine', 0.04);
    else if (name === 'leave') this.slide(300, 180, 0.3, 0.03);
    else if (name === 'die') this.noise(0.08, 0.04);
  }

  private blip(freq: number, dur: number, type: OscillatorType, gain: number) {
    const ctx = this.ctx;
    const bus = this.sfx;
    if (!ctx || !bus) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    g.gain.setValueAtTime(gain, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(g).connect(bus);
    osc.start();
    osc.stop(ctx.currentTime + dur + 0.02);
  }

  private slide(from: number, to: number, dur: number, gain: number) {
    const ctx = this.ctx;
    const bus = this.sfx;
    if (!ctx || !bus) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(from, ctx.currentTime);
    osc.frequency.linearRampToValueAtTime(to, ctx.currentTime + dur);
    g.gain.setValueAtTime(gain, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + dur);
    osc.connect(g).connect(bus);
    osc.start();
    osc.stop(ctx.currentTime + dur + 0.02);
  }

  private noise(dur: number, gain: number) {
    const ctx = this.ctx;
    const bus = this.sfx;
    if (!ctx || !bus) return;
    const length = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(filter).connect(g).connect(bus);
    src.start();
  }
}
