// 合成配方與料理規則（名稱原創）

import { addItem, countItem, removeItem, type SurvivorState } from './survival';
import { itemDef } from './items';

export type Station = 'none' | 'workbench' | 'fire';

export interface Recipe {
  id: string;
  out: string;
  n: number;
  cost: Record<string, number>;
  /** 需要帶著但不會用掉的工具 */
  tools?: string[];
  /** 要在哪裡做 */
  station: Station;
  group: '工具' | '武器與照明' | '生火與營地' | '醫療' | '材料';
}

export const RECIPES: Recipe[] = [
  { id: 'stone_axe', out: 'stone_axe', n: 1, cost: { twig: 2, flint: 1 }, station: 'none', group: '工具' },
  { id: 'stone_pick', out: 'stone_pick', n: 1, cost: { twig: 2, flint: 2 }, station: 'none', group: '工具' },
  { id: 'spear', out: 'spear', n: 1, cost: { log: 1, flint: 1 }, tools: ['knife'], station: 'none', group: '武器與照明' },
  { id: 'spear_wood', out: 'spear', n: 1, cost: { plank: 1, nails: 1 }, tools: ['knife'], station: 'workbench', group: '武器與照明' },
  { id: 'torch', out: 'torch', n: 1, cost: { twig: 2, rag: 1, grass: 1 }, station: 'none', group: '武器與照明' },
  { id: 'campfire_kit', out: 'campfire_kit', n: 1, cost: { grass: 3, log: 2 }, station: 'none', group: '生火與營地' },
  { id: 'campfire_twig', out: 'campfire_kit', n: 1, cost: { grass: 4, twig: 6 }, station: 'none', group: '生火與營地' },
  { id: 'pot_kit', out: 'pot_kit', n: 1, cost: { stone: 3, plank: 2, nails: 1 }, station: 'none', group: '生火與營地' },
  { id: 'bedroll', out: 'bedroll', n: 1, cost: { grass: 8, twig: 2 }, station: 'none', group: '生火與營地' },
  { id: 'rag', out: 'rag', n: 2, cost: { cloth: 1 }, station: 'none', group: '醫療' },
  { id: 'bandage', out: 'bandage', n: 1, cost: { rag: 1 }, tools: ['alcohol'], station: 'none', group: '醫療' },
  { id: 'plank', out: 'plank', n: 2, cost: { log: 1 }, tools: ['saw'], station: 'workbench', group: '材料' },
];

export const STATION_LABEL: Record<Station, string> = {
  none: '',
  workbench: '要在木工台旁邊做',
  fire: '要在營火旁邊做',
};

export function canCraft(s: SurvivorState, r: Recipe, station: Set<Station>) {
  for (const [id, n] of Object.entries(r.cost)) if (countItem(s, id) < n) return false;
  for (const t of r.tools ?? []) if (countItem(s, t) < 1) return false;
  if (r.station !== 'none' && !station.has(r.station)) return false;
  return true;
}

export function craft(s: SurvivorState, r: Recipe, station: Set<Station>, useCharge: (id: string) => void): string | null {
  if (!canCraft(s, r, station)) return null;
  for (const [id, n] of Object.entries(r.cost)) removeItem(s, id, n);
  // 消毒繃帶要用掉一次酒精
  if (r.id === 'bandage') useCharge('alcohol');
  const left = addItem(s, r.out, r.n);
  const name = itemDef(r.out).name;
  if (left > 0) return `做好${name}，但背包滿了`;
  return `做好${name}${r.n > 1 ? ` ×${r.n}` : ''}`;
}

// ---------- 營火：一次烤一樣 ----------

export const ROAST: Record<string, string> = {
  berry: 'roast_berry',
  mushroom: 'roast_mushroom',
  raw_water: 'boiled_water',
};

// ---------- 鐵鍋：放三樣食材 ----------

export const POT_INGREDIENTS = ['berry', 'roast_berry', 'mushroom', 'roast_mushroom', 'flower', 'beans', 'apple', 'boiled_water', 'raw_water', 'rice', 'twig', 'jerky', 'crackers'];

export interface PotRule {
  out: string;
  hint: string;
  match: (c: Record<string, number>) => boolean;
}

const berries = (c: Record<string, number>) => (c.berry ?? 0) + (c.roast_berry ?? 0);
const shrooms = (c: Record<string, number>) => (c.mushroom ?? 0) + (c.roast_mushroom ?? 0);
const water = (c: Record<string, number>) => (c.boiled_water ?? 0) + (c.raw_water ?? 0);
const veg = (c: Record<string, number>) => berries(c) + shrooms(c) + (c.flower ?? 0) + (c.apple ?? 0);

/** 由上往下比對，第一個符合的就是成品 */
export const POT_RULES: PotRule[] = [
  { out: 'rice_porridge', hint: '白米＋水＋任一野菜', match: (c) => (c.rice ?? 0) >= 1 && water(c) >= 1 && veg(c) >= 1 },
  { out: 'bean_stew', hint: '豆子罐頭＋水＋任一野菜', match: (c) => (c.beans ?? 0) >= 1 && water(c) >= 1 && veg(c) >= 1 },
  { out: 'calm_tea', hint: '暮光花 ×2＋水', match: (c) => (c.flower ?? 0) >= 2 && water(c) >= 1 },
  { out: 'mushroom_skewer', hint: '細枝＋松林菇 ×2', match: (c) => (c.twig ?? 0) >= 1 && shrooms(c) >= 2 },
  { out: 'flower_plate', hint: '暮光花＋野莓 ×2', match: (c) => (c.flower ?? 0) >= 1 && berries(c) >= 2 },
  { out: 'berry_stew', hint: '野莓 ×3（生的、烤的都可以）', match: (c) => berries(c) >= 3 },
];

export function cookResult(ingredients: string[]): string {
  if (ingredients.length < 3) return 'mush';
  const c: Record<string, number> = {};
  for (const i of ingredients) c[i] = (c[i] ?? 0) + 1;
  for (const r of POT_RULES) if (r.match(c)) return r.out;
  return 'mush';
}
