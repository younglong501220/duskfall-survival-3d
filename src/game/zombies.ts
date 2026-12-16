import type { ModelName } from './assets';
import { AnimatedCharacter } from './character';
import type { CollisionWorld } from './collision';
import { HOUSES, ROAD_HALF, START_POS, TOWN_HALF, WORLD_HALF } from './layout';
import { mulberry32 } from './rng';
import type { Door, House, Win } from './town';

// 第三階段：殭屍會看、會聽、會追人、會撞門窗、會被打倒。

export const ZOMBIE_KINDS: { model: ModelName; height: number; speed: number; chase: number; hp: number; dmg: number }[] = [
  { model: 'zombie_basic', height: 1.75, speed: 0.85, chase: 2.5, hp: 100, dmg: 1 },
  { model: 'zombie_chubby', height: 1.75, speed: 0.7, chase: 2.0, hp: 140, dmg: 1.2 },
  { model: 'zombie_ribcage', height: 1.7, speed: 0.95, chase: 3.0, hp: 75, dmg: 0.9 },
  { model: 'zombie_arm', height: 1.75, speed: 0.8, chase: 2.4, hp: 100, dmg: 1 },
];

export type Portal = { kind: 'door'; d: Door } | { kind: 'win'; w: Win };

export function portalPos(p: Portal) {
  return p.kind === 'door' ? p.d.pos : p.w.pos;
}
export function portalOut(p: Portal) {
  return p.kind === 'door' ? p.d.out : p.w.out;
}
export function portalHouse(p: Portal) {
  return p.kind === 'door' ? p.d.house : p.w.house;
}
/** 殭屍走得過去嗎（門開著或壞了；窗戶破了而且沒釘木板）*/
export function portalOpen(p: Portal) {
  if (p.kind === 'door') return (p.d.open || p.d.broken) && p.d.bar === 0;
  return p.w.broken && p.w.bar === 0;
}

export interface Noise {
  x: number;
  z: number;
  /** 傳多遠 */
  r: number;
  /** 還會留多久（秒）*/
  t: number;
}

type ZState = 'wander' | 'investigate' | 'chase' | 'attack' | 'bang' | 'climb' | 'stagger' | 'dead';

export class Zombie {
  char: AnimatedCharacter;
  x: number;
  z: number;
  heading: number;
  speed: number;
  chaseSpeed: number;
  hp: number;
  maxHp: number;
  dmg: number;
  state: ZState = 'wander';
  walking = false;
  timer: number;
  tx = 0;
  tz = 0;
  /** 最後看到玩家的位置、還記得幾秒 */
  lastX = 0;
  lastZ = 0;
  memory = 0;
  seeT: number;
  cool = 0;
  actT = 0;
  hitDone = false;
  portal: Portal | null = null;
  deadT = 0;
  gone = false;
  stuck = 0;
  constructor(readonly kind: ModelName, x: number, z: number, rnd: () => number, hp?: number) {
    const spec = ZOMBIE_KINDS.find((k) => k.model === kind) ?? ZOMBIE_KINDS[0];
    this.char = new AnimatedCharacter(kind, spec.height * (0.94 + rnd() * 0.12));
    this.speed = spec.speed * (0.85 + rnd() * 0.3);
    this.chaseSpeed = spec.chase * (0.9 + rnd() * 0.2);
    this.maxHp = spec.hp;
    this.hp = hp ?? spec.hp;
    this.dmg = spec.dmg;
    this.x = x;
    this.z = z;
    this.heading = rnd() * Math.PI * 2;
    this.timer = rnd() * 4;
    this.seeT = rnd() * 0.3;
    this.char.group.position.set(x, 0, z);
    this.char.play('Idle', 0);
  }

  get alive() {
    return this.state !== 'dead';
  }

  /** 正在追人、撞門、爬窗 */
  get alert() {
    return this.state === 'chase' || this.state === 'attack' || this.state === 'bang' || this.state === 'climb' || this.state === 'stagger';
  }

  runAnim() {
    return this.char.has('Run_Arms') ? 'Run_Arms' : 'Run';
  }
  attackAnim() {
    return this.char.has('Punch') ? 'Punch' : this.char.has('Idle_Attack') ? 'Idle_Attack' : 'Jump';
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

/** 殭屍需要知道的世界資訊（引擎提供）*/
export interface ZombieWorld {
  col: CollisionWorld;
  px: number;
  pz: number;
  /** 玩家在哪棟房子裡 */
  pHouse: House | null;
  /** 玩家死了或睡著（睡著的人不會被看到，只會被聽到）*/
  hidden: boolean;
  /** 看得多遠：白天遠、晚上近，玩家拿著燈又會被看得很遠 */
  sight: number;
  night: boolean;
  /** 設定裡的殭屍速度倍率（1 = 標準）；只影響殭屍，不影響主角 */
  speedMul: number;
  noises: Noise[];
  houseAt(x: number, z: number): House | null;
  rnd: () => number;
  /** 攻擊打中玩家 */
  hitPlayer(z: Zombie): void;
  /** 撞門、拍窗 */
  bang(z: Zombie, p: Portal): void;
  /** 爬窗進屋子了 */
  climbed(z: Zombie, w: Win): void;
}

function turnTo(zb: Zombie, want: number, dt: number, rate: number) {
  let diff = want - zb.heading;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  zb.heading += diff * Math.min(1, dt * rate);
}

function portalsOf(h: House): Portal[] {
  return [{ kind: 'door', d: h.door } as Portal, ...h.windows.map((w) => ({ kind: 'win', w }) as Portal)];
}

/** 進出房子要走哪個開口：走得過去的優先，再來是最近的 */
function pickPortal(h: House, x: number, z: number): Portal {
  let best: Portal | null = null;
  let bs = Infinity;
  for (const p of portalsOf(h)) {
    const pp = portalPos(p);
    let score = Math.hypot(pp.x - x, pp.z - z);
    if (portalOpen(p)) score -= 12;
    // 釘了木板的比較難破，盡量繞去別的地方
    const bar = p.kind === 'door' ? p.d.bar : p.w.bar;
    score += bar * 5;
    if (score < bs) {
      bs = score;
      best = p;
    }
  }
  return best!;
}

/** 往 (gx, gz) 走：要進出房子就先繞到門窗。portal 有值代表已經站在那個開口前面 */
function routeTo(zb: Zombie, gx: number, gz: number, w: ZombieWorld): { x: number; z: number; portal: Portal | null } {
  const zh = w.houseAt(zb.x, zb.z);
  const gh = w.houseAt(gx, gz);
  if (zh === gh) {
    zb.portal = null;
    return { x: gx, z: gz, portal: null };
  }
  // 先離開自己在的房子，再進目標房子
  const h = zh ?? gh!;
  const inside = !!zh;
  if (!zb.portal || portalHouse(zb.portal) !== h) zb.portal = pickPortal(h, zb.x, zb.z);
  const p = zb.portal;
  const pp = portalPos(p);
  const o = portalOut(p);
  const side = inside ? -1 : 1; // 開口的哪一側是「我這邊」
  const nearX = pp.x + o.x * 1.1 * side;
  const nearZ = pp.z + o.z * 1.1 * side;
  const farX = pp.x - o.x * 1.2 * side;
  const farZ = pp.z - o.z * 1.2 * side;
  const dNear = Math.hypot(nearX - zb.x, nearZ - zb.z);
  if (dNear < 0.7 || (Math.hypot(pp.x - zb.x, pp.z - zb.z) < 1.15 && portalOpen(p))) {
    return { x: farX, z: farZ, portal: p };
  }
  return { x: nearX, z: nearZ, portal: null };
}

function moveToward(zb: Zombie, x: number, z: number, speed: number, dt: number, w: ZombieWorld) {
  const dx = x - zb.x;
  const dz = z - zb.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.05) return 0;
  turnTo(zb, Math.atan2(dx, dz), dt, 5);
  const step = Math.min(d, speed * dt);
  const p = { x: zb.x + Math.sin(zb.heading) * step, z: zb.z + Math.cos(zb.heading) * step };
  w.col.resolve(p, 0.32);
  const moved = Math.hypot(p.x - zb.x, p.z - zb.z);
  zb.x = p.x;
  zb.z = p.z;
  return moved;
}

const SEE_HALF_ANGLE = (65 * Math.PI) / 180;

function canSee(zb: Zombie, w: ZombieWorld) {
  if (w.hidden) return false;
  const dx = w.px - zb.x;
  const dz = w.pz - zb.z;
  const d = Math.hypot(dx, dz);
  if (d > w.sight) return false;
  if (d > 2.2) {
    let diff = Math.atan2(dx, dz) - zb.heading;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    // 追人時視野比較寬
    if (Math.abs(diff) > (zb.alert ? SEE_HALF_ANGLE * 1.5 : SEE_HALF_ANGLE)) return false;
  }
  return !w.col.segmentBlocked(zb.x, zb.z, w.px, w.pz);
}

/** 打中殭屍。回傳 true 代表打倒了 */
export function hurtZombie(zb: Zombie, dmg: number, fromX: number, fromZ: number, knock: number, w: ZombieWorld): boolean {
  if (!zb.alive) return false;
  zb.hp -= dmg;
  // 被打就知道玩家在哪
  zb.lastX = fromX;
  zb.lastZ = fromZ;
  zb.memory = 10;
  if (zb.hp <= 0) {
    zb.state = 'dead';
    zb.deadT = 0;
    zb.char.playOnce('Death', 0.1);
    return true;
  }
  const dx = zb.x - fromX;
  const dz = zb.z - fromZ;
  const d = Math.hypot(dx, dz) || 1;
  const p = { x: zb.x + (dx / d) * knock, z: zb.z + (dz / d) * knock };
  w.col.resolve(p, 0.32);
  zb.x = p.x;
  zb.z = p.z;
  zb.state = 'stagger';
  zb.actT = 0.4 + knock * 0.3;
  zb.char.playOnce('HitReact', 0.05, 1.4);
  return false;
}

function startClimb(zb: Zombie) {
  zb.state = 'climb';
  zb.actT = 1.6;
  zb.char.playOnce(zb.char.has('Crawl') ? 'Crawl' : 'Idle', 0.2);
}

export function updateZombies(list: Zombie[], dt: number, w: ZombieWorld) {
  const rnd = w.rnd;
  for (const zb of list) {
    const dPlayer = Math.hypot(zb.x - w.px, zb.z - w.pz);
    const far = dPlayer > 75;
    zb.char.group.visible = !far && !zb.gone;
    if (zb.gone) continue;

    if (zb.state === 'dead') {
      zb.deadT += dt;
      // 倒地一陣子後慢慢沉下去消失
      if (zb.deadT > 60) zb.char.group.position.y = -(zb.deadT - 60) * 0.25;
      if (zb.deadT > 66) zb.gone = true;
      if (!far) zb.char.update(dt);
      continue;
    }
    // 很遠又沒在追人：先停著，省電
    if (far && !zb.alert) continue;

    zb.cool = Math.max(0, zb.cool - dt);
    zb.memory = Math.max(0, zb.memory - dt);

    // ---- 感官：看、聽 ----
    zb.seeT -= dt;
    if (zb.seeT <= 0 && zb.state !== 'climb') {
      zb.seeT = 0.25 + rnd() * 0.1;
      if (canSee(zb, w)) {
        zb.lastX = w.px;
        zb.lastZ = w.pz;
        zb.memory = 10;
        if (zb.state === 'wander' || zb.state === 'investigate') zb.state = 'chase';
      } else if (zb.state === 'wander' || zb.state === 'investigate') {
        const zh = w.houseAt(zb.x, zb.z);
        for (const n of w.noises) {
          const nh = w.houseAt(n.x, n.z);
          // 隔著牆聽起來小聲一點
          const r = zh !== nh ? n.r * 0.65 : n.r;
          if (Math.hypot(n.x - zb.x, n.z - zb.z) < r) {
            zb.state = 'investigate';
            zb.tx = n.x + (rnd() - 0.5) * 3;
            zb.tz = n.z + (rnd() - 0.5) * 3;
            zb.timer = 14;
            zb.stuck = 0;
            zb.portal = null;
            break;
          }
        }
      }
    }

    let anim = 'Idle';
    let animSpeed = 1;
    switch (zb.state) {
      case 'wander': {
        zb.timer -= dt;
        if (zb.timer <= 0) {
          zb.walking = !zb.walking;
          if (zb.walking) {
            const a = rnd() * Math.PI * 2;
            const r = 3 + rnd() * 7;
            zb.tx = zb.x + Math.cos(a) * r;
            zb.tz = zb.z + Math.sin(a) * r;
            zb.timer = 4 + rnd() * 6;
          } else zb.timer = 2 + rnd() * 5;
        }
        if (zb.walking) {
          const moved = moveToward(zb, zb.tx, zb.tz, zb.speed * w.speedMul, dt, w);
          if (Math.hypot(zb.tx - zb.x, zb.tz - zb.z) < 0.4) {
            zb.walking = false;
            zb.timer = 2 + rnd() * 4;
          } else if (moved < zb.speed * w.speedMul * dt * 0.3) zb.timer = Math.min(zb.timer, 0.3);
          anim = 'Walk';
          animSpeed = (zb.speed * w.speedMul) / 0.9;
        }
        break;
      }
      case 'investigate': {
        zb.timer -= dt;
        const r = routeTo(zb, zb.tx, zb.tz, w);
        if (r.portal && !portalOpen(r.portal)) {
          // 聽到屋裡有聲音：拍門拍窗
          zb.state = 'bang';
          zb.actT = 0.6;
          break;
        }
        if (r.portal && r.portal.kind === 'win') {
          startClimb(zb);
          break;
        }
        const sp = zb.speed * 1.6 * w.speedMul;
        const moved = moveToward(zb, r.x, r.z, sp, dt, w);
        anim = 'Walk';
        animSpeed = sp / 0.9;
        if (moved < sp * dt * 0.2) zb.stuck += dt;
        else zb.stuck = 0;
        if (Math.hypot(zb.tx - zb.x, zb.tz - zb.z) < 0.8 || zb.timer <= 0 || zb.stuck > 2) {
          zb.state = 'wander';
          zb.walking = false;
          zb.timer = 3 + rnd() * 3;
          zb.stuck = 0;
          zb.portal = null;
        }
        break;
      }
      case 'chase': {
        if (zb.memory <= 0) {
          // 跟丟了：到最後看到的地方找一找
          zb.state = 'investigate';
          zb.tx = zb.lastX;
          zb.tz = zb.lastZ;
          zb.timer = 10;
          zb.stuck = 0;
          break;
        }
        const sameRoom = w.houseAt(zb.x, zb.z) === w.pHouse;
        if (!w.hidden && sameRoom && dPlayer < 1.05 && zb.cool <= 0) {
          zb.state = 'attack';
          zb.hitDone = false;
          zb.actT = 0.95;
          zb.cool = 1.5;
          zb.heading = Math.atan2(w.px - zb.x, w.pz - zb.z);
          zb.char.playOnce(zb.attackAnim(), 0.08, 1.15);
          break;
        }
        const r = routeTo(zb, zb.lastX, zb.lastZ, w);
        if (r.portal && !portalOpen(r.portal)) {
          zb.state = 'bang';
          zb.actT = 0.4;
          zb.timer = 0;
          break;
        }
        if (r.portal && r.portal.kind === 'win') {
          startClimb(zb);
          break;
        }
        const sp = zb.chaseSpeed * (w.night ? 1.12 : 1) * w.speedMul;
        if (dPlayer > 0.85 || !sameRoom) moveToward(zb, r.x, r.z, sp, dt, w);
        else turnTo(zb, Math.atan2(w.px - zb.x, w.pz - zb.z), dt, 6);
        anim = zb.runAnim();
        animSpeed = sp / 2.6;
        break;
      }
      case 'attack': {
        zb.actT -= dt;
        anim = '';
        if (!zb.hitDone && zb.actT < 0.5) {
          zb.hitDone = true;
          if (!w.hidden && Math.hypot(zb.x - w.px, zb.z - w.pz) < 1.45 && w.houseAt(zb.x, zb.z) === w.pHouse) w.hitPlayer(zb);
        }
        if (zb.actT <= 0) zb.state = 'chase';
        break;
      }
      case 'bang': {
        anim = '';
        const p = zb.portal;
        if (!p || portalOpen(p)) {
          zb.state = zb.memory > 0 ? 'chase' : 'investigate';
          break;
        }
        // 玩家已經跑到同一邊了：改去追
        if (zb.memory > 0 && w.houseAt(zb.x, zb.z) === w.pHouse) {
          zb.state = 'chase';
          zb.portal = null;
          break;
        }
        const pp = portalPos(p);
        turnTo(zb, Math.atan2(pp.x - zb.x, pp.z - zb.z), dt, 6);
        zb.actT -= dt;
        if (zb.actT <= 0) {
          zb.actT = 1.4 + rnd() * 0.4;
          zb.char.playOnce(zb.attackAnim(), 0.1, 1);
          w.bang(zb, p);
          // 屋裡很安靜的話，撞一陣子就放棄
          if (zb.memory <= 0) {
            zb.timer += 1;
            if (zb.timer > 14) {
              zb.state = 'wander';
              zb.portal = null;
              zb.timer = 4;
            }
          }
        }
        break;
      }
      case 'climb': {
        anim = '';
        zb.actT -= dt;
        const p = zb.portal;
        if (!p || p.kind !== 'win' || !portalOpen(p)) {
          zb.state = 'chase';
          break;
        }
        if (zb.actT <= 0) {
          const pp = p.w.pos;
          const o = p.w.out;
          const inside = !!w.houseAt(zb.x, zb.z);
          const s = inside ? 1 : -1;
          zb.x = pp.x + o.x * 1.0 * s;
          zb.z = pp.z + o.z * 1.0 * s;
          zb.portal = null;
          zb.state = zb.memory > 0 ? 'chase' : 'investigate';
          zb.timer = 8;
          w.climbed(zb, p.w);
        }
        break;
      }
      case 'stagger': {
        anim = '';
        zb.actT -= dt;
        if (zb.actT <= 0) zb.state = 'chase';
        break;
      }
    }

    if (far) continue;
    if (anim) zb.char.play(anim, 0.25, animSpeed);
    zb.char.group.position.set(zb.x, 0, zb.z);
    zb.char.group.rotation.y = zb.heading;
    zb.char.update(dt);
  }

  // 殭屍之間互相推開，不要疊在一起
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (!a.alive || a.gone) continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (!b.alive || b.gone) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 0.49 || d2 < 1e-6) continue;
      const d = Math.sqrt(d2);
      const push = (0.7 - d) / 2;
      a.x -= (dx / d) * push;
      a.z -= (dz / d) * push;
      b.x += (dx / d) * push;
      b.z += (dz / d) * push;
    }
  }
}

/** 補一些殭屍回來（從遠處晃進來）*/
export function respawnSpots(n: number, px: number, pz: number, rnd: () => number) {
  const kinds = ZOMBIE_KINDS.map((k) => k.model);
  const out: { kind: ModelName; x: number; z: number }[] = [];
  for (let i = 0; i < n * 20 && out.length < n; i++) {
    const x = (rnd() * 2 - 1) * (WORLD_HALF - 8);
    const z = (rnd() * 2 - 1) * (WORLD_HALF - 8);
    if (Math.hypot(x - px, z - pz) < 45) continue;
    if (HOUSES.some((h) => Math.abs(x - h.x) < h.w / 2 + 1.5 && Math.abs(z - h.z) < h.d / 2 + 1.5)) continue;
    out.push({ kind: kinds[Math.floor(rnd() * kinds.length)], x, z });
  }
  return out;
}
