export interface Look {
  skin: number;
  hair: number;
  style: number;
  shirt: number;
  pants: number;
  hat: number;
}

function n(v: unknown, max: number): number {
  const x = typeof v === 'number' && Number.isFinite(v) ? Math.floor(v) : 0;
  return Math.min(max, Math.max(0, x));
}

export function clampLook(look: Partial<Look> | null | undefined): Look {
  return {
    skin: n(look?.skin, 5),
    hair: n(look?.hair, 5),
    style: n(look?.style, 3),
    shirt: n(look?.shirt, 7),
    pants: n(look?.pants, 5),
    hat: n(look?.hat, 4),
  };
}

export function lookToNet(look: Look): number[] {
  return [look.skin, look.hair, look.style, look.shirt, look.pants, look.hat];
}

export function lookFromNet(v: unknown): Look {
  if (!Array.isArray(v)) return clampLook(null);
  return clampLook({
    skin: v[0],
    hair: v[1],
    style: v[2],
    shirt: v[3],
    pants: v[4],
    hat: v[5],
  });
}

export function randomLook(seed: number): Look {
  return clampLook({
    skin: Math.abs(seed) % 6,
    hair: Math.abs(seed >> 3) % 6,
    style: Math.abs(seed >> 6) % 4,
    shirt: Math.abs(seed >> 8) % 8,
    pants: Math.abs(seed >> 11) % 6,
    hat: 0,
  });
}
