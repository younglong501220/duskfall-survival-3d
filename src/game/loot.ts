// 小鎮可以搜的地方：家具、廢棄車輛。每個容器第一次打開時用固定種子決定內容，存檔記住剩下什麼。

import { CARS, HOUSES, WATER_TOWER } from './layout';
import { hashString, mulberry32 } from './rng';
import type { Slot } from './survival';

export type SpotKind = 'container' | 'water' | 'bed' | 'workbench' | 'locked' | 'nothing';

export interface Spot {
  id: string;
  kind: SpotKind;
  name: string;
  x: number;
  z: number;
  /** 搜的時候可能被碎玻璃割到 */
  glass?: boolean;
  /** 在哪一棟房子（室內判斷用）*/
  house?: string;
  table?: Roll[];
}

type Roll = [id: string, chance: number, min?: number, max?: number];

const T = {
  fridge: [['apple', 0.7, 1, 2], ['soda', 0.5, 1, 2], ['bottled_water', 0.55, 1, 2], ['chocolate', 0.25]] as Roll[],
  kitchen: [['crackers', 0.55], ['beans', 0.5, 1, 2], ['rice', 0.35], ['bottle', 0.6], ['knife', 0.15]] as Roll[],
  cashier: [['chocolate', 0.6, 1, 2], ['coffee', 0.4], ['jerky', 0.3]] as Roll[],
  wardrobe: [['cloth', 0.9, 1, 3], ['cloth', 0.3], ['battery', 0.3]] as Roll[],
  bathroom: [['rag', 0.7, 1, 2], ['painkiller', 0.5], ['alcohol', 0.6]] as Roll[],
  pharmacy: [['painkiller', 0.8, 1, 3], ['antibiotic', 0.6, 1, 2], ['stomach_pill', 0.6, 1, 2]] as Roll[],
  medical: [['bandage', 0.85, 2, 3], ['suture', 1], ['alcohol', 1], ['rag', 0.4, 1, 2]] as Roll[],
  evidence: [['painkiller', 0.5], ['knife', 0.4], ['ammo_9mm', 0.8, 6, 12], ['battery', 0.4]] as Roll[],
  tools: [['saw', 0.65], ['knife', 0.45], ['nails', 0.6, 1, 3], ['crowbar', 0.6], ['hammer', 0.6]] as Roll[],
  hardware: [['nails', 0.9, 2, 4], ['hammer', 0.85], ['battery', 0.8, 1, 3], ['flashlight', 0.4], ['alcohol', 0.3], ['bottle', 0.5, 1, 2]] as Roll[],
  lumber: [['plank', 0.9, 2, 4], ['log', 0.5, 1, 2]] as Roll[],
  nailbox: [['nails', 1, 3, 5]] as Roll[],
  cans: [['beans', 0.9, 2, 3], ['rice', 0.6, 1, 2], ['crackers', 0.4]] as Roll[],
  snacks: [['crackers', 0.8, 1, 2], ['chocolate', 0.7, 1, 2], ['jerky', 0.6, 1, 2]] as Roll[],
  drinks: [['bottled_water', 0.9, 2, 3], ['soda', 0.7, 1, 2], ['coffee', 0.6, 1, 2]] as Roll[],
  parts: [['nails', 0.6, 1, 2], ['crowbar', 0.7], ['battery', 0.4], ['cloth', 0.5, 1, 2], ['rag', 0.3]] as Roll[],
  grain: [['rice', 0.9, 1, 3], ['beans', 0.5]] as Roll[],
  clinicDesk: [['painkiller', 0.5], ['bandage', 0.5], ['bottled_water', 0.4]] as Roll[],
  officeDesk: [['coffee', 0.6], ['crackers', 0.4], ['chocolate', 0.3], ['battery', 0.5, 1, 2], ['ammo_9mm', 0.4, 4, 8]] as Roll[],
  tyreBox: [['nails', 0.5, 1, 2], ['cloth', 0.6, 1, 2], ['rag', 0.4]] as Roll[],
  car: [['bottled_water', 0.35], ['crackers', 0.3], ['cloth', 0.35], ['rag', 0.25], ['painkiller', 0.15], ['bottle', 0.3], ['battery', 0.15], ['ammo_9mm', 0.08, 3, 6]] as Roll[],
  // 上鎖的箱子：要撬棍
  ironChest: [['nail_bat', 1], ['shells', 0.8, 3, 5], ['battery', 0.8, 2, 3], ['bandage', 0.6, 2, 3], ['flashlight', 0.5]] as Roll[],
  gunSafe: [['pistol', 1], ['ammo_9mm', 1, 16, 24], ['shotgun', 0.75], ['shells', 1, 6, 8]] as Roll[],
};

/** 依家具名稱決定可以做什麼 */
function classify(kind: string, name: string): { kind: SpotKind; table?: Roll[]; glass?: boolean } {
  if (kind === 'bed') return { kind: 'bed' };
  if (name === '木工台' || name === '工作台') return { kind: 'workbench' };
  if (name === '雨水桶') return { kind: 'water' };
  if (name === '流理台') return { kind: 'container', table: T.kitchen };
  if (kind === 'fridge') return { kind: 'container', table: T.fridge, glass: true };
  if (name === '收銀台') return { kind: 'container', table: T.cashier };
  if (kind === 'wardrobe') return { kind: 'container', table: T.wardrobe };
  if (name === '浴室藥櫃') return { kind: 'container', table: T.bathroom, glass: true };
  if (name === '藥品櫃') return { kind: 'container', table: T.pharmacy, glass: true };
  if (name === '醫療櫃') return { kind: 'container', table: T.medical, glass: true };
  if (name === '證物櫃') return { kind: 'container', table: T.evidence };
  if (name === '工具貨架') return { kind: 'container', table: T.tools };
  if (name === '五金貨架') return { kind: 'container', table: T.hardware };
  if (name === '木料架') return { kind: 'container', table: T.lumber };
  if (name === '木條箱') return { kind: 'container', table: T.lumber };
  if (name === '鐵釘箱') return { kind: 'container', table: T.nailbox };
  if (name === '工具箱') return { kind: 'container', table: T.tools };
  if (name === '罐頭貨架') return { kind: 'container', table: T.cans };
  if (name === '零食貨架') return { kind: 'container', table: T.snacks };
  if (name === '飲料貨架') return { kind: 'container', table: T.drinks };
  if (name === '冷藏櫃') return { kind: 'container', table: T.drinks, glass: true };
  if (name === '零件架' || name === '零件貨架') return { kind: 'container', table: T.parts };
  if (name === '穀物箱') return { kind: 'container', table: T.grain };
  if (name === '掛號櫃台') return { kind: 'container', table: T.clinicDesk };
  if (name === '值班台' || name === '辦公桌') return { kind: 'container', table: T.officeDesk };
  if (name === '輪胎工具箱') return { kind: 'container', table: T.tyreBox };
  if (kind === 'chest') return { kind: 'locked', table: name === '槍械保險箱' ? T.gunSafe : T.ironChest };
  return { kind: 'nothing' };
}

export const SPOTS: Spot[] = (() => {
  const out: Spot[] = [];
  for (const h of HOUSES) {
    h.furniture.forEach((f, i) => {
      const c = classify(f.kind, f.name);
      if (c.kind === 'nothing') return;
      out.push({ id: `${h.id}:${i}`, kind: c.kind, name: f.name, x: h.x + f.x, z: h.z + f.z, house: h.id, table: c.table, glass: c.glass });
    });
  }
  CARS.forEach((c, i) => out.push({ id: `car:${i}`, kind: 'container', name: `${c.name}後車廂`, x: c.x, z: c.z, table: T.car }));
  out.push({ id: 'watertower', kind: 'water', name: '水塔', x: WATER_TOWER.x, z: WATER_TOWER.z });
  return out;
})();

export function rollLoot(spot: Spot): Slot[] {
  const rnd = mulberry32(hashString(`duskfall:${spot.id}`));
  const items: Slot[] = [];
  for (const [id, chance, min = 1, max = min] of spot.table ?? []) {
    if (rnd() > chance) continue;
    const n = min + Math.floor(rnd() * (max - min + 1));
    const prev = items.find((s) => s.id === id);
    if (prev) prev.n += n;
    else items.push({ id, n });
  }
  return items;
}

/** 互動距離：家具比較大，車子更大 */
export function spotReach(s: Spot) {
  if (s.id.startsWith('car:')) return 3.4;
  if (s.id === 'watertower') return 3.2;
  return 2.1;
}
