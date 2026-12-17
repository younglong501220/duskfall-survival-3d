import type { Look } from './look';
// 自動存檔（這台裝置的瀏覽器裡）。key 跟兩款原作分開。
export const SAVE_KEY = 'duskfall-survival-3d-save-v1';

import type { StructSave } from './camp';
import type { Slot, SurvivorState } from './survival';

export interface SaveData {
  /** 1 = 第一階段；2 = 加上生存、採集、營地；3 = 殭屍血量、門窗木板；4 = 天氣；5 = 主角外型和名字 */
  v: 1 | 2 | 3 | 4 | 5;
  savedAt: number;
  day: number;
  hour: number;
  player: { x: number; z: number; rot: number };
  camYaw: number;
  camDist: number;
  doors: Record<string, boolean>;
  zombies: { kind: string; x: number; z: number; hp?: number }[];
  // ---- 第二階段 ----
  surv?: SurvivorState;
  /** 採過的節點：[編號, 剩幾次, 第幾小時長回來] */
  nodes?: [number, number, number][];
  /** 搜過的容器還剩什麼 */
  containers?: Record<string, Slot[]>;
  camp?: StructSave[];
  // ---- 第三階段 ----
  /** 門：[耐久, 木板數, 木板耐久, 壞了] */
  doorState?: Record<string, [number, number, number, boolean]>;
  /** 窗：[耐久, 木板數, 木板耐久, 破了] */
  winState?: Record<string, [number, number, number, boolean]>;
  /** 上次補殭屍是第幾天 */
  spawnDay?: number;
  // ---- 第四階段 ----
  weather?: { kind: string; left: number };
  // ---- 第五階段 ----
  /** 選的主角外型和名字 */
  hero?: { id: string; name: string; look?: Look };
}

export function readSave(): SaveData | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as SaveData;
    if (d && (d.v === 1 || d.v === 2 || d.v === 3 || d.v === 4 || d.v === 5) && d.player) return d;
  } catch {
    /* 壞掉的存檔當作沒有 */
  }
  return null;
}

export function writeSave(d: SaveData): boolean {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(d));
    return true;
  } catch {
    return false;
  }
}

export function clearSave() {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    /* ignore */
  }
}
