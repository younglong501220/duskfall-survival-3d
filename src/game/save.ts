// 自動存檔（這台裝置的瀏覽器裡）。key 跟兩款原作分開。
export const SAVE_KEY = 'duskfall-survival-3d-save-v1';

import type { StructSave } from './camp';
import type { Slot, SurvivorState } from './survival';

export interface SaveData {
  /** 1 = 第一階段；2 = 加上生存、採集、營地 */
  v: 1 | 2;
  savedAt: number;
  day: number;
  hour: number;
  player: { x: number; z: number; rot: number };
  camYaw: number;
  camDist: number;
  doors: Record<string, boolean>;
  zombies: { kind: string; x: number; z: number }[];
  // ---- 第二階段 ----
  surv?: SurvivorState;
  /** 採過的節點：[編號, 剩幾次, 第幾小時長回來] */
  nodes?: [number, number, number][];
  /** 搜過的容器還剩什麼 */
  containers?: Record<string, Slot[]>;
  camp?: StructSave[];
}

export function readSave(): SaveData | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as SaveData;
    if (d && (d.v === 1 || d.v === 2) && d.player) return d;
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
