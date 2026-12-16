import * as THREE from 'three';

// 晝夜：遊戲裡 1 小時 = 現實 20 秒，一天 8 分鐘
export const SECONDS_PER_HOUR = 20;

export type Phase = 'dawn' | 'day' | 'dusk' | 'night';

export function phaseOf(hour: number): Phase {
  if (hour >= 5 && hour < 6.5) return 'dawn';
  if (hour >= 6.5 && hour < 17.5) return 'day';
  if (hour >= 17.5 && hour < 19.5) return 'dusk';
  return 'night';
}

export const PHASE_LABEL: Record<Phase, string> = { dawn: '清晨', day: '白天', dusk: '黃昏', night: '夜晚' };

interface Key {
  h: number;
  sky: number;
  fog: number;
  sun: number; // 太陽／月光強度
  sunColor: number;
  hemi: number;
  density: number;
  lamps: number;
}

// 每個時段的天色（暮色荒野的偏冷色調）
const KEYS: Key[] = [
  { h: 0, sky: 0x0b1020, fog: 0x0b1020, sun: 0.38, sunColor: 0x8aa2d8, hemi: 0.32, density: 0.022, lamps: 1 },
  { h: 4.5, sky: 0x101626, fog: 0x101626, sun: 0.38, sunColor: 0x8aa2d8, hemi: 0.34, density: 0.022, lamps: 1 },
  { h: 5.8, sky: 0x8a6a6a, fog: 0x7a6466, sun: 0.7, sunColor: 0xffb98a, hemi: 0.5, density: 0.016, lamps: 0.3 },
  { h: 7.5, sky: 0xa9b8c0, fog: 0x9aa6a8, sun: 1.6, sunColor: 0xfff0da, hemi: 0.75, density: 0.009, lamps: 0 },
  { h: 12, sky: 0xb4c4cc, fog: 0xa4b2b4, sun: 2.1, sunColor: 0xfff6e8, hemi: 0.85, density: 0.008, lamps: 0 },
  { h: 16.5, sky: 0xa6aeb0, fog: 0x989e9c, sun: 1.7, sunColor: 0xffe2b8, hemi: 0.72, density: 0.009, lamps: 0 },
  { h: 18.2, sky: 0x8a4e42, fog: 0x6e4a46, sun: 0.9, sunColor: 0xff8a50, hemi: 0.5, density: 0.013, lamps: 0.6 },
  { h: 19.6, sky: 0x241c34, fog: 0x1e1a2c, sun: 0.45, sunColor: 0x9a9ad8, hemi: 0.36, density: 0.019, lamps: 1 },
  { h: 24, sky: 0x0b1020, fog: 0x0b1020, sun: 0.38, sunColor: 0x8aa2d8, hemi: 0.32, density: 0.022, lamps: 1 },
];

const ca = new THREE.Color();
const cb = new THREE.Color();

export interface Sky {
  sky: THREE.Color;
  fog: THREE.Color;
  sun: number;
  sunColor: THREE.Color;
  hemi: number;
  density: number;
  lamps: number;
  /** 光從哪裡照下來（單位向量）*/
  dir: THREE.Vector3;
}

export function sampleSky(hour: number, out: Sky): Sky {
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1].h <= hour) i++;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const t = (hour - a.h) / (b.h - a.h || 1);
  const lerp = (x: number, y: number) => x + (y - x) * t;
  out.sky.copy(ca.setHex(a.sky)).lerp(cb.setHex(b.sky), t);
  out.fog.copy(ca.setHex(a.fog)).lerp(cb.setHex(b.fog), t);
  out.sunColor.copy(ca.setHex(a.sunColor)).lerp(cb.setHex(b.sunColor), t);
  out.sun = lerp(a.sun, b.sun);
  out.hemi = lerp(a.hemi, b.hemi);
  out.density = lerp(a.density, b.density);
  out.lamps = lerp(a.lamps, b.lamps);
  // 白天太陽從東（+x）走到西；晚上換成月亮
  const dayT = (hour - 6) / 12;
  if (dayT >= 0 && dayT <= 1) {
    const ang = dayT * Math.PI;
    out.dir.set(Math.cos(ang), Math.max(0.25, Math.sin(ang)), 0.45).normalize();
  } else {
    const nightT = ((hour + 24 - 18) % 24) / 12;
    const ang = nightT * Math.PI;
    out.dir.set(Math.cos(ang) * 0.7, Math.max(0.45, Math.sin(ang)), -0.5).normalize();
  }
  return out;
}

export function newSky(): Sky {
  return { sky: new THREE.Color(), fog: new THREE.Color(), sun: 1, sunColor: new THREE.Color(), hemi: 1, density: 0.01, lamps: 0, dir: new THREE.Vector3(0, 1, 0) };
}

export function clockText(hour: number) {
  const h = Math.floor(hour);
  const m = Math.floor((hour - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
