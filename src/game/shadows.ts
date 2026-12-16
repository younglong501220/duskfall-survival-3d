import * as THREE from 'three';
import { AnimatedCharacter } from './character';

// 暗影怪：夜裡理智太低時才會出現。光（營火、火把、手電筒照到）會把牠們逼退。

export class Shade {
  char: AnimatedCharacter;
  x: number;
  z: number;
  heading = 0;
  /** 0 = 看不見，1 = 完全現形 */
  alpha = 0;
  hp = 2;
  cool = 0;
  /** 撲過人之後退開幾秒 */
  retreat = 0;
  orbit: number;
  leaving = false;
  gone = false;
  private mats: THREE.MeshBasicMaterial[] = [];
  private eyes: THREE.Mesh[] = [];
  constructor(x: number, z: number, rnd: () => number) {
    this.char = new AnimatedCharacter('zombie_ribcage', 1.95 + rnd() * 0.3);
    this.x = x;
    this.z = z;
    this.orbit = rnd() < 0.5 ? 1 : -1;
    this.char.model.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = new THREE.MeshBasicMaterial({ color: 0x07040a, transparent: true, opacity: 0, depthWrite: false, fog: false });
      this.mats.push(mat);
      m.material = mat;
      m.castShadow = false;
    });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0, fog: false });
    for (const s of [-1, 1]) {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), eyeMat);
      e.position.set(s * 0.09, 1.72, 0.2);
      this.char.group.add(e);
      this.eyes.push(e);
    }
    this.char.play('Walk', 0, 0.55);
    this.char.group.position.set(x, 0, z);
  }

  setAlpha(a: number, t: number) {
    this.alpha = a;
    // 身體一閃一閃的
    const flick = 0.82 + Math.sin(t * 11 + this.orbit * 3) * 0.1 + Math.sin(t * 3.7) * 0.08;
    for (const m of this.mats) m.opacity = a * 0.88 * flick;
    (this.eyes[0].material as THREE.MeshBasicMaterial).opacity = Math.min(1, a * 1.4);
    this.char.group.visible = a > 0.01;
  }

  dispose() {
    this.char.dispose();
    for (const m of this.mats) m.dispose();
  }
}

export interface ShadeWorld {
  px: number;
  pz: number;
  /** 玩家面向（弧度），手電筒照的方向 */
  prot: number;
  flashlight: boolean;
  torch: boolean;
  /** 最近的火堆距離 */
  fireDist: number;
  sanity: number;
  /** 晚上而且理智低 */
  active: boolean;
  t: number;
  rnd: () => number;
  /** 被暗影怪碰到 */
  touch(s: Shade): void;
}

export function shadeCount(sanity: number) {
  if (sanity < 12) return 3;
  if (sanity < 22) return 2;
  if (sanity < 35) return 1;
  return 0;
}

/** 所有暗影怪共用：一段時間只會有一隻撲到你 */
let lastTouch = -99;

export function updateShades(list: Shade[], dt: number, w: ShadeWorld, spawn: (x: number, z: number) => void) {
  // 補到該有的數量
  if (w.active) {
    const want = shadeCount(w.sanity);
    const have = list.filter((s) => !s.leaving).length;
    if (have < want && w.rnd() < dt * 0.25) {
      const a = w.rnd() * Math.PI * 2;
      const r = 14 + w.rnd() * 6;
      spawn(w.px + Math.sin(a) * r, w.pz + Math.cos(a) * r);
    }
  }
  for (const s of list) {
    const dx = w.px - s.x;
    const dz = w.pz - s.z;
    const d = Math.hypot(dx, dz) || 0.01;
    const toward = Math.atan2(dx, dz);
    // 被光照到？
    let burned = false;
    if (w.fireDist < 7 && d < 9) burned = true;
    if (w.torch && d < 6) burned = true;
    if (w.flashlight && d < 18) {
      let diff = Math.atan2(-dx, -dz) - w.prot;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      // 手電筒照到，或貼得太近被餘光照到
      if (Math.abs(diff) < 0.55 || d < 3.5) burned = true;
    }
    s.retreat = Math.max(0, s.retreat - dt);
    if (!w.active || s.hp <= 0) s.leaving = true;

    let speed = 0;
    let target = s.alpha;
    if (s.leaving || burned || s.retreat > 0) {
      // 往後退、慢慢淡掉
      target = 0;
      speed = burned || s.leaving ? -2.2 : d < 9 ? -1.6 : 0;
      s.heading = toward;
    } else if (w.sanity < 15) {
      // 理智很低：直接撲過來
      target = 1;
      speed = d > 1.1 ? 2.6 : 0;
      s.heading = toward;
    } else {
      // 在遠處繞著打轉、盯著你
      target = 0.85;
      const want = 10;
      const side = toward + (Math.PI / 2) * s.orbit;
      const radial = d > want + 1 ? 1.4 : d < want - 1 ? -1.4 : 0;
      s.x += Math.sin(side) * 1.1 * dt + Math.sin(toward) * radial * dt;
      s.z += Math.cos(side) * 1.1 * dt + Math.cos(toward) * radial * dt;
      s.heading = toward;
    }
    s.x += Math.sin(toward) * speed * dt;
    s.z += Math.cos(toward) * speed * dt;
    if (s.retreat > 0 && !burned && !s.leaving) target = 0.5;
    const rate = target > s.alpha ? 0.5 : burned ? 1.6 : 0.7;
    const a = s.alpha + Math.sign(target - s.alpha) * Math.min(Math.abs(target - s.alpha), rate * dt);
    s.setAlpha(a, w.t);
    if (s.leaving && a <= 0.01) s.gone = true;

    s.cool = Math.max(0, s.cool - dt);
    if (!s.leaving && !burned && s.retreat <= 0 && a > 0.6 && d < 1.3 && s.cool <= 0 && w.t - lastTouch > 2.5) {
      s.cool = 1.7;
      s.retreat = 4 + w.rnd() * 2;
      lastTouch = w.t;
      s.char.playOnce('Jump', 0.1, 1.3);
      w.touch(s);
    } else if (s.cool <= 0.6) {
      s.char.play(speed > 2 ? 'Run' : 'Walk', 0.3, speed > 2 ? 0.8 : 0.55);
    }
    s.char.group.position.set(s.x, 0, s.z);
    s.char.group.rotation.y = s.heading;
    s.char.update(dt);
  }
}
