const LEFT = ['DAMP', 'LOST', 'BUZZING', 'CARPET', 'YELLOW', 'ALMOND', 'SPARE', 'MOIST', 'CREAKY', 'GENTLE', 'STAINED', 'QUIET', 'WRONG', 'ECHO'];
const RIGHT = ['GREG', 'PAT', 'LYNN', 'MO', 'TODD', 'JESS', 'SAM', 'ADA', 'JUN', 'NED', 'VAL', 'KIT', 'QUINN', 'PEPPER', 'DALE', 'NOODLE', 'RUE', 'SOL'];

export function funnyName(seed: number): string {
  const a = LEFT[Math.abs(seed) % LEFT.length] ?? 'LOST';
  const b = RIGHT[Math.abs(seed >> 5) % RIGHT.length] ?? 'GREG';
  return `${a} ${b}`;
}

/** Bitmap font covers these characters. Names are public on the relay. */
export function sanitizeName(raw: string): string {
  const up = raw.toUpperCase().replace(/[^A-Z0-9 !?'.+-]/g, '').replace(/\s+/g, ' ').trim();
  const cut = up.slice(0, 14);
  return cut.length ? cut : 'LOST GREG';
}
