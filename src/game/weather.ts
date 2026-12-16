import * as THREE from 'three';

// 天氣：晴、陰、下雨、暴風雨、起霧。每隔幾個遊戲小時換一次，慢慢轉變。
export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'storm' | 'fog';

export const WEATHER_LABEL: Record<WeatherKind, string> = { clear: '晴', cloudy: '陰天', rain: '下雨', storm: '暴風雨', fog: '起霧' };
export const WEATHER_ICON: Record<WeatherKind, string> = { clear: '', cloudy: '☁️', rain: '🌧️', storm: '⛈️', fog: '🌫️' };

interface Look {
  rain: number;
  fog: number;
  wind: number;
  dark: number;
}
const LOOK: Record<WeatherKind, Look> = {
  clear: { rain: 0, fog: 0, wind: 0.1, dark: 0 },
  cloudy: { rain: 0, fog: 0.15, wind: 0.35, dark: 0.3 },
  rain: { rain: 0.7, fog: 0.3, wind: 0.35, dark: 0.45 },
  storm: { rain: 1, fog: 0.4, wind: 1, dark: 0.65 },
  fog: { rain: 0, fog: 1, wind: 0.05, dark: 0.25 },
};

// 天氣出現的機率（晴天最多）
const ODDS: [WeatherKind, number][] = [
  ['clear', 0.42],
  ['cloudy', 0.22],
  ['rain', 0.16],
  ['fog', 0.12],
  ['storm', 0.08],
];

export interface WeatherSave {
  kind: WeatherKind;
  left: number;
}

export class Weather {
  kind: WeatherKind = 'clear';
  /** 這種天氣還剩幾個遊戲小時 */
  left = 5;
  rain = 0;
  fog = 0;
  wind = 0;
  dark = 0;
  /** 閃電亮度（0–1，很快就退）*/
  flash = 0;
  private thunderIn = 8;
  onThunder: (dist: number) => void = () => {};
  onChange: (k: WeatherKind) => void = () => {};

  private drops: THREE.LineSegments;
  private pos: Float32Array;
  private readonly N = 1400;
  private readonly R = 22; // 雨下在主角四周多大範圍
  /** 畫質：雨點要畫幾成 */
  set density(v: number) {
    this.drops.geometry.setDrawRange(0, Math.max(100, Math.floor(this.N * v)) * 2);
  }

  constructor(scene: THREE.Scene, private rnd: () => number) {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(this.N * 6);
    for (let i = 0; i < this.N; i++) this.seed(i, 0, 0, true);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    const m = new THREE.LineBasicMaterial({ color: 0xaab8c8, transparent: true, opacity: 0, depthWrite: false });
    this.drops = new THREE.LineSegments(g, m);
    this.drops.frustumCulled = false;
    this.drops.visible = false;
    scene.add(this.drops);
  }

  private seed(i: number, cx: number, cz: number, anyY: boolean) {
    const x = cx + (this.rnd() * 2 - 1) * this.R;
    const z = cz + (this.rnd() * 2 - 1) * this.R;
    const y = anyY ? this.rnd() * 9 : 8 + this.rnd() * 2;
    const o = i * 6;
    this.pos[o] = x;
    this.pos[o + 1] = y;
    this.pos[o + 2] = z;
    this.pos[o + 3] = x;
    this.pos[o + 4] = y - 0.5;
    this.pos[o + 5] = z;
  }

  reset(save?: WeatherSave | null) {
    if (save && LOOK[save.kind]) {
      this.kind = save.kind;
      this.left = Math.max(0.5, save.left);
    } else {
      this.kind = 'clear';
      this.left = 4 + this.rnd() * 4;
    }
    const l = LOOK[this.kind];
    this.rain = l.rain;
    this.fog = l.fog;
    this.wind = l.wind;
    this.dark = l.dark;
    this.flash = 0;
  }

  toSave(): WeatherSave {
    return { kind: this.kind, left: this.left };
  }

  /** 測試用：直接換天氣 */
  set(kind: WeatherKind, instant = false) {
    this.kind = kind;
    this.left = 4 + this.rnd() * 5;
    if (instant) {
      const l = LOOK[kind];
      Object.assign(this, { rain: l.rain, fog: l.fog, wind: l.wind, dark: l.dark });
    }
    this.onChange(kind);
  }

  private pick(): WeatherKind {
    let r = this.rnd();
    for (const [k, p] of ODDS) {
      if ((r -= p) <= 0) return k === this.kind ? 'clear' : k;
    }
    return 'clear';
  }

  /** gdt：遊戲秒數；dt：真實秒數 */
  update(gdt: number, dt: number, hourLen: number, px: number, pz: number, inside: boolean) {
    this.left -= gdt / hourLen;
    if (this.left <= 0) {
      const next = this.pick();
      this.kind = next;
      this.left = next === 'storm' ? 2 + this.rnd() * 3 : next === 'clear' ? 5 + this.rnd() * 7 : 3 + this.rnd() * 5;
      this.onChange(next);
    }
    // 大約一個遊戲小時慢慢轉變過去
    const want = LOOK[this.kind];
    const k = Math.min(1, gdt / hourLen / 1.2);
    this.rain += (want.rain - this.rain) * k;
    this.fog += (want.fog - this.fog) * k;
    this.wind += (want.wind - this.wind) * k;
    this.dark += (want.dark - this.dark) * k;

    // 打雷
    this.flash = Math.max(0, this.flash - dt * 3.5);
    if (this.kind === 'storm' && this.rain > 0.6) {
      this.thunderIn -= dt;
      if (this.thunderIn <= 0) {
        this.thunderIn = 9 + this.rnd() * 16;
        this.flash = 1;
        this.onThunder(150 + this.rnd() * 900);
      }
    }

    // 雨滴：跟著主角，室內不顯示
    const show = this.rain > 0.04 && !inside;
    this.drops.visible = show;
    if (!show) return;
    const mat = this.drops.material as THREE.LineBasicMaterial;
    mat.opacity = Math.min(0.42, this.rain * 0.45);
    const active = Math.floor(this.N * Math.min(1, this.rain));
    const fall = 16 * dt;
    const drift = this.wind * 5 * dt;
    const tilt = this.wind * 0.35;
    for (let i = 0; i < this.N; i++) {
      const o = i * 6;
      if (i >= active) {
        this.pos[o + 1] = this.pos[o + 4] = -50;
        continue;
      }
      let y = this.pos[o + 1] - fall;
      let x = this.pos[o] + drift;
      const z = this.pos[o + 2];
      if (y < 0 || this.pos[o + 1] < -10 || Math.abs(x - px) > this.R || Math.abs(z - pz) > this.R) {
        this.seed(i, px, pz, y < -10 || this.pos[o + 1] < -10);
        continue;
      }
      this.pos[o] = x;
      this.pos[o + 1] = y;
      this.pos[o + 3] = x - tilt;
      this.pos[o + 4] = y - 0.55;
      this.pos[o + 5] = z;
    }
    (this.drops.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  /** 戶外體溫：下雨、刮風會冷 */
  tempOffset() {
    return -(this.rain * 5 + this.wind * 2.5);
  }

  /** 殭屍視線：起霧、下大雨看不遠 */
  sightFactor() {
    return 1 - Math.min(0.55, this.fog * 0.5 + this.rain * 0.15);
  }

  /** 聲音：雨聲蓋過腳步和槍聲，殭屍聽得比較近 */
  hearFactor() {
    return 1 - this.rain * 0.35 - this.wind * 0.1;
  }
}

const grey = new THREE.Color(0x6a7078);
const greyNight = new THREE.Color(0x14171c);
const fogWhite = new THREE.Color(0xb8bcbf);

/** 把天氣疊到天色上 */
export function tintSky(
  w: Weather,
  s: { sky: THREE.Color; fog: THREE.Color; sun: number; hemi: number; density: number },
  nightness: number,
) {
  const g = nightness > 0.5 ? greyNight : grey;
  const cloud = Math.min(1, w.dark + w.rain * 0.3);
  s.sky.lerp(g, cloud * 0.75);
  s.fog.lerp(g, cloud * 0.6);
  if (w.fog > 0.05 && nightness < 0.6) s.fog.lerp(fogWhite, w.fog * 0.55 * (1 - nightness));
  s.sky.lerp(s.fog, w.fog * 0.7);
  // 晚上本來就暗，天氣不要再壓暗太多，不然看不到主角
  const day = 1 - nightness * 0.7;
  s.sun *= 1 - w.dark * 0.6 * day;
  s.hemi *= 1 - w.dark * 0.25 * day;
  s.density *= 1 + (w.fog * 4.5 + w.rain * 0.9) * (1 - nightness * 0.6);
  if (w.flash > 0) {
    const f = w.flash * (nightness > 0.5 ? 1 : 0.5);
    s.sky.lerp(fogWhite, f * 0.8);
    s.hemi += f * 2.5;
  }
}
