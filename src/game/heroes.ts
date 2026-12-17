import type { ModelName } from './assets';
import type { BaseBody, Slot } from './look';

// 主角外型：男女各 3 種。模型來自 Quaternius Zombie Apocalypse Kit（CC0），
// 第 3 種是同一個模型換膚色、頭髮和衣服的顏色。玩家還可以自己打扮（look.ts）。

export type HeroId = 'lis' | 'sam' | 'lis2' | 'matt' | 'shaun' | 'matt2';

export interface Hero {
  id: HeroId;
  gender: 'f' | 'm';
  model: ModelName;
  /** 預設名字 */
  name: string;
  /** 一句話介紹 */
  blurb: string;
  height: number;
  /** 模型的身體（打扮要知道各部位在哪） */
  body: BaseBody;
  /** 這個主角預設的顏色（跟模型原本不同的部位） */
  colors?: Partial<Record<Slot, number>>;
}

export const HEROES: Hero[] = [
  { id: 'lis', gender: 'f', model: 'survivor', body: 'Lis', name: '莉絲', blurb: '藍色龐克頭、黃色短上衣，動作俐落', height: 1.72 },
  { id: 'sam', gender: 'f', model: 'hero_sam', body: 'Sam', name: '小珊', blurb: '毛帽配連帽外套，冷靜又耐操', height: 1.7 },
  { id: 'lis2', gender: 'f', model: 'survivor', body: 'Lis', name: '阿嵐', blurb: '紫紅龐克頭、綠色上衣，個性倔強', height: 1.72, colors: { skin: 0x7c4e26, hair: 0x96325a, top: 0x467846, pants: 0x3c3c4b } },
  { id: 'matt', gender: 'm', model: 'hero_matt', body: 'Matt', name: '麥特', blurb: '橘色夾克、留著鬍子，鎮上的修車師傅', height: 1.8 },
  { id: 'shaun', gender: 'm', model: 'hero_shaun', body: 'Shaun', name: '尚恩', blurb: '鴨舌帽、大背包，以前是露營嚮導', height: 1.82 },
  { id: 'matt2', gender: 'm', model: 'hero_matt', body: 'Matt', name: '阿豪', blurb: '深藍夾克、卡其褲，話少但可靠', height: 1.8, colors: { skin: 0xc09264, hair: 0x6e4628, top: 0x283c6e, pants: 0x96825a } },
];

export const DEFAULT_HERO: HeroId = 'lis';

export function heroOf(id: string | undefined): Hero {
  return HEROES.find((h) => h.id === id) ?? HEROES[0];
}

/** 名字：去掉頭尾空白，最多 8 個字，空的就用預設名字 */
export function cleanName(name: string | undefined, hero: Hero): string {
  const n = (name ?? '').replace(/\s+/g, ' ').trim();
  return n ? [...n].slice(0, 8).join('') : hero.name;
}
