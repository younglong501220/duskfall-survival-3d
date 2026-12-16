// 玩家偏好（存在這台裝置）：鏡頭靈敏度。
export interface Prefs {
  /** 拖曳轉鏡頭的靈敏度，0.4–2.0，1 是預設 */
  camSens: number;
}

const KEY = 'duskfall-3d:prefs';
const DEFAULT: Prefs = { camSens: 1 };

function read(): Prefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Prefs> | null;
    const camSens = Number(raw?.camSens);
    return { camSens: Number.isFinite(camSens) ? Math.min(2, Math.max(0.4, camSens)) : DEFAULT.camSens };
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
