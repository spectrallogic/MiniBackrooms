export type ItemId =
  | 'flashlight'
  | 'spear'
  | 'ration'
  | 'almond'
  | 'moldy'
  | 'battery'
  | 'cloth'
  | 'wood'
  | 'tape'
  | 'metal'
  | 'carpet'
  | 'ticket'
  | 'tent'
  | 'camp'
  | 'rtent'
  | 'bandage'
  | 'glow'
  | 'charm';

export type ItemKind = 'tool' | 'food' | 'mat' | 'place' | 'currency';

export interface ItemDef {
  id: ItemId;
  name: string;
  stack: number;
  kind: ItemKind;
  blurb: string;
  hunger?: number;
  sanity?: number;
  heal?: number;
}

export const ITEMS: Record<ItemId, ItemDef> = {
  flashlight: { id: 'flashlight', name: 'FLASHLIGHT', stack: 1, kind: 'tool', blurb: 'A POOL OF LIGHT. EATS BATTERIES.' },
  spear: { id: 'spear', name: 'SPEAR', stack: 1, kind: 'tool', blurb: 'BETTER THAN FISTS. STILL CLOSE.' },
  ration: { id: 'ration', name: 'RATION', stack: 10, kind: 'food', blurb: 'DRY AND HONEST.', hunger: 28 },
  almond: { id: 'almond', name: 'ALMOND WATER', stack: 10, kind: 'food', blurb: 'SWEET. STEADIES THE MIND.', hunger: 12, sanity: 22 },
  moldy: { id: 'moldy', name: 'MOLDY BAR', stack: 10, kind: 'food', blurb: 'FOOD. TECHNICALLY.', hunger: 18, sanity: -10 },
  battery: { id: 'battery', name: 'BATTERY', stack: 8, kind: 'mat', blurb: 'FOR THE FLASHLIGHT.' },
  cloth: { id: 'cloth', name: 'CLOTH', stack: 20, kind: 'mat', blurb: 'CURTAINS, SHIRTS, BANDAGES.' },
  wood: { id: 'wood', name: 'WOOD SCRAP', stack: 20, kind: 'mat', blurb: 'STICKS FROM BROKEN FURNITURE.' },
  tape: { id: 'tape', name: 'DUCT TAPE', stack: 10, kind: 'mat', blurb: 'HOLDS A CAMP TOGETHER.' },
  metal: { id: 'metal', name: 'METAL BIT', stack: 20, kind: 'mat', blurb: 'SIGNS, PIPES, SPEAR TIPS.' },
  carpet: { id: 'carpet', name: 'CARPET FIBER', stack: 20, kind: 'mat', blurb: 'DAMP. STILL USEFUL.' },
  ticket: { id: 'ticket', name: 'TICKET', stack: 99, kind: 'currency', blurb: 'CAROL TAKES THESE.' },
  tent: { id: 'tent', name: 'TENT KIT', stack: 4, kind: 'place', blurb: 'A NAP SPOT PAST THE GATES.' },
  camp: { id: 'camp', name: 'CAMPFIRE KIT', stack: 4, kind: 'place', blurb: 'LIGHT AND CALM. HOUNDS LIKE IT.' },
  rtent: { id: 'rtent', name: 'HARD TENT', stack: 3, kind: 'place', blurb: 'SLOWER MONSTERS NEARBY.' },
  bandage: { id: 'bandage', name: 'BANDAGE', stack: 8, kind: 'food', blurb: 'WRAPS A BITE.', heal: 28 },
  glow: { id: 'glow', name: 'GLOWSTICK', stack: 8, kind: 'tool', blurb: 'A MINUTE OF FREE LIGHT.' },
  charm: { id: 'charm', name: 'LUCKY CHARM', stack: 1, kind: 'tool', blurb: 'THE HALLS EAT LESS OF YOU.' },
};

export const INV_SIZE = 20;
export const HOTBAR = 5;

export interface Stack {
  id: ItemId;
  n: number;
}

export type Inventory = (Stack | null)[];

export function emptyInv(): Inventory {
  return Array.from({ length: INV_SIZE }, () => null);
}

export function isItemId(id: string): id is ItemId {
  return Object.prototype.hasOwnProperty.call(ITEMS, id);
}

export function countItem(inv: Inventory, id: ItemId): number {
  let n = 0;
  for (const s of inv) if (s && s.id === id) n += s.n;
  return n;
}

export function addItem(inv: Inventory, id: ItemId, n: number): number {
  let left = n;
  const max = ITEMS[id].stack;
  for (const s of inv) {
    if (!s || s.id !== id || s.n >= max) continue;
    const add = Math.min(max - s.n, left);
    s.n += add;
    left -= add;
    if (left <= 0) return 0;
  }
  for (let i = 0; i < inv.length; i++) {
    if (inv[i]) continue;
    const add = Math.min(max, left);
    inv[i] = { id, n: add };
    left -= add;
    if (left <= 0) return 0;
  }
  return left;
}

export function removeItem(inv: Inventory, id: ItemId, n: number): boolean {
  if (countItem(inv, id) < n) return false;
  let left = n;
  for (let i = inv.length - 1; i >= 0; i--) {
    const s = inv[i];
    if (!s || s.id !== id) continue;
    const take = Math.min(s.n, left);
    s.n -= take;
    left -= take;
    if (s.n <= 0) inv[i] = null;
    if (left <= 0) break;
  }
  return true;
}

export function swapSlots(inv: Inventory, a: number, b: number): void {
  if (a === b || a < 0 || b < 0 || a >= inv.length || b >= inv.length) return;
  const A = inv[a];
  const B = inv[b];
  if (A && B && A.id === B.id && A.n < ITEMS[A.id].stack) {
    const max = ITEMS[A.id].stack;
    const move = Math.min(max - A.n, B.n);
    A.n += move;
    B.n -= move;
    if (B.n <= 0) inv[b] = null;
    return;
  }
  inv[a] = B ?? null;
  inv[b] = A ?? null;
}

export interface Recipe {
  id: string;
  name: string;
  out: ItemId;
  n: number;
  need: { id: ItemId; n: number }[];
  unlock?: string;
}

export const RECIPES: Recipe[] = [
  { id: 'bandage', name: 'BANDAGE', out: 'bandage', n: 1, need: [{ id: 'cloth', n: 2 }] },
  { id: 'spear', name: 'SPEAR', out: 'spear', n: 1, need: [{ id: 'wood', n: 2 }, { id: 'metal', n: 1 }] },
  { id: 'tent', name: 'TENT', out: 'tent', n: 1, need: [{ id: 'cloth', n: 3 }, { id: 'wood', n: 2 }, { id: 'tape', n: 1 }] },
  { id: 'camp', name: 'CAMPFIRE', out: 'camp', n: 1, need: [{ id: 'wood', n: 2 }, { id: 'cloth', n: 1 }] },
  { id: 'glow', name: 'GLOWSTICK', out: 'glow', n: 1, need: [{ id: 'battery', n: 1 }, { id: 'carpet', n: 1 }], unlock: 'glow' },
  {
    id: 'rtent',
    name: 'HARD TENT',
    out: 'rtent',
    n: 1,
    need: [
      { id: 'cloth', n: 4 },
      { id: 'wood', n: 3 },
      { id: 'tape', n: 2 },
      { id: 'metal', n: 2 },
    ],
    unlock: 'rtent',
  },
];

function cloneInv(inv: Inventory): Inventory {
  return inv.map((s) => (s ? { id: s.id, n: s.n } : null));
}

export function canFit(inv: Inventory, out: ItemId, n: number, spend: { id: ItemId; n: number }[]): boolean {
  const copy = cloneInv(inv);
  for (const s of spend) {
    if (!removeItem(copy, s.id, s.n)) return false;
  }
  return addItem(copy, out, n) === 0;
}

export function canCraft(inv: Inventory, recipe: Recipe, unlocks: ReadonlySet<string>): boolean {
  if (recipe.unlock && !unlocks.has(recipe.unlock)) return false;
  for (const need of recipe.need) {
    if (countItem(inv, need.id) < need.n) return false;
  }
  return canFit(inv, recipe.out, recipe.n, recipe.need);
}

export function craft(inv: Inventory, recipeId: string, unlocks: ReadonlySet<string>): boolean {
  const recipe = RECIPES.find((r) => r.id === recipeId);
  if (!recipe || !canCraft(inv, recipe, unlocks)) return false;
  for (const need of recipe.need) removeItem(inv, need.id, need.n);
  addItem(inv, recipe.out, recipe.n);
  return true;
}

export interface Offer {
  id: ItemId;
  buy?: number;
  sell?: number;
  sellQty?: number;
}

export const SHOP: Offer[] = [
  { id: 'ration', buy: 2, sell: 1, sellQty: 2 },
  { id: 'almond', buy: 3, sell: 1, sellQty: 1 },
  { id: 'battery', buy: 2 },
  { id: 'cloth', buy: 1, sell: 1, sellQty: 2 },
  { id: 'wood', buy: 1, sell: 1, sellQty: 2 },
  { id: 'tape', buy: 2, sell: 1, sellQty: 1 },
  { id: 'metal', buy: 2, sell: 1, sellQty: 1 },
  { id: 'spear', buy: 6 },
  { id: 'flashlight', buy: 8 },
  { id: 'tent', buy: 5 },
];

export function buyItem(inv: Inventory, id: ItemId): boolean {
  const offer = SHOP.find((o) => o.id === id && o.buy);
  if (!offer || offer.buy == null) return false;
  const spend = [{ id: 'ticket' as ItemId, n: offer.buy }];
  if (countItem(inv, 'ticket') < offer.buy) return false;
  if (!canFit(inv, id, 1, spend)) return false;
  removeItem(inv, 'ticket', offer.buy);
  addItem(inv, id, 1);
  return true;
}

export function sellItem(inv: Inventory, id: ItemId): boolean {
  const offer = SHOP.find((o) => o.id === id && o.sell && o.sellQty);
  if (!offer || offer.sell == null || offer.sellQty == null) return false;
  const spend = [{ id, n: offer.sellQty }];
  if (!canFit(inv, 'ticket', offer.sell, spend)) return false;
  removeItem(inv, id, offer.sellQty);
  addItem(inv, 'ticket', offer.sell);
  return true;
}

export function starterInv(): Inventory {
  const inv = emptyInv();
  addItem(inv, 'flashlight', 1);
  addItem(inv, 'ration', 2);
  addItem(inv, 'battery', 1);
  addItem(inv, 'cloth', 1);
  return inv;
}

const HALF_DROP: ItemId[] = ['cloth', 'wood', 'tape', 'metal', 'carpet', 'ticket', 'battery'];

export function halfMaterials(inv: Inventory): { id: ItemId; n: number }[] {
  const dropped: { id: ItemId; n: number }[] = [];
  for (const id of HALF_DROP) {
    const have = countItem(inv, id);
    const n = Math.floor(have / 2);
    if (n <= 0) continue;
    removeItem(inv, id, n);
    dropped.push({ id, n });
  }
  return dropped;
}
