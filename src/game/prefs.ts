// 玩家偏好（存在這台裝置）：鏡頭靈敏度、殭屍速度、提示建議。
export interface Prefs {
  /** 拖曳轉鏡頭的靈敏度，0.4–2.0，1 是預設 */
  camSens: number;
  /** 殭屍移動速度倍率：0.6 慢、0.8 稍慢、1 標準 */
  zombieSpeed: number;
  /** 提示建議：預設關，玩家想要才打開 */
  hints: boolean;
}

const KEY = 'duskfall-3d:prefs';
const DEFAULT: Prefs = { camSens: 1, zombieSpeed: 1, hints: false };

export const ZOMBIE_SPEEDS = [
  { v: 0.6, label: '🐢 慢', hint: '殭屍走得很慢，用走的也甩得掉' },
  { v: 0.8, label: '🚶 稍慢', hint: '殭屍慢一點，跑起來比較好逃' },
  { v: 1, label: '🧟 標準', hint: '原本的速度' },
];

function read(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Prefs> | null;
    const camSens = Number(raw?.camSens);
    const zs = Number(raw?.zombieSpeed);
    return {
      camSens: Number.isFinite(camSens) ? Math.min(2, Math.max(0.4, camSens)) : DEFAULT.camSens,
      zombieSpeed: ZOMBIE_SPEEDS.some((o) => o.v === zs) ? zs : DEFAULT.zombieSpeed,
      hints: raw?.hints === true,
    };
  } catch {
    return { ...DEFAULT };
  }
}

type Listener = (p: Prefs) => void;

class PrefStore {
  prefs: Prefs = read();
  private listeners = new Set<Listener>();
  set(p: Partial<Prefs>) {
    this.prefs = { ...this.prefs, ...p };
    try {
      localStorage.setItem(KEY, JSON.stringify(this.prefs));
    } catch {
      /* 存不了就只在這次有效 */
    }
    this.listeners.forEach((fn) => fn(this.prefs));
  }
  subscribe(fn: Listener) {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
}

export const prefStore = new PrefStore();
