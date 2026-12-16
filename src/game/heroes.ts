import * as THREE from 'three';
import type { ModelName } from './assets';

// 主角外型：男女各 3 種。模型來自 Quaternius Zombie Apocalypse Kit（CC0），
// 第 3 種是同一個模型換膚色、頭髮和衣服的顏色。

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
  /** 換色：[原本的顏色, 新顏色]，顏色是調色盤貼圖上的格子 */
  recolor?: [number, number][];
}

export const HEROES: Hero[] = [
  { id: 'lis', gender: 'f', model: 'survivor', name: '莉絲', blurb: '藍色龐克頭、黃色短上衣，動作俐落', height: 1.72 },
  { id: 'sam', gender: 'f', model: 'hero_sam', name: '小珊', blurb: '毛帽配連帽外套，冷靜又耐操', height: 1.7 },
  { id: 'lis2', gender: 'f', model: 'survivor', name: '阿嵐', blurb: '紫紅龐克頭、綠色上衣，個性倔強', height: 1.72, recolor: [
    [0xc09264, 0x7c4e26], // 膚色
    [0x225385, 0x96325a], // 頭髮
    [0xbd8e30, 0x467846], // 上衣
    [0x466469, 0x3c3c4b], // 短褲
  ] },
  { id: 'matt', gender: 'm', model: 'hero_matt', name: '麥特', blurb: '橘色夾克、留著鬍子，鎮上的修車師傅', height: 1.8 },
  { id: 'shaun', gender: 'm', model: 'hero_shaun', name: '尚恩', blurb: '鴨舌帽、大背包，以前是露營嚮導', height: 1.82 },
  { id: 'matt2', gender: 'm', model: 'hero_matt', name: '阿豪', blurb: '深藍夾克、卡其褲，話少但可靠', height: 1.8, recolor: [
    [0x7c4e26, 0xc09264], // 膚色
    [0x2a2927, 0x6e4628], // 頭髮、鬍子
    [0xaf6c1c, 0x283c6e], // 夾克
    [0x4e694b, 0x96825a], // 褲子
  ] },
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

const recolored = new Map<string, THREE.Texture>();

/** 把調色盤貼圖上某些顏色換掉（同一種換色只做一次） */
export function recolorTexture(key: string, src: THREE.Texture, pairs: [number, number][]): THREE.Texture {
  const hit = recolored.get(key);
  if (hit) return hit;
  const img = src.image as CanvasImageSource & { width: number; height: number };
  const cv = document.createElement('canvas');
  cv.width = img.width;
  cv.height = img.height;
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, cv.width, cv.height);
  const px = data.data;
  const map = new Map(pairs);
  for (let i = 0; i < px.length; i += 4) {
    const c = (px[i] << 16) | (px[i + 1] << 8) | px[i + 2];
    const to = map.get(c);
    if (to !== undefined) {
      px[i] = (to >> 16) & 255;
      px[i + 1] = (to >> 8) & 255;
      px[i + 2] = to & 255;
    }
  }
  ctx.putImageData(data, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = src.flipY;
  tex.colorSpace = src.colorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.wrapS = src.wrapS;
  tex.wrapT = src.wrapT;
  recolored.set(key, tex);
  return tex;
}
