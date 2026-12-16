// 圖鑑：殭屍介紹、房屋介紹。說明視窗、全圖、第一次遇到殭屍時都用這裡的文字。

import { HOUSES } from './layout';
import { SPOTS } from './loot';
import { ITEMS, type ItemCat } from './items';
import type { ModelName } from './assets';
import { ZOMBIE_KINDS } from './zombies';

export interface ZombieInfo {
  model: ModelName;
  name: string;
  icon: string;
  look: string;
  /** 1–5 顆星 */
  speed: number;
  tough: number;
  hit: number;
  tip: string;
  /** 第一次遇到時的一行介紹 */
  short: string;
}

const STARS = (n: number) => '★'.repeat(n) + '☆'.repeat(5 - n);
export const stars = STARS;

const TEXT: Record<string, Omit<ZombieInfo, 'model' | 'speed' | 'tough' | 'hit'>> = {
  zombie_basic: {
    name: '遊蕩者',
    icon: '🧟',
    look: '綠色皮膚、吐著舌頭、穿著破短褲，最常見。',
    tip: '用走的就能慢慢拉開距離；拿武器打四、五下會倒。',
    short: '最常見的殭屍，用走的就甩得掉。',
  },
  zombie_chubby: {
    name: '胖子',
    icon: '🫃',
    look: '紫色的大胖子，走路搖搖晃晃。',
    tip: '最慢，但很耐打、打人也最痛。別跟他硬碰，繞開或跑掉就好。',
    short: '很慢但很耐打、打人很痛，繞開比較好。',
  },
  zombie_ribcage: {
    name: '肋骨怪',
    icon: '💀',
    look: '上半身只剩一副肋骨和脊椎，動作很快。',
    tip: '最快，用走的會被追上，要跑或躲進屋裡關門；身體很脆，兩三下就倒。',
    short: '跑得很快！要用跑的或躲進屋裡，但兩三下就打得倒。',
  },
  zombie_arm: {
    name: '駝背者',
    icon: '🧌',
    look: '橘黃皮膚、駝著背的大塊頭。',
    tip: '看起來嚇人，其實速度和耐打都跟遊蕩者差不多；小心別被兩三隻包圍。',
    short: '看起來嚇人，其實跟遊蕩者差不多，小心別被包圍。',
  },
};

function rank(v: number, lo: number, hi: number) {
  return Math.max(1, Math.min(5, Math.round(1 + ((v - lo) / (hi - lo)) * 4)));
}

export const ZOMBIE_INFO: ZombieInfo[] = ZOMBIE_KINDS.map((k) => ({
  model: k.model,
  ...TEXT[k.model],
  speed: rank(k.chase, 1.8, 3.1),
  tough: rank(k.hp, 60, 150),
  hit: rank(k.dmg, 0.8, 1.3),
}));

export function zombieInfo(model: string): ZombieInfo | undefined {
  return ZOMBIE_INFO.find((z) => z.model === model);
}

// ---------- 房屋 ----------

const HOUSE_TEXT: Record<string, string> = {
  starter: '你醒來的地方。有床可以睡、廚房和浴室藥櫃可以搜，是第一天的安全基地。',
  hardware: '工具和材料最多：鐵釘、鐵鎚、鋸子、撬棍、電池、手電筒、木板。角落上鎖的鐵箱要撬棍，裡面可能有釘棒和霰彈。',
  clinic: '找藥的第一站：繃帶、縫合線、酒精、止痛藥、抗生素都在這裡，還有病床可以睡。',
  workshop: '有木工台可以合成進階的東西，工具箱裡有鋸子、鐵鎚、撬棍。',
  grocery: '吃的喝的最多：罐頭、餅乾、礦泉水、汽水、咖啡。',
  'west-house': '只有床和衣櫃：可以睡覺，衣櫃裡有布料和電池。',
  police: '證物櫃和辦公桌有子彈和刀，上鎖的槍械保險箱裡有手槍、霰彈槍，要撬棍才打得開。',
  'sw-house': '有床、冰箱和流理台，找得到吃的、喝的和空瓶。',
  'north-house': '小鎮北邊的農舍，有雨水桶可以裝水，穀物箱裡有白米和豆子，也有床。',
  garage: '撬棍、鐵釘、布料和電池，還有一張工作台可以合成。',
};

const CAT_ORDER: ItemCat[] = ['weapon', 'ammo', 'medical', 'food', 'drink', 'light', 'tool', 'material'];

export interface HouseInfo {
  id: string;
  name: string;
  x: number;
  z: number;
  text: string;
  /** 可能搜得到的東西（照分類排） */
  items: string[];
  bed: boolean;
  workbench: boolean;
  water: boolean;
  locked: boolean;
}

export const HOUSE_INFO: HouseInfo[] = HOUSES.map((h) => {
  const spots = SPOTS.filter((s) => s.house === h.id);
  const ids = new Set<string>();
  for (const s of spots) for (const [id, chance] of s.table ?? []) if (chance > 0) ids.add(id);
  const items = [...ids]
    .filter((id) => ITEMS[id])
    .sort((a, b) => CAT_ORDER.indexOf(ITEMS[a].cat) - CAT_ORDER.indexOf(ITEMS[b].cat));
  return {
    id: h.id,
    name: h.name,
    x: h.x,
    z: h.z,
    text: HOUSE_TEXT[h.id] ?? '',
    items,
    bed: spots.some((s) => s.kind === 'bed'),
    workbench: spots.some((s) => s.kind === 'workbench'),
    water: spots.some((s) => s.kind === 'water'),
    locked: spots.some((s) => s.kind === 'locked'),
  };
});

export function houseInfo(id: string) {
  return HOUSE_INFO.find((h) => h.id === id);
}
