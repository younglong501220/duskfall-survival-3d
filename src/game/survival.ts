// 生存數值、14 個部位的傷勢、背包。全部是純資料，引擎每一幀呼叫 tickSurvival。
// 數值都是「越高越好」（0–100），體溫是攝氏。一天 = 8 分鐘真實時間。

import { ITEMS, itemDef } from './items';

export type PartId =
  | 'head'
  | 'neck'
  | 'torso'
  | 'groin'
  | 'l_upper_arm'
  | 'r_upper_arm'
  | 'l_forearm'
  | 'r_forearm'
  | 'l_thigh'
  | 'r_thigh'
  | 'l_shin'
  | 'r_shin'
  | 'l_foot'
  | 'r_foot';

export const PART_IDS: PartId[] = [
  'head',
  'neck',
  'torso',
  'groin',
  'l_upper_arm',
  'r_upper_arm',
  'l_forearm',
  'r_forearm',
  'l_thigh',
  'r_thigh',
  'l_shin',
  'r_shin',
  'l_foot',
  'r_foot',
];

export const PART_NAME: Record<PartId, string> = {
  head: '頭部',
  neck: '脖子',
  torso: '胸腹',
  groin: '腰胯',
  l_upper_arm: '左上臂',
  r_upper_arm: '右上臂',
  l_forearm: '左前臂',
  r_forearm: '右前臂',
  l_thigh: '左大腿',
  r_thigh: '右大腿',
  l_shin: '左小腿',
  r_shin: '右小腿',
  l_foot: '左腳',
  r_foot: '右腳',
};

export type WoundType = 'none' | 'scratch' | 'laceration' | 'bite';
export const WOUND_NAME: Record<WoundType, string> = {
  none: '沒事',
  scratch: '擦傷',
  laceration: '撕裂傷',
  bite: '咬傷',
};

export interface PartState {
  wound: WoundType;
  /** 包紮：沒有／布條／消毒繃帶 */
  bandage: 'none' | 'rag' | 'clean';
  /** 繃帶或傷口有多髒 0–1，超過 0.7 會開始發炎 */
  dirt: number;
  /** 細菌感染（發炎）0–1 */
  infection: number;
  /** 撕裂傷要先縫合才會好 */
  stitched: boolean;
  /** 癒合進度 0–1 */
  heal: number;
}

export interface Slot {
  id: string;
  n: number;
  /** 還能用幾次（工具、酒精、針線）*/
  uses?: number;
}

export interface SurvivorState {
  health: number;
  food: number;
  water: number;
  sanity: number;
  energy: number;
  temp: number;
  /** 腸胃不適 0–1 */
  sick: number;
  painkiller: number;
  antibiotic: number;
  parts: Record<PartId, PartState>;
  inv: Slot[];
  dead: boolean;
  cause: string;
  // ---- 第三階段 ----
  /** 手上拿的武器（道具 id）*/
  equip: string | null;
  /** 開著的照明 */
  light: 'flashlight' | 'torch' | null;
  /** 槍裡還有幾發 */
  mag: Record<string, number>;
  /** 殭屍病毒：被感染後經過的遊戲秒數；-1 = 沒有 */
  zinf: number;
}

/** 殭屍病毒：幾秒後出現症狀、幾秒後發作（遊戲時間 20 秒 = 1 小時）*/
export const ZINF_SYMPTOM = 160;
export const ZINF_LETHAL = 1440;
/** 被抓傷、撕裂、咬傷時染上病毒的機率 */
export const ZINF_CHANCE: Record<WoundType, number> = { none: 0, scratch: 0.06, laceration: 0.18, bite: 0.35 };

export const INV_SLOTS = 18;

export function newPart(): PartState {
  return { wound: 'none', bandage: 'none', dirt: 0, infection: 0, stitched: false, heal: 0 };
}

export function newSurvivor(): SurvivorState {
  const parts = {} as Record<PartId, PartState>;
  for (const p of PART_IDS) parts[p] = newPart();
  return {
    health: 100,
    food: 80,
    water: 75,
    sanity: 90,
    energy: 85,
    temp: 37,
    sick: 0,
    painkiller: 0,
    antibiotic: 0,
    parts,
    inv: [
      { id: 'apple', n: 2 },
      { id: 'bottled_water', n: 1 },
      { id: 'rag', n: 2 },
      { id: 'flashlight', n: 1, uses: 600 },
    ],
    dead: false,
    cause: '',
    equip: null,
    light: null,
    mag: {},
    zinf: -1,
  };
}

/** 讀檔時補上缺的欄位（舊存檔、改版） */
export function normalizeSurvivor(s: Partial<SurvivorState> | undefined): SurvivorState {
  const base = newSurvivor();
  if (!s) return base;
  const out = { ...base, ...s } as SurvivorState;
  out.parts = { ...base.parts };
  for (const p of PART_IDS) out.parts[p] = { ...newPart(), ...(s.parts?.[p] ?? {}) };
  out.inv = Array.isArray(s.inv) ? s.inv.filter((x) => x && ITEMS[x.id] && x.n > 0) : base.inv;
  out.mag = { ...(s.mag ?? {}) };
  if (typeof out.zinf !== 'number') out.zinf = -1;
  if (out.equip && !out.inv.some((x) => x.id === out.equip)) out.equip = null;
  if (out.light && !out.inv.some((x) => x.id === out.light)) out.light = null;
  return out;
}

// ---------- 背包 ----------

export function countItem(s: SurvivorState, id: string): number {
  let n = 0;
  for (const sl of s.inv) if (sl.id === id) n += sl.n;
  return n;
}

/** 放進背包，回傳放不下的數量 */
export function addItem(s: SurvivorState, id: string, n: number): number {
  const def = itemDef(id);
  let left = n;
  if (def.uses) {
    // 有次數的東西每個佔一格
    while (left > 0 && s.inv.length < INV_SLOTS) {
      s.inv.push({ id, n: 1, uses: def.uses });
      left--;
    }
    return left;
  }
  for (const sl of s.inv) {
    if (left <= 0) break;
    if (sl.id !== id || sl.n >= def.stack) continue;
    const add = Math.min(left, def.stack - sl.n);
    sl.n += add;
    left -= add;
  }
  while (left > 0 && s.inv.length < INV_SLOTS) {
    const add = Math.min(left, def.stack);
    s.inv.push({ id, n: add });
    left -= add;
  }
  return left;
}

export function removeItem(s: SurvivorState, id: string, n: number): boolean {
  if (countItem(s, id) < n) return false;
  let left = n;
  for (let i = s.inv.length - 1; i >= 0 && left > 0; i--) {
    const sl = s.inv[i];
    if (sl.id !== id) continue;
    const take = Math.min(left, sl.n);
    sl.n -= take;
    left -= take;
    if (sl.n <= 0) s.inv.splice(i, 1);
  }
  return true;
}

/** 用掉一次工具或藥品，用完就消失。回傳 'ok' | 'broke' | 'none' */
export function useCharge(s: SurvivorState, id: string): 'ok' | 'broke' | 'none' {
  // 先用剩最少次的那個
  let best = -1;
  for (let i = 0; i < s.inv.length; i++) {
    const sl = s.inv[i];
    if (sl.id !== id) continue;
    if (best < 0 || (sl.uses ?? 1) < (s.inv[best].uses ?? 1)) best = i;
  }
  if (best < 0) return 'none';
  const sl = s.inv[best];
  if (sl.uses === undefined) return 'ok'; // 不會壞的工具（刀、鋸子）
  sl.uses--;
  if (sl.uses <= 0) {
    s.inv.splice(best, 1);
    return 'broke';
  }
  return 'ok';
}

export function hasItem(s: SurvivorState, id: string) {
  return countItem(s, id) > 0;
}

// ---------- 吃喝 ----------

export interface ConsumeResult {
  text: string;
  sick: boolean;
}

export function consume(s: SurvivorState, index: number, rnd: () => number): ConsumeResult | null {
  const sl = s.inv[index];
  if (!sl) return null;
  const d = itemDef(sl.id);
  if (d.cat !== 'food' && d.cat !== 'drink') return null;
  s.food = clamp(s.food + (d.food ?? 0));
  s.water = clamp(s.water + (d.water ?? 0));
  s.sanity = clamp(s.sanity + (d.sanity ?? 0));
  s.health = clamp(s.health + (d.health ?? 0));
  s.energy = clamp(s.energy + (d.energy ?? 0));
  let sick = false;
  if (d.sick && rnd() < d.sick) {
    s.sick = 1;
    sick = true;
  }
  sl.n--;
  if (sl.n <= 0) s.inv.splice(index, 1);
  const verb = d.cat === 'drink' ? '喝了' : '吃了';
  return { text: sick ? `${verb}${d.name}，肚子開始不舒服……` : `${verb}${d.name}`, sick };
}

/** 喝水時把空瓶還回來 */
export function bottleBack(id: string) {
  return id === 'raw_water' || id === 'boiled_water' || id === 'bottled_water';
}

// ---------- 傷勢 ----------

const BLEED: Record<WoundType, number> = { none: 0, scratch: 0.05, laceration: 0.14, bite: 0.16 };
const HEAL_TIME: Record<WoundType, number> = { none: 1, scratch: 140, laceration: 320, bite: 360 };
const PAIN: Record<WoundType, number> = { none: 0, scratch: 14, laceration: 34, bite: 42 };

export function inflictWound(s: SurvivorState, part: PartId, type: WoundType) {
  const p = s.parts[part];
  // 已經有比較重的傷就不蓋掉
  const rank = { none: 0, scratch: 1, laceration: 2, bite: 3 };
  if (rank[type] >= rank[p.wound]) {
    p.wound = type;
    p.stitched = false;
    p.heal = 0;
  }
  p.bandage = 'none';
  p.dirt = Math.max(p.dirt, 0.15);
}

export function isBleeding(p: PartState) {
  if (p.wound === 'none') return false;
  if (p.bandage === 'none') return true;
  return p.dirt > 0.8;
}

export type TreatAction = 'rag' | 'bandage' | 'unwrap' | 'disinfect' | 'stitch';

export function canTreat(s: SurvivorState, part: PartId, a: TreatAction): boolean {
  const p = s.parts[part];
  switch (a) {
    case 'rag':
      return p.wound !== 'none' && p.bandage === 'none' && hasItem(s, 'rag');
    case 'bandage':
      return p.wound !== 'none' && p.bandage !== 'clean' && hasItem(s, 'bandage');
    case 'unwrap':
      return p.bandage !== 'none';
    case 'disinfect':
      return (p.wound !== 'none' || p.infection > 0) && p.bandage === 'none' && hasItem(s, 'alcohol');
    case 'stitch':
      return p.wound === 'laceration' && !p.stitched && p.bandage === 'none' && hasItem(s, 'suture');
  }
}

export function treat(s: SurvivorState, part: PartId, a: TreatAction): string | null {
  if (!canTreat(s, part, a)) return null;
  const p = s.parts[part];
  const name = PART_NAME[part];
  switch (a) {
    case 'rag':
      removeItem(s, 'rag', 1);
      p.bandage = 'rag';
      p.dirt = Math.max(0.3, p.dirt * 0.5);
      return `用布條包好${name}`;
    case 'bandage':
      removeItem(s, 'bandage', 1);
      p.bandage = 'clean';
      p.dirt = Math.min(p.dirt, 0.05);
      return `用消毒繃帶包好${name}`;
    case 'unwrap':
      p.bandage = 'none';
      p.dirt = Math.max(p.dirt * 0.6, p.wound === 'none' ? 0 : 0.2);
      return `拆掉${name}的繃帶`;
    case 'disinfect':
      useCharge(s, 'alcohol');
      p.dirt = 0;
      p.infection = Math.max(0, p.infection - 0.35);
      return `用酒精清潔${name}的傷口，好痛！`;
    case 'stitch':
      useCharge(s, 'suture');
      p.stitched = true;
      p.dirt = Math.max(p.dirt, 0.25);
      return `把${name}的撕裂傷縫好了`;
  }
}

export function takePill(s: SurvivorState, id: 'painkiller' | 'antibiotic' | 'stomach_pill'): string | null {
  if (!removeItem(s, id, 1)) return null;
  if (id === 'painkiller') {
    s.painkiller = 160;
    return '吞了止痛藥，痛慢慢退了';
  }
  if (id === 'antibiotic') {
    s.antibiotic = 150;
    return '打了一針抗生素';
  }
  s.sick = 0;
  return '吃了腸胃藥，肚子舒服多了';
}

// ---------- 每幀更新 ----------

export interface TickContext {
  moving: boolean;
  running: boolean;
  /** 在室內 */
  inside: boolean;
  /** 在營火旁邊 */
  nearFire: boolean;
  /** 身邊有光（白天、路燈、營火）*/
  lit: boolean;
  hour: number;
  /** 天氣讓戶外變冷多少度（下雨、刮風是負的）*/
  weather?: number;
  /** 0 沒睡；1 床；0.6 草蓆 */
  sleep: number;
}

export interface TickResult {
  bleeding: boolean;
}

function clamp(v: number, lo = 0, hi = 100) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function ambientTemp(hour: number, inside: boolean, nearFire: boolean) {
  let t: number;
  if (hour < 5 || hour >= 22) t = 2;
  else if (hour < 7) t = 2 + ((hour - 5) / 2) * 12;
  else if (hour < 17) t = 14 + Math.sin(((hour - 7) / 10) * Math.PI) * 6;
  else t = 14 - ((hour - 17) / 5) * 12;
  if (inside) t += 9;
  if (nearFire) t += 20;
  return t;
}

export function totalPain(s: SurvivorState) {
  let pain = 0;
  for (const id of PART_IDS) {
    const p = s.parts[id];
    pain += PAIN[p.wound] * (p.bandage === 'none' ? 1 : 0.6) + p.infection * 25;
  }
  pain = Math.min(100, pain * 0.8);
  if (s.painkiller > 0) pain *= 0.3;
  return pain;
}

export function totalInfection(s: SurvivorState) {
  let inf = 0;
  for (const id of PART_IDS) inf = Math.max(inf, s.parts[id].infection);
  return inf;
}

/** 腿腳受傷、太累會走得慢 */
export function speedFactor(s: SurvivorState) {
  let f = 1;
  for (const id of ['l_thigh', 'r_thigh', 'l_shin', 'r_shin', 'l_foot', 'r_foot'] as PartId[]) {
    const p = s.parts[id];
    if (p.wound === 'none') continue;
    f -= p.bandage === 'none' ? 0.1 : 0.04;
  }
  if (s.energy < 20) f -= 0.18;
  if (s.temp < 35) f -= 0.12;
  if (s.painkiller <= 0 && totalPain(s) > 60) f -= 0.1;
  return Math.max(0.45, f);
}

export function canRun(s: SurvivorState) {
  return s.energy > 6 && s.health > 12;
}

export function tickSurvival(s: SurvivorState, dt: number, c: TickContext): TickResult {
  if (s.dead) return { bleeding: false };
  const asleep = c.sleep > 0;
  const act = asleep ? 0.45 : c.running ? 2.3 : c.moving ? 1.35 : 1;

  // 飽食、水分、精力
  s.food = clamp(s.food - 0.11 * act * dt - (s.sick > 0 ? 0.08 * dt : 0));
  s.water = clamp(s.water - 0.15 * (c.running ? 2.5 : act) * dt - (s.sick > 0 ? 0.14 * dt : 0) - (s.temp > 38 ? 0.05 * dt : 0));
  if (asleep) s.energy = clamp(s.energy + 0.5 * c.sleep * dt);
  else s.energy = clamp(s.energy - (c.running ? 0.17 : 0.065) * dt - (s.temp < 35.5 ? 0.06 * dt : 0));

  // 體溫：環境冷就慢慢降，有營火、室內就回暖。發炎會發燒。
  const amb = ambientTemp(c.hour, c.inside, c.nearFire) + (c.inside || c.nearFire ? 0 : c.weather ?? 0) + (c.running ? 3 : 0) + (asleep && c.sleep >= 1 ? 6 : 0);
  const fever = totalInfection(s) * 2.6;
  if (amb < 12) {
    s.temp -= (12 - amb) * 0.0045 * dt;
  } else {
    s.temp += (37 + fever - s.temp) * Math.min(1, 0.04 * dt);
  }
  if (fever > 0.3 && s.temp < 37 + fever) s.temp += 0.02 * dt;
  s.temp = Math.max(30, Math.min(41.5, s.temp));

  // 理智：天黑沒光、餓、痛都會掉；白天、睡覺會回來
  const dark = c.hour < 5.5 || c.hour >= 19.5;
  const dusk = !dark && c.hour >= 17.5;
  let dSan = 0;
  if (asleep) dSan += 0.12;
  else if (dark && !c.lit) dSan -= c.inside ? 0.09 : 0.24;
  else if (dark || dusk) dSan -= 0.04;
  else dSan += 0.03;
  if (s.food < 15) dSan -= 0.04;
  if (s.water < 15) dSan -= 0.04;
  if (s.sick > 0) dSan -= 0.03;
  if (totalPain(s) > 45) dSan -= 0.05;
  if (c.nearFire) dSan += 0.03;
  s.sanity = clamp(s.sanity + dSan * dt);

  // 傷口：流血、變髒、發炎、癒合
  let bleed = 0;
  for (const id of PART_IDS) {
    const p = s.parts[id];
    if (p.wound === 'none' && p.infection <= 0) continue;
    if (p.wound !== 'none') {
      if (isBleeding(p)) bleed += BLEED[p.wound] * (p.bandage === 'none' ? 1 : 0.3);
      // 變髒：沒包最快，布條次之，消毒繃帶最慢
      const dirtRate = p.bandage === 'none' ? 1 / 160 : p.bandage === 'rag' ? 1 / 230 : 1 / 480;
      p.dirt = Math.min(1, p.dirt + dirtRate * dt * (asleep ? 0.5 : 1));
      // 癒合：要包紮；撕裂傷要縫合
      const canHeal = p.bandage !== 'none' && (p.wound !== 'laceration' || p.stitched) && p.infection < 0.5;
      const slowHeal = p.bandage === 'none' && p.wound === 'scratch';
      if (canHeal || slowHeal) {
        p.heal += (dt / HEAL_TIME[p.wound]) * (slowHeal ? 0.35 : 1) * (asleep ? 1.5 : 1) * (s.food > 30 && s.water > 30 ? 1 : 0.5);
        if (p.heal >= 1) {
          p.wound = 'none';
          p.heal = 0;
          p.stitched = false;
          p.bandage = 'none';
          p.dirt = 0;
        }
      }
    }
    if (p.dirt > 0.7) p.infection = Math.min(1, p.infection + 0.0035 * dt);
    if (s.antibiotic > 0) p.infection = Math.max(0, p.infection - 0.012 * dt);
    else if (p.wound === 'none') p.infection = Math.max(0, p.infection - 0.002 * dt);
  }

  // 殭屍病毒：先發燒、再慢慢衰弱，時間到就沒救了
  let zDrain = 0;
  if (s.zinf >= 0) {
    s.zinf += dt;
    const p = s.zinf / ZINF_LETHAL;
    if (s.zinf > ZINF_SYMPTOM) {
      s.temp = Math.max(s.temp, Math.min(40.6, 37.6 + p * 3));
      dSan2(s, -0.05 * dt);
      s.energy = clamp(s.energy - 0.03 * dt);
    }
    if (p > 0.5) zDrain = 0.03 + (p - 0.5) * 0.25;
    if (p >= 1) zDrain = 999;
  }

  // 生命
  let dHealth = -bleed - zDrain;
  if (s.food <= 0) dHealth -= 0.3;
  if (s.water <= 0) dHealth -= 0.5;
  if (s.temp < 34) dHealth -= 0.25 * (34 - s.temp + 0.5);
  if (s.temp > 40) dHealth -= 0.15;
  const inf = totalInfection(s);
  if (inf > 0.5) dHealth -= (inf - 0.4) * 0.2;
  if (s.sanity <= 0) dHealth -= 0.05;
  if (bleed === 0 && s.food > 40 && s.water > 40 && inf < 0.3 && s.temp > 35.5) dHealth += asleep ? 0.18 : 0.04;
  s.health = clamp(s.health + dHealth * dt);

  s.sick = Math.max(0, s.sick - dt / 220);
  s.painkiller = Math.max(0, s.painkiller - dt);
  s.antibiotic = Math.max(0, s.antibiotic - dt);

  if (s.health <= 0) {
    s.dead = true;
    if (zDrain > 0) s.cause = '殭屍病毒發作';
    else if (bleed > 0.1) s.cause = '失血過多';
    else if (s.water <= 0) s.cause = '脫水';
    else if (s.food <= 0) s.cause = '餓壞了';
    else if (s.temp < 34) s.cause = '失溫';
    else if (inf > 0.5) s.cause = '傷口嚴重發炎';
    else s.cause = '體力耗盡';
  }
  return { bleeding: bleed > 0 };
}

function dSan2(s: SurvivorState, v: number) {
  s.sanity = clamp(s.sanity + v);
}

/** 被殭屍弄傷：照機率染上病毒 */
export function rollZombieInfection(s: SurvivorState, type: WoundType, rnd: () => number) {
  if (s.zinf >= 0) return false;
  if (rnd() < ZINF_CHANCE[type]) {
    s.zinf = 0;
    return true;
  }
  return false;
}

// ---------- 狀態標籤（HUD 用）----------

export interface Status {
  id: string;
  icon: string;
  label: string;
  tone: 'warn' | 'bad' | 'good';
}

export function statuses(s: SurvivorState): Status[] {
  const out: Status[] = [];
  let bleeding = false;
  for (const id of PART_IDS) if (isBleeding(s.parts[id])) bleeding = true;
  if (bleeding) out.push({ id: 'bleed', icon: '🩸', label: '流血中', tone: 'bad' });
  if (s.zinf > ZINF_SYMPTOM) out.push({ id: 'zinf', icon: '☣️', label: s.zinf > ZINF_LETHAL * 0.5 ? '病毒發作中' : '被病毒感染', tone: 'bad' });
  const inf = totalInfection(s);
  if (inf > 0.5) out.push({ id: 'infect', icon: '🦠', label: '傷口化膿', tone: 'bad' });
  else if (inf > 0.05) out.push({ id: 'infect', icon: '🦠', label: '傷口發炎', tone: 'warn' });
  if (s.temp >= 38) out.push({ id: 'fever', icon: '🤒', label: '發燒', tone: s.temp > 39.5 ? 'bad' : 'warn' });
  if (s.temp < 34) out.push({ id: 'cold', icon: '🥶', label: '失溫', tone: 'bad' });
  else if (s.temp < 35.8) out.push({ id: 'cold', icon: '🥶', label: '發冷', tone: 'warn' });
  if (s.sick > 0) out.push({ id: 'sick', icon: '🤢', label: '肚子不舒服', tone: 'warn' });
  if (s.food < 10) out.push({ id: 'food', icon: '🍖', label: '餓壞了', tone: 'bad' });
  else if (s.food < 30) out.push({ id: 'food', icon: '🍖', label: '肚子餓', tone: 'warn' });
  if (s.water < 10) out.push({ id: 'water', icon: '💧', label: '快脫水了', tone: 'bad' });
  else if (s.water < 30) out.push({ id: 'water', icon: '💧', label: '口渴', tone: 'warn' });
  if (s.energy < 10) out.push({ id: 'energy', icon: '😪', label: '累壞了', tone: 'bad' });
  else if (s.energy < 25) out.push({ id: 'energy', icon: '😪', label: '想睡覺', tone: 'warn' });
  if (s.sanity < 15) out.push({ id: 'sanity', icon: '🌀', label: '快崩潰了', tone: 'bad' });
  else if (s.sanity < 35) out.push({ id: 'sanity', icon: '🌀', label: '心神不寧', tone: 'warn' });
  const pain = totalPain(s);
  if (pain > 50) out.push({ id: 'pain', icon: '😣', label: '很痛', tone: 'bad' });
  else if (pain > 18) out.push({ id: 'pain', icon: '😣', label: '疼痛', tone: 'warn' });
  if (s.painkiller > 0) out.push({ id: 'pk', icon: '💊', label: '止痛中', tone: 'good' });
  if (s.antibiotic > 0) out.push({ id: 'ab', icon: '💉', label: '抗生素', tone: 'good' });
  return out;
}

export function woundCount(s: SurvivorState) {
  let n = 0;
  for (const id of PART_IDS) if (s.parts[id].wound !== 'none' || s.parts[id].infection > 0.05) n++;
  return n;
}
