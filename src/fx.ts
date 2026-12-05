import { mix } from './rng';

/**
 * Lamp flicker is a slow, small sine on fixture tiles only.
 * 0.65 Hz is well under 3 flashes per second, and the swing is 10% of that tile.
 * Reduce flashing returns a steady 1 so the lamp does not animate at all.
 */
export const FLICKER_HZ = 0.65;

export function fixtureBrightness(time: number, phase: number, reduceFlashing: boolean): number {
  if (reduceFlashing) return 1;
  const wave = Math.sin(2 * Math.PI * FLICKER_HZ * time + phase);
  return 0.9 + 0.1 * wave;
}

export function flickerPhase(tx: number, ty: number): number {
  return (mix(tx, ty, 33) % 628) / 100;
}

function smoothstep(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

/**
 * A multi-minute power dip in the wild. The change is a slow fade, twice a cycle,
 * never a strobe. The village ignores this and stays lit.
 */
export function powerDim(timeSec: number): number {
  const cycle = 240;
  const u = ((timeSec % cycle) + cycle) % cycle / cycle;
  if (u < 0.55) return 0;
  if (u < 0.62) return smoothstep((u - 0.55) / 0.07);
  if (u < 0.82) return 1;
  if (u < 0.9) return 1 - smoothstep((u - 0.82) / 0.08);
  return 0;
}

export function sightTiles(lightOn: boolean, glow: boolean, village: boolean, dim: number): number {
  if (village) return 12;
  let radius = 4.4;
  if (lightOn || glow) radius = 8.6;
  radius -= dim * (lightOn || glow ? 1.3 : 2.1);
  return Math.max(2.5, radius);
}
