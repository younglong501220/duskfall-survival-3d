// 畫質設定：高／中／省電。存在這台裝置的瀏覽器裡。
export type Quality = 'high' | 'medium' | 'low';

export const QUALITY_OPTIONS: { id: Quality; label: string; hint: string }[] = [
  { id: 'high', label: '✨ 高畫質', hint: '最清楚，適合電腦' },
  { id: 'medium', label: '🌤️ 標準', hint: '清楚又順，手機預設' },
  { id: 'low', label: '🔋 省電', hint: '最順、最省電' },
];

export interface QualitySpec {
  /** 解析度倍率上限 */
  maxPixelRatio: number;
  /** 是否開影子 */
  shadows: boolean;
  /** 影子貼圖大小 */
  shadowSize: number;
  /** 雨點數量比例 */
  particles: number;
  /** （保留） */
  oceanEvery: number;
  /** 遠處小東西：看起來小於這個比例（半徑÷距離）就先不畫 */
  detailCull: number;
}

export const QUALITY_SPECS: Record<Quality, QualitySpec> = {
  high: { maxPixelRatio: 2, shadows: true, shadowSize: 2048, particles: 1, oceanEvery: 1, detailCull: 0.0025 },
  medium: { maxPixelRatio: 1.5, shadows: true, shadowSize: 1024, particles: 0.65, oceanEvery: 2, detailCull: 0.004 },
  low: { maxPixelRatio: 0.85, shadows: false, shadowSize: 512, particles: 0.35, oceanEvery: 4, detailCull: 0.0065 },
};

const KEY = 'duskfall-survival-3d:quality';

function isTouchDevice(): boolean {
  try {
    return window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

function readStored(): Quality | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'high' || v === 'medium' || v === 'low' ? v : null;
  } catch {
    return null;
  }
}

type Listener = (q: Quality) => void;

class QualityStore {
  private quality: Quality;
  /** 使用者還沒自己選過：可以在太卡時自動降一級 */
  private auto: boolean;
  private listeners = new Set<Listener>();

  constructor() {
    const stored = readStored();
    this.auto = stored === null;
    this.quality = stored ?? (isTouchDevice() ? 'medium' : 'high');
  }

  get(): Quality {
    return this.quality;
  }

  isAuto(): boolean {
    return this.auto;
  }

  /** 使用者自己選：記住，之後不再自動調整 */
  set(q: Quality): void {
    this.auto = false;
    try {
      localStorage.setItem(KEY, q);
    } catch {
      /* 無痕模式等情況：只在這次有效 */
    }
    this.apply(q);
  }

  /** 太卡時自動降一級（不存起來，下次開啟仍會重新判斷） */
  stepDown(): Quality | null {
    if (!this.auto) return null;
    const next: Quality | null = this.quality === 'high' ? 'medium' : this.quality === 'medium' ? 'low' : null;
    if (next) this.apply(next);
    return next;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private apply(q: Quality): void {
    if (q === this.quality) return;
    this.quality = q;
    this.listeners.forEach((fn) => fn(q));
  }
}

export const qualityStore = new QualityStore();
