// 全圖用：每樣東西可以去哪裡找（搜刮、採集、合成、料理）

import { GATHER } from './gather';
import { CARS, HOUSES } from './layout';
import { SPOTS, type Spot } from './loot';
import { ITEMS, type ItemCat } from './items';
import { POT_RULES, RECIPES, ROAST } from './crafting';
import type { NodeKind } from './wilds';

export interface ItemSources {
  /** 可能搜得到的地方 */
  spots: Spot[];
  /** 荒野裡採得到的東西 */
  nodes: NodeKind[];
  /** 可以自己做 */
  craft: boolean;
  /** 營火烤、鐵鍋煮 */
  cook: boolean;
  /** 水源（拿空瓶裝）*/
  water: boolean;
}

function nodeYields(kind: NodeKind): Set<string> {
  const out = new Set<string>();
  const g = GATHER[kind];
  // 用幾種固定的亂數把可能拿到的東西都列出來
  for (const v of [0, 0.3, 0.7, 0.99]) {
    for (const knife of [false, true]) for (const [id] of g.roll(() => v, knife)) out.add(id);
  }
  return out;
}

const NODE_YIELDS = Object.fromEntries((Object.keys(GATHER) as NodeKind[]).map((k) => [k, nodeYields(k)])) as Record<NodeKind, Set<string>>;
const COOKED = new Set<string>([...Object.values(ROAST), ...POT_RULES.map((r) => r.out)]);
const CRAFTED = new Set(RECIPES.map((r) => r.out));

export function sourcesOf(id: string): ItemSources {
  return {
    spots: SPOTS.filter((s) => s.table?.some(([t]) => t === id)),
    nodes: (Object.keys(NODE_YIELDS) as NodeKind[]).filter((k) => NODE_YIELDS[k].has(id)),
    craft: CRAFTED.has(id),
    cook: COOKED.has(id),
    water: id === 'raw_water',
  };
}

/** 全圖上可以選來找的東西（找得到來源的才列） */
export const FINDABLE: { cat: ItemCat; ids: string[] }[] = (() => {
  const order: ItemCat[] = ['weapon', 'ammo', 'light', 'tool', 'medical', 'food', 'drink', 'material'];
  const byCat = new Map<ItemCat, string[]>();
  for (const it of Object.values(ITEMS)) {
    const s = sourcesOf(it.id);
    if (!s.spots.length && !s.nodes.length && !s.water) continue;
    if (!byCat.has(it.cat)) byCat.set(it.cat, []);
    byCat.get(it.cat)!.push(it.id);
  }
  return order.filter((c) => byCat.has(c)).map((cat) => ({ cat, ids: byCat.get(cat)! }));
})();

/** 這個地點叫什麼（房子名稱，或車子） */
export function placeOf(s: Spot): string {
  if (s.house) return HOUSES.find((h) => h.id === s.house)?.name ?? '';
  if (s.id.startsWith('car:')) return '路邊的車';
  return s.name;
}

export const NODE_WHERE: Record<NodeKind, string> = {
  tree: '北方松林最多',
  deadtree: '荒野各處',
  rock: '荒野各處',
  bush: '荒野各處',
  grass: '到處都有',
  sapling: '荒野各處',
  flint: '荒野地上',
  flower: '荒野各處',
  mushroom: '北方松林樹下',
};

export { CARS, HOUSES };
