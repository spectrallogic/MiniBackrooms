/** Shared world seed. Every client generates the same halls. */
export const WORLD_SEED = 0x4d424b31;

/** Order-independent hash so generation does not depend on call order. */
export function mix(x: number, y: number, salt: number): number {
  let h =
    (WORLD_SEED ^ Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(salt | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return (Math.imul(h ^ (h >>> 13), 3266489917) ^ (h >>> 16)) >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
