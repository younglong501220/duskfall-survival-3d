import * as THREE from 'three';
import type { ModelName } from './assets';
import { AnimatedCharacter } from './character';
import type { CollisionWorld } from './collision';
import { HOUSES, ROAD_HALF, START_POS, TOWN_HALF, WORLD_HALF } from './layout';
import { mulberry32 } from './rng';

// 第一階段：殭屍只會四處遊蕩（追人、攻擊在第三階段加上）
export const ZOMBIE_KINDS: { model: ModelName; height: number; speed: number }[] = [
  { model: 'zombie_basic', height: 1.75, speed: 0.85 },
  { model: 'zombie_chubby', height: 1.75, speed: 0.7 },
  { model: 'zombie_ribcage', height: 1.7, speed: 0.95 },
  { model: 'zombie_arm', height: 1.75, speed: 0.8 },
];

export class Zombie {
  char: AnimatedCharacter;
  x: number;
  z: number;
  heading: number;
  speed: number;
  state: 'idle' | 'walk' = 'idle';
  timer: number;
  tx = 0;
  tz = 0;
  constructor(readonly kind: ModelName, x: number, z: number, rnd: () => number) {
    const spec = ZOMBIE_KINDS.find((k) => k.model === kind) ?? ZOMBIE_KINDS[0];
    this.char = new AnimatedCharacter(kind, spec.height * (0.94 + rnd() * 0.12));
    this.speed = spec.speed * (0.85 + rnd() * 0.3);
    this.x = x;
    this.z = z;
    this.heading = rnd() * Math.PI * 2;
    this.timer = rnd() * 4;
    this.char.group.position.set(x, 0, z);
    this.char.play('Idle', 0);
  }
}

export function defaultZombieSpawns(): { kind: ModelName; x: number; z: number }[] {
  const rnd = mulberry32(31337);
  const out: { kind: ModelName; x: number; z: number }[] = [];
  const kinds = ZOMBIE_KINDS.map((k) => k.model);
  // 小鎮街上 14 隻
  for (let i = 0; i < 40 && out.length < 14; i++) {
    const x = (rnd() * 2 - 1) * (TOWN_HALF - 6);
    const z = (rnd() - 0.5) * ROAD_HALF * 2 * (rnd() > 0.5 ? 1 : 6);
    const [px, pz] = rnd() > 0.5 ? [x, z] : [z, x];
    if (Math.hypot(px - START_POS.x, pz - START_POS.z) < 18) continue;
    if (HOUSES.some((h) => Math.abs(px - h.x) < h.w / 2 + 1 && Math.abs(pz - h.z) < h.d / 2 + 1)) continue;
    out.push({ kind: kinds[out.length % kinds.length], x: px, z: pz });
  }
  // 荒野 10 隻
  for (let i = 0; i < 60 && out.length < 24; i++) {
    const x = (rnd() * 2 - 1) * (WORLD_HALF - 10);
    const z = (rnd() * 2 - 1) * (WORLD_HALF - 10);
    if (Math.max(Math.abs(x), Math.abs(z)) < TOWN_HALF + 8) continue;
    out.push({ kind: kinds[out.length % kinds.length], x, z });
  }
  return out;
}

export function updateZombies(list: Zombie[], dt: number, px: number, pz: number, col: CollisionWorld, rnd: () => number) {
  for (const zb of list) {
    const far = Math.hypot(zb.x - px, zb.z - pz) > 75;
    zb.char.group.visible = !far;
    zb.timer -= dt;
    if (zb.timer <= 0) {
      if (zb.state === 'idle') {
        zb.state = 'walk';
        const a = rnd() * Math.PI * 2;
        const r = 3 + rnd() * 7;
        zb.tx = zb.x + Math.cos(a) * r;
        zb.tz = zb.z + Math.sin(a) * r;
        zb.timer = 4 + rnd() * 6;
      } else {
        zb.state = 'idle';
        zb.timer = 2 + rnd() * 5;
      }
    }
    if (zb.state === 'walk') {
      const dx = zb.tx - zb.x;
      const dz = zb.tz - zb.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.4) {
        zb.state = 'idle';
        zb.timer = 2 + rnd() * 4;
      } else {
        const want = Math.atan2(dx, dz);
        let diff = want - zb.heading;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        zb.heading += diff * Math.min(1, dt * 2.5);
        const p = { x: zb.x + Math.sin(zb.heading) * zb.speed * dt, z: zb.z + Math.cos(zb.heading) * zb.speed * dt };
        col.resolve(p, 0.35);
        // 卡住了就換個方向
        if (Math.hypot(p.x - zb.x, p.z - zb.z) < zb.speed * dt * 0.3) zb.timer = Math.min(zb.timer, 0.3);
        zb.x = p.x;
        zb.z = p.z;
      }
    }
    if (far) continue;
    zb.char.play(zb.state === 'walk' ? 'Walk' : 'Idle', 0.3, zb.state === 'walk' ? zb.speed / 0.9 : 1);
    zb.char.group.position.set(zb.x, 0, zb.z);
    zb.char.group.rotation.y = zb.heading;
    zb.char.update(dt);
  }
}
