import * as THREE from 'three';
import { AnimatedCharacter } from './character';
import { CollisionWorld } from './collision';
import { PHASE_LABEL, SECONDS_PER_HOUR, clockText, newSky, phaseOf, sampleSky } from './daynight';
import { START_POS, WORLD_HALF, regionName } from './layout';
import { QUALITY_SPECS, qualityStore, type Quality } from './quality';
import { mulberry32 } from './rng';
import { readSave, writeSave, type SaveData } from './save';
import { buildTown, updateDoors, type Door, type Town } from './town';
import { buildWilds, updateTreeCutaway, type Wilds } from './wilds';
import { Zombie, defaultZombieSpawns, updateZombies } from './zombies';
import { Camp, FIRE_MAX, FUEL_VALUE, type StructKind, type Structure } from './camp';
import { RECIPES, ROAST, craft as doCraft, cookResult, type Station } from './crafting';
import { GATHER, gatherReach } from './gather';
import { itemDef } from './items';
import { SPOTS, rollLoot, spotReach, type Spot } from './loot';
import {
  PART_IDS,
  addItem,
  bottleBack,
  canRun,
  consume,
  countItem,
  hasItem,
  inflictWound,
  newSurvivor,
  normalizeSurvivor,
  removeItem,
  speedFactor,
  statuses,
  takePill,
  tickSurvival,
  treat as doTreat,
  useCharge,
  type PartId,
  type Slot,
  type Status,
  type SurvivorState,
  type TreatAction,
} from './survival';
import { nearestNode, refreshNode, type ResourceNode } from './wilds';
import { clearSave } from './save';

export interface ActionInfo {
  icon: string;
  label: string;
  /** 缺工具、空的……按下去只會跳提示 */
  enabled: boolean;
}

export interface CampInfo {
  fire: { id: number; fuel: number; max: number } | null;
  pot: { id: number; ready: boolean } | null;
}

export interface HudState {
  day: number;
  clock: string;
  phase: string;
  phaseId: string;
  place: string;
  action: ActionInfo | null;
  running: boolean;
  surv: SurvivorState;
  statuses: Status[];
  busy: { label: string; p: number } | null;
  sleeping: boolean;
  stations: { workbench: boolean; fire: boolean };
  camp: CampInfo;
}

export type PanelRequest = { kind: 'camp' } | { kind: 'craft' } | { kind: 'body' };

type Target =
  | { kind: 'door'; door: Door }
  | { kind: 'spot'; spot: Spot }
  | { kind: 'node'; node: ResourceNode }
  | { kind: 'struct'; s: Structure };

interface Busy {
  label: string;
  t: number;
  total: number;
  done: () => void;
}

const WALK = 3.0;
const RUN = 6.2;
const MIN_DIST = 8;
const MAX_DIST = 26;

export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);
  private sunLight = new THREE.DirectionalLight(0xffffff, 1.5);
  private hemi = new THREE.HemisphereLight(0xc8d4e0, 0x3a3020, 0.7);
  private sky = newSky();
  private col = new CollisionWorld(WORLD_HALF);
  private town!: Town;
  private wilds!: Wilds;
  private player!: AnimatedCharacter;
  private zombies: Zombie[] = [];
  private rnd = mulberry32(Date.now() & 0xffff);

  // 狀態
  private px = START_POS.x;
  private pz = START_POS.z;
  private prot = Math.PI;
  private day = 1;
  private hour = 7;
  private camYaw = 0.35;
  private camDist = 15;
  private camPitch = 0.92; // 往下看的角度（弧度）
  private camTarget = new THREE.Vector3();
  playing = false;
  private moveSpeed = 0;

  // 輸入
  private keys = new Set<string>();
  joy = { x: 0, y: 0 };
  private drag: Map<number, { x: number; y: number }> = new Map();
  private pinchDist = 0;

  private raf = 0;
  private last = 0;
  private hudTimer = 0;
  private saveTimer = 0;
  onHud: (s: HudState) => void = () => {};
  onSaved: () => void = () => {};
  private nearDoor: Door | null = null;
  private disposed = false;

  // ---- 第二階段：生存 ----
  surv: SurvivorState = newSurvivor();
  private camp!: Camp;
  /** 採過的節點：剩幾次、第幾小時長回來 */
  private nodeState = new Map<number, { left: number; regrowAt: number }>();
  /** 搜過的容器還剩什麼 */
  private containers = new Map<string, Slot[]>();
  private target: Target | null = null;
  private busy: Busy | null = null;
  private sleep: { quality: number; where: string } | null = null;
  private regrowTimer = 0;
  private clockT = 0;
  private hitT = 0;
  onToast: (text: string, tone?: 'good' | 'bad' | 'info') => void = () => {};
  onPanel: (p: PanelRequest) => void = () => {};
  onDeath: (cause: string, day: number) => void = () => {};

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';

    this.scene.fog = new THREE.FogExp2(0x9aa6a8, 0.01);
    this.scene.add(this.hemi, this.sunLight, this.sunLight.target);
    const sc = this.sunLight.shadow.camera;
    sc.left = -34;
    sc.right = 34;
    sc.top = 34;
    sc.bottom = -34;
    sc.near = 1;
    sc.far = 120;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.03;

    this.town = buildTown(this.scene, this.col);
    this.wilds = buildWilds(this.scene, this.col);
    this.camp = new Camp(this.scene, this.col);
    this.player = new AnimatedCharacter('survivor', 1.78);
    this.player.play('Idle', 0);
    this.scene.add(this.player.group);

    this.applyQuality(qualityStore.get());
    qualityStore.subscribe((q) => this.applyQuality(q));
    this.resize();
    window.addEventListener('resize', this.resize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.onPointerDown);
    el.addEventListener('pointermove', this.onPointerMove);
    el.addEventListener('pointerup', this.onPointerUp);
    el.addEventListener('pointercancel', this.onPointerUp);
    el.addEventListener('wheel', this.onWheel, { passive: false });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('visibilitychange', this.onHidden);
    window.addEventListener('pagehide', this.onPageHide);

    this.spawnZombies(defaultZombieSpawns());
    this.placeCamera(true);
    // 測試用：在主控台可以用 __duskfall 看狀態
    (window as unknown as { __duskfall: Engine }).__duskfall = this;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  // ---------- 開始／存檔 ----------
  start(save: SaveData | null) {
    if (save) {
      this.day = save.day;
      this.hour = save.hour;
      this.px = save.player.x;
      this.pz = save.player.z;
      this.prot = save.player.rot;
      this.camYaw = save.camYaw;
      this.camDist = Math.min(MAX_DIST, Math.max(MIN_DIST, save.camDist || 15));
      for (const d of this.town.doors) d.open = !!save.doors[d.id];
      this.spawnZombies(save.zombies.length ? (save.zombies as { kind: Zombie['kind']; x: number; z: number }[]) : defaultZombieSpawns());
      this.resetWorld();
      this.surv = normalizeSurvivor(save.surv);
      if (this.surv.dead) this.surv = newSurvivor();
      for (const [id, left, regrowAt] of save.nodes ?? []) {
        const n = this.wilds.gather[id];
        if (!n) continue;
        this.nodeState.set(id, { left, regrowAt });
        n.vis = left / GATHER[n.kind].max;
        refreshNode(this.wilds, n);
      }
      for (const [k, v] of Object.entries(save.containers ?? {})) this.containers.set(k, v);
      for (const c of save.camp ?? []) this.camp.add(c.kind, c.x, c.z, c.rot, c.fuel, c.id);
    } else {
      this.resetWorld();
      this.surv = newSurvivor();
      this.day = 1;
      this.hour = 7;
      this.px = START_POS.x;
      this.pz = START_POS.z;
      this.prot = Math.PI;
      this.camYaw = 0.35;
      this.camDist = 15;
      for (const d of this.town.doors) d.open = false;
      this.spawnZombies(defaultZombieSpawns());
    }
    this.busy = null;
    this.sleep = null;
    this.playing = true;
    this.player.play('Idle', 0);
    this.placeCamera(true);
    this.save();
  }

  /** 把採過的東西、搜過的容器、營地都清掉 */
  private resetWorld() {
    for (const id of this.nodeState.keys()) {
      const n = this.wilds.gather[id];
      if (!n) continue;
      n.vis = 1;
      refreshNode(this.wilds, n);
    }
    this.nodeState.clear();
    this.containers.clear();
    this.camp.clear();
  }

  /** 遊戲開始後經過的小時數（長回來用）*/
  private absHour() {
    return (this.day - 1) * 24 + this.hour;
  }

  stop() {
    if (this.playing) this.save();
    this.playing = false;
  }

  save(): boolean {
    if (!this.playing) return false;
    const doors: Record<string, boolean> = {};
    this.town.doors.forEach((d) => (doors[d.id] = d.open));
    if (this.surv.dead) return false;
    const containers: Record<string, Slot[]> = {};
    this.containers.forEach((v, k) => (containers[k] = v));
    const ok = writeSave({
      v: 2,
      savedAt: Date.now(),
      day: this.day,
      hour: this.hour,
      player: { x: this.px, z: this.pz, rot: this.prot },
      camYaw: this.camYaw,
      camDist: this.camDist,
      doors,
      zombies: this.zombies.map((z) => ({ kind: z.kind, x: Math.round(z.x * 10) / 10, z: Math.round(z.z * 10) / 10 })),
      surv: this.surv,
      nodes: [...this.nodeState.entries()].map(([id, v]) => [id, v.left, Math.round(v.regrowAt * 100) / 100]),
      containers,
      camp: this.camp.toSave(),
    });
    return ok;
  }

  private spawnZombies(list: { kind: Zombie['kind']; x: number; z: number }[]) {
    for (const z of this.zombies) {
      this.scene.remove(z.char.group);
      z.char.dispose();
    }
    this.zombies = list.map((s) => {
      const z = new Zombie(s.kind, s.x, s.z, this.rnd);
      this.scene.add(z.char.group);
      return z;
    });
  }

  // ---------- 畫質 ----------
  private applyQuality(q: Quality) {
    const s = QUALITY_SPECS[q];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, s.maxPixelRatio));
    this.renderer.shadowMap.enabled = s.shadows;
    this.sunLight.castShadow = s.shadows;
    if (this.sunLight.shadow.mapSize.x !== s.shadowSize) {
      this.sunLight.shadow.mapSize.set(s.shadowSize, s.shadowSize);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null as unknown as THREE.WebGLRenderTarget;
    }
    this.wilds.grass.count = Math.floor(this.wilds.grassMax * s.particles);
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.material) {
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        mats.forEach((mt) => (mt.needsUpdate = true));
      }
    });
    this.resize();
  }

  private resize = () => {
    const w = this.host.clientWidth || window.innerWidth;
    const h = this.host.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 62 : 50;
    this.camera.updateProjectionMatrix();
  };

  // ---------- 輸入 ----------
  private onKeyDown = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    this.keys.add(k);
    if ((k === 'f' || k === ' ') && !e.repeat) this.pressAction();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  };
  private onKeyUp = (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase());
  private onBlur = () => this.keys.clear();
  private onPointerDown = (e: PointerEvent) => {
    this.drag.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.renderer.domElement.setPointerCapture?.(e.pointerId);
    if (this.drag.size === 2) this.pinchDist = this.pointerSpread();
  };
  private onPointerMove = (e: PointerEvent) => {
    const p = this.drag.get(e.pointerId);
    if (!p) return;
    if (this.drag.size === 1) {
      this.camYaw -= (e.clientX - p.x) * 0.008;
      this.camPitch = Math.min(1.25, Math.max(0.55, this.camPitch + (e.clientY - p.y) * 0.004));
    }
    p.x = e.clientX;
    p.y = e.clientY;
    if (this.drag.size === 2) {
      const d = this.pointerSpread();
      if (this.pinchDist > 0) this.camDist = Math.min(MAX_DIST, Math.max(MIN_DIST, this.camDist * (this.pinchDist / d)));
      this.pinchDist = d;
    }
  };
  private onPointerUp = (e: PointerEvent) => {
    this.drag.delete(e.pointerId);
    this.pinchDist = 0;
  };
  private pointerSpread() {
    const pts = [...this.drag.values()];
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1;
  }
  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.camDist = Math.min(MAX_DIST, Math.max(MIN_DIST, this.camDist * (1 + Math.sign(e.deltaY) * 0.1)));
  };
  private onHidden = () => {
    if (document.hidden && this.playing && this.save()) this.onSaved();
    this.keys.clear();
  };
  private onPageHide = () => {
    if (this.playing) this.save();
  };

  /** 測試用：直接跳到某個時間 */
  debugSetHour(h: number) {
    this.hour = h;
  }
  debugTeleport(x: number, z: number, yaw?: number) {
    this.px = x;
    this.pz = z;
    if (yaw !== undefined) this.camYaw = yaw;
    this.placeCamera(true);
  }
  debugState() {
    return { x: this.px, z: this.pz, hour: this.hour, day: this.day, door: this.nearDoor?.id ?? null, zombies: this.zombies.length, surv: this.surv, camp: this.camp.toSave(), sleeping: !!this.sleep, busy: this.busy?.label ?? null };
  }

  rotateCamera(delta: number) {
    this.camYaw += delta;
  }

  // ---------- 互動 ----------
  private toast(text: string, tone: 'good' | 'bad' | 'info' = 'info') {
    this.onToast(text, tone);
  }

  private nodeAvailable(n: ResourceNode) {
    if (n.vis <= 0) return false;
    if (n.kind === 'grass') {
      const r = n.refs[0];
      if (!r || r.i >= this.wilds.grass.count) return false;
    }
    return true;
  }

  private houseAt(x: number, z: number) {
    for (const h of this.town.houses) {
      const sp = h.spec;
      if (Math.abs(x - sp.x) < sp.w / 2 && Math.abs(z - sp.z) < sp.d / 2) return h;
    }
    return null;
  }

  /** 找玩家旁邊可以互動的東西：門、家具、營地、荒野資源 */
  private findTarget(): Target | null {
    const px = this.px;
    const pz = this.pz;
    const inHouse = this.houseAt(px, pz);
    let best: Target | null = null;
    let bd = Infinity;
    const consider = (t: Target, d: number) => {
      if (d < bd) {
        bd = d;
        best = t;
      }
    };
    for (const d of this.town.doors) {
      const dist = Math.hypot(d.pos.x - px, d.pos.z - pz);
      if (dist < 2.3) consider({ kind: 'door', door: d }, dist + 0.25);
    }
    for (const sp of SPOTS) {
      if (Math.abs(sp.x - px) > 4 || Math.abs(sp.z - pz) > 4) continue;
      if (sp.house && inHouse?.spec.id !== sp.house) continue;
      const dist = Math.hypot(sp.x - px, sp.z - pz);
      if (dist < spotReach(sp)) consider({ kind: 'spot', spot: sp }, dist - 0.4);
    }
    for (const st of this.camp.list) {
      const dist = Math.hypot(st.x - px, st.z - pz);
      if (dist < 2.2) consider({ kind: 'struct', s: st }, dist - 0.2);
    }
    if (!inHouse) {
      // 先找手上工具採得到的；都沒有才顯示「需要工具」
      const okTool = (n: ResourceNode) => {
        const g = GATHER[n.kind];
        return this.nodeAvailable(n) && (!g.tool || hasItem(this.surv, g.tool)) && Math.hypot(n.x - px, n.z - pz) < gatherReach(n);
      };
      let n = nearestNode(this.wilds, px, pz, 3, okTool);
      if (!n) n = nearestNode(this.wilds, px, pz, 3, (m) => this.nodeAvailable(m) && Math.hypot(m.x - px, m.z - pz) < gatherReach(m));
      if (n) consider({ kind: 'node', node: n }, Math.hypot(n.x - px, n.z - pz) - gatherReach(n) + 1);
    }
    return best;
  }

  private actionInfo(t: Target | null): ActionInfo | null {
    if (!t) return null;
    const s = this.surv;
    switch (t.kind) {
      case 'door':
        return { icon: '🚪', label: t.door.open ? '關門' : '開門', enabled: true };
      case 'node': {
        const g = GATHER[t.node.kind];
        if (g.tool && !hasItem(s, g.tool)) return { icon: g.icon, label: `${g.verb}（要${itemDef(g.tool).name}）`, enabled: false };
        return { icon: g.icon, label: g.verb, enabled: true };
      }
      case 'struct':
        if (t.s.kind === 'fire') return { icon: '🔥', label: this.camp.burning(t.s) ? '營火' : '營火（熄了）', enabled: true };
        if (t.s.kind === 'pot') return { icon: '🍳', label: '鐵鍋', enabled: true };
        return { icon: '🛏️', label: '睡草蓆', enabled: true };
      case 'spot': {
        const sp = t.spot;
        if (sp.kind === 'container') {
          const left = this.containers.get(sp.id);
          if (left && left.length === 0) return { icon: '📦', label: `${sp.name}（空了）`, enabled: false };
          return { icon: '🔍', label: `搜${sp.name}`, enabled: true };
        }
        if (sp.kind === 'water') return { icon: '🫙', label: `${sp.name}裝水`, enabled: hasItem(s, 'bottle') };
        if (sp.kind === 'bed') return { icon: '🛏️', label: '睡覺', enabled: true };
        if (sp.kind === 'workbench') return { icon: '🔨', label: sp.name, enabled: true };
        if (sp.kind === 'locked') return { icon: '🔒', label: `${sp.name}（鎖著）`, enabled: false };
        return null;
      }
    }
  }

  interact() {
    if (!this.playing || this.surv.dead) return;
    if (this.sleep) {
      this.wake('醒過來了');
      return;
    }
    if (this.busy) return;
    const t = this.target;
    if (!t) return;
    const s = this.surv;
    switch (t.kind) {
      case 'door':
        t.door.open = !t.door.open;
        return;
      case 'node':
        return this.gather(t.node);
      case 'struct':
        if (t.s.kind === 'bedroll') return this.startSleep(0.6, '草蓆');
        this.onPanel({ kind: 'camp' });
        return;
      case 'spot': {
        const sp = t.spot;
        if (sp.kind === 'container') return this.search(sp);
        if (sp.kind === 'water') {
          if (!hasItem(s, 'bottle')) return this.toast('要有空水瓶才能裝水，廚房常找得到', 'bad');
          const n = countItem(s, 'bottle');
          removeItem(s, 'bottle', n);
          const left = addItem(s, 'raw_water', n);
          if (left > 0) addItem(s, 'bottle', left);
          return this.toast(`裝了 ${n - left} 瓶生水，煮沸再喝比較安全`, 'good');
        }
        if (sp.kind === 'bed') return this.startSleep(1, sp.name);
        if (sp.kind === 'workbench') {
          this.onPanel({ kind: 'craft' });
          return;
        }
        if (sp.kind === 'locked') return this.toast('箱子鎖住了，要找撬棍才打得開', 'info');
      }
    }
  }

  /** 按下互動鍵但目標不能用時的提示 */
  private explainDisabled(t: Target) {
    if (t.kind === 'node') {
      const g = GATHER[t.node.kind];
      if (g.tool === 'stone_axe') return this.toast('要石斧才能砍樹：細枝 ×2＋燧石 ×1 就能做', 'info');
      if (g.tool === 'stone_pick') return this.toast('要石鎬才能敲石頭：細枝 ×2＋燧石 ×2 就能做', 'info');
    }
    if (t.kind === 'spot' && t.spot.kind === 'container') return this.toast('這裡已經搜光了', 'info');
  }

  pressAction() {
    if (!this.playing) return;
    if (this.sleep || this.busy) return this.interact();
    const info = this.actionInfo(this.target);
    if (this.target && info && !info.enabled) return this.explainDisabled(this.target);
    this.interact();
  }

  private startBusy(label: string, time: number, anim: string, done: () => void) {
    this.busy = { label, t: 0, total: time, done };
    this.moveSpeed = 0;
    if (anim === 'Slash') this.player.showWeapon('Axe');
    this.player.play(anim, 0.15, anim === 'Duck' ? 1.4 : 1);
  }

  private endBusy() {
    this.busy = null;
    this.player.showWeapon(null);
  }

  private gather(n: ResourceNode) {
    const g = GATHER[n.kind];
    const s = this.surv;
    if (g.tool && !hasItem(s, g.tool)) return this.explainDisabled({ kind: 'node', node: n });
    this.prot = Math.atan2(n.x - this.px, n.z - this.pz);
    this.startBusy(g.verb, g.time, g.anim, () => {
      if (!this.nodeAvailable(n)) return;
      const got = g.roll(this.rnd, hasItem(s, 'knife'));
      const parts: string[] = [];
      let overflow = false;
      for (const [id, k] of got) {
        const left = addItem(s, id, k);
        if (left > 0) overflow = true;
        if (k - left > 0) parts.push(`${itemDef(id).name} ×${k - left}`);
      }
      if (!parts.length) return this.toast('背包滿了', 'bad');
      if (g.tool) {
        const r = useCharge(s, g.tool);
        if (r === 'broke') this.toast(`${itemDef(g.tool).name}壞掉了`, 'bad');
      }
      const st = this.nodeState.get(n.id) ?? { left: g.max, regrowAt: 0 };
      st.left -= 1;
      st.regrowAt = this.absHour() + g.regrow;
      this.nodeState.set(n.id, st);
      n.vis = Math.max(0, st.left / g.max);
      refreshNode(this.wilds, n);
      // 莓果叢有刺
      if (n.kind === 'bush' && this.rnd() < 0.1) this.hurt(this.rnd() < 0.5 ? 'l_forearm' : 'r_forearm', 'scratch', '被莓果叢的刺刮傷了');
      this.toast(`拿到 ${parts.join('、')}${overflow ? '（背包滿了）' : ''}`, 'good');
    });
  }

  private search(sp: Spot) {
    this.startBusy(`搜${sp.name}`, sp.id.startsWith('car:') ? 1.2 : 0.8, 'Duck', () => {
      const s = this.surv;
      let items = this.containers.get(sp.id);
      if (!items) items = rollLoot(sp);
      const got: string[] = [];
      const rest: Slot[] = [];
      for (const it of items) {
        const left = addItem(s, it.id, it.n);
        if (it.n - left > 0) got.push(`${itemDef(it.id).icon}${itemDef(it.id).name} ×${it.n - left}`);
        if (left > 0) rest.push({ id: it.id, n: left });
      }
      this.containers.set(sp.id, rest);
      if (sp.glass) {
        const r = this.rnd();
        const side: PartId = this.rnd() < 0.5 ? 'l_forearm' : 'r_forearm';
        if (r < 0.02) this.hurt(side, 'laceration', '被碎玻璃割了一道深口子！');
        else if (r < 0.1) this.hurt(side, 'scratch', '被碎玻璃刮傷了');
      }
      if (!got.length && !rest.length) return this.toast(`${sp.name}裡什麼都沒有`, 'info');
      if (!got.length) return this.toast('背包滿了，東西留在原地', 'bad');
      this.toast(`找到 ${got.join('、')}${rest.length ? '（背包滿了，剩下的留著）' : ''}`, 'good');
    });
  }

  private hurt(part: PartId, type: 'scratch' | 'laceration' | 'bite', text: string) {
    inflictWound(this.surv, part, type);
    this.hitT = 0.6;
    this.player.play('HitReact', 0.1);
    this.toast(`${text}（打開 🩺 身體處理）`, 'bad');
  }

  // ---------- 睡覺 ----------
  private startSleep(quality: number, where: string) {
    const s = this.surv;
    if (s.energy > 90) return this.toast('現在還不睏', 'info');
    if (s.food < 10 || s.water < 10) return this.toast('太餓或太渴，睡不著', 'bad');
    this.sleep = { quality, where };
    this.moveSpeed = 0;
    this.player.play('Death', 0.4);
  }

  wake(reason?: string) {
    if (!this.sleep) return;
    this.sleep = null;
    this.player.play('Idle', 0.4);
    if (reason) this.toast(reason, 'info');
    if (this.save()) this.onSaved();
  }

  // ---------- 背包、身體、合成、營火（給畫面呼叫）----------
  private stations(): Set<Station> {
    const set = new Set<Station>(['none']);
    const h = this.houseAt(this.px, this.pz);
    for (const sp of SPOTS) {
      if (sp.kind !== 'workbench' || sp.house !== h?.spec.id) continue;
      if (Math.hypot(sp.x - this.px, sp.z - this.pz) < 3) set.add('workbench');
    }
    if (this.nearBurningFire(3.2)) set.add('fire');
    return set;
  }

  private nearBurningFire(r: number): Structure | null {
    let best: Structure | null = null;
    let bd = r;
    for (const st of this.camp.list) {
      if (!this.camp.burning(st)) continue;
      const d = Math.hypot(st.x - this.px, st.z - this.pz);
      if (d < bd) {
        bd = d;
        best = st;
      }
    }
    return best;
  }

  private nearStruct(kind: StructKind, r: number): Structure | null {
    let best: Structure | null = null;
    let bd = r;
    for (const st of this.camp.list) {
      if (st.kind !== kind) continue;
      const d = Math.hypot(st.x - this.px, st.z - this.pz);
      if (d < bd) {
        bd = d;
        best = st;
      }
    }
    return best;
  }

  private campInfo(): CampInfo {
    const fire = this.nearStruct('fire', 3.5);
    const pot = this.nearStruct('pot', 4.5);
    let ready = false;
    if (pot) for (const st of this.camp.list) if (this.camp.burning(st) && Math.hypot(st.x - pot.x, st.z - pot.z) < 3.5) ready = true;
    return {
      fire: fire ? { id: fire.id, fuel: Math.round(fire.fuel), max: FIRE_MAX } : null,
      pot: pot ? { id: pot.id, ready } : null,
    };
  }

  private changed() {
    this.emitHud();
  }

  useItem(index: number) {
    const s = this.surv;
    const sl = s.inv[index];
    if (!sl || s.dead || this.sleep) return;
    const d = itemDef(sl.id);
    if (d.cat === 'food' || d.cat === 'drink') {
      const id = sl.id;
      const r = consume(s, index, this.rnd);
      if (!r) return;
      if (bottleBack(id)) addItem(s, 'bottle', 1);
      this.toast(r.text, r.sick ? 'bad' : 'good');
    } else if (sl.id === 'painkiller' || sl.id === 'antibiotic' || sl.id === 'stomach_pill') {
      const t = takePill(s, sl.id);
      if (t) this.toast(t, 'good');
    } else if (d.cat === 'medical') {
      this.onPanel({ kind: 'body' });
      return;
    } else if (d.cat === 'place') {
      this.place(sl.id);
    } else if (sl.id === 'cloth') {
      const r = RECIPES.find((x) => x.id === 'rag')!;
      const t = doCraft(s, r, this.stations(), (id) => useCharge(s, id));
      if (t) this.toast(t, 'good');
    } else {
      this.toast(`${d.icon}${d.name}：${d.desc}`, 'info');
    }
    this.changed();
  }

  dropItem(index: number) {
    const sl = this.surv.inv[index];
    if (!sl) return;
    this.surv.inv.splice(index, 1);
    this.toast(`丟掉了${itemDef(sl.id).name}`, 'info');
    this.changed();
  }

  private place(id: string) {
    const kind: StructKind = id === 'campfire_kit' ? 'fire' : id === 'pot_kit' ? 'pot' : 'bedroll';
    const x = this.px + Math.sin(this.prot) * 1.6;
    const z = this.pz + Math.cos(this.prot) * 1.6;
    if (kind === 'fire' && (this.houseAt(x, z) || this.houseAt(this.px, this.pz))) return this.toast('不能在屋子裡生火', 'bad');
    if (this.houseAt(x, z) && kind === 'pot') return this.toast('鐵鍋要放在營火旁邊，屋子裡不行', 'bad');
    if (Math.max(Math.abs(x), Math.abs(z)) > WORLD_HALF - 1) return this.toast('這裡放不下', 'bad');
    if (this.col.blocked(x, z, kind === 'bedroll' ? 0.4 : 0.6)) return this.toast('前面有東西擋著，換個空地', 'bad');
    for (const st of this.camp.list) if (Math.hypot(st.x - x, st.z - z) < 1.3) return this.toast('跟其他東西太近了', 'bad');
    if (!removeItem(this.surv, id, 1)) return;
    this.camp.add(kind, x, z, this.prot);
    this.toast(kind === 'fire' ? '生起營火了，記得加柴' : kind === 'pot' ? '架好鐵鍋了，旁邊要有營火才煮得了' : '鋪好草蓆了', 'good');
  }

  treat(part: PartId, a: TreatAction) {
    const t = doTreat(this.surv, part, a);
    if (t) this.toast(t, 'good');
    this.changed();
  }

  pill(id: 'painkiller' | 'antibiotic' | 'stomach_pill') {
    const t = takePill(this.surv, id);
    if (t) this.toast(t, 'good');
    this.changed();
  }

  craft(recipeId: string) {
    const r = RECIPES.find((x) => x.id === recipeId);
    if (!r) return;
    const s = this.surv;
    const t = doCraft(s, r, this.stations(), (id) => useCharge(s, id));
    if (t) this.toast(t, 'good');
    this.changed();
  }

  stationSet() {
    return this.stations();
  }

  fireAdd(itemId: string) {
    const f = this.nearStruct('fire', 3.5);
    if (!f || !FUEL_VALUE[itemId]) return;
    if (f.fuel >= FIRE_MAX - 5) return this.toast('火已經很旺了', 'info');
    if (!removeItem(this.surv, itemId, 1)) return;
    const was = f.fuel > 0;
    f.fuel = Math.min(FIRE_MAX, f.fuel + FUEL_VALUE[itemId]);
    this.toast(was ? `加了${itemDef(itemId).name}` : '重新點著了營火', 'good');
    this.changed();
  }

  roast(itemId: string) {
    const f = this.nearBurningFire(3.5);
    const out = ROAST[itemId];
    if (!f) return this.toast('營火要燒著才能烤', 'bad');
    if (!out || !hasItem(this.surv, itemId)) return;
    this.startBusy(`烤${itemDef(itemId).name}`, 1.2, 'Duck', () => {
      if (!removeItem(this.surv, itemId, 1)) return;
      const left = addItem(this.surv, out, 1);
      if (left > 0) addItem(this.surv, itemId, 1);
      this.toast(left > 0 ? '背包滿了' : `做好${itemDef(out).name}`, left > 0 ? 'bad' : 'good');
    });
    this.changed();
  }

  cook(ingredients: string[]) {
    const info = this.campInfo();
    if (!info.pot) return;
    if (!info.pot.ready) return this.toast('鐵鍋旁邊要有燒著的營火', 'bad');
    if (ingredients.length !== 3) return;
    const need: Record<string, number> = {};
    for (const i of ingredients) need[i] = (need[i] ?? 0) + 1;
    for (const [id, n] of Object.entries(need)) if (countItem(this.surv, id) < n) return this.toast('材料不夠', 'bad');
    this.startBusy('煮東西', 3.5, 'Duck', () => {
      for (const [id, n] of Object.entries(need)) if (countItem(this.surv, id) < n) return;
      for (const [id, n] of Object.entries(need)) removeItem(this.surv, id, n);
      // 水倒進鍋子，瓶子留下來
      const bottles = (need.raw_water ?? 0) + (need.boiled_water ?? 0);
      if (bottles) addItem(this.surv, 'bottle', bottles);
      const out = cookResult(ingredients);
      const left = addItem(this.surv, out, 1);
      const d = itemDef(out);
      if (left > 0) this.toast(`煮好${d.name}，但背包滿了，只好當場吃掉`, 'info');
      else this.toast(out === 'mush' ? `煮出了${d.icon}${d.name}……配方不對` : `煮好${d.icon}${d.name}！`, out === 'mush' ? 'info' : 'good');
      if (left > 0) {
        this.surv.inv.push({ id: out, n: 1 });
        consume(this.surv, this.surv.inv.length - 1, this.rnd);
      }
    });
    this.changed();
  }

  /** 測試用：直接給道具、受傷、改數值 */
  debugGive(id: string, n = 1) {
    addItem(this.surv, id, n);
    this.changed();
  }
  debugHurt(part: PartId, type: 'scratch' | 'laceration' | 'bite') {
    inflictWound(this.surv, part, type);
    this.changed();
  }
  debugSet(v: Partial<SurvivorState>) {
    Object.assign(this.surv, v);
    this.changed();
  }
  debugTarget() {
    const t = this.target;
    return t ? { kind: t.kind, label: this.actionInfo(t)?.label } : null;
  }
  debugNodes(kind: string, near = 1) {
    return this.wilds.gather
      .filter((n) => n.kind === kind && this.nodeAvailable(n))
      .map((n) => ({ x: n.x, z: n.z, d: Math.hypot(n.x - this.px, n.z - this.pz), r: gatherReach(n) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, near);
  }

  // ---------- 主迴圈 ----------
  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (document.hidden) return;
    this.update(dt);
    this.renderer.render(this.scene, this.camera);
  };

  private update(dt: number) {
    this.clockT += dt;
    if (this.playing) {
      // 睡覺時時間快 14 倍
      const scale = this.sleep ? 14 : 1;
      const gdt = dt * scale;
      this.hour += gdt / SECONDS_PER_HOUR;
      if (this.hour >= 24) {
        this.hour -= 24;
        this.day++;
      }
      this.updatePlayer(dt);
      this.updateSurvival(gdt);
      this.camp.update(gdt, this.clockT);
      this.regrowTimer += gdt;
      if (this.regrowTimer > 2) {
        this.regrowTimer = 0;
        this.regrow();
      }
      this.saveTimer += dt;
      if (this.saveTimer > 30) {
        this.saveTimer = 0;
        if (this.save()) this.onSaved();
      }
    } else {
      // 標題畫面：鏡頭慢慢繞著小鎮轉
      this.camYaw += dt * 0.05;
      this.camDist += (34 - this.camDist) * Math.min(1, dt * 2);
      this.player.update(dt);
      this.camp.update(dt, this.clockT);
    }
    // Q / E 轉鏡頭
    if (this.keys.has('q')) this.camYaw += dt * 1.8;
    if (this.keys.has('e')) this.camYaw -= dt * 1.8;

    updateDoors(this.town.doors, dt);
    updateZombies(this.zombies, dt, this.px, this.pz, this.col, this.rnd);
    this.updateSky();
    this.placeCamera(false, dt);
    this.updateCutaway(dt);
    if (this.playing) updateTreeCutaway(this.wilds, this.camera.position.x, this.camera.position.z, this.px, this.pz, dt);

    this.hudTimer += dt;
    if (this.hudTimer > 0.2) {
      this.hudTimer = 0;
      this.emitHud();
    }
  }

  private updatePlayer(dt: number) {
    let ix = 0;
    let iy = 0;
    const k = this.keys;
    if (k.has('w') || k.has('arrowup')) iy += 1;
    if (k.has('s') || k.has('arrowdown')) iy -= 1;
    if (k.has('a') || k.has('arrowleft')) ix -= 1;
    if (k.has('d') || k.has('arrowright')) ix += 1;
    let mag = Math.hypot(ix, iy);
    let run = k.has('shift');
    if (mag > 0) {
      ix /= mag;
      iy /= mag;
      mag = 1;
    } else if (Math.hypot(this.joy.x, this.joy.y) > 0.12) {
      ix = this.joy.x;
      iy = this.joy.y;
      mag = Math.min(1, Math.hypot(ix, iy));
      run = mag > 0.82;
      ix /= mag || 1;
      iy /= mag || 1;
    }
    const dead = this.surv.dead;
    if (dead || this.sleep) mag = 0;
    if (this.busy && mag > 0) {
      this.endBusy(); // 走開就取消
    }
    if (!canRun(this.surv)) run = false;
    const sf = speedFactor(this.surv);
    const target = mag > 0 ? (run ? RUN * sf : WALK * sf * Math.max(0.45, mag)) : 0;
    this.moveSpeed += (target - this.moveSpeed) * Math.min(1, dt * 10);
    if (mag > 0) {
      const fx = -Math.sin(this.camYaw);
      const fz = -Math.cos(this.camYaw);
      const rx = Math.cos(this.camYaw);
      const rz = -Math.sin(this.camYaw);
      const mx = rx * ix + fx * iy;
      const mz = rz * ix + fz * iy;
      const want = Math.atan2(mx, mz);
      let diff = want - this.prot;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      this.prot += diff * Math.min(1, dt * 12);
      const p = { x: this.px + mx * this.moveSpeed * dt, z: this.pz + mz * this.moveSpeed * dt };
      this.col.resolve(p, 0.38);
      this.px = p.x;
      this.pz = p.z;
    }
    if (this.busy) {
      this.busy.t += dt;
      if (this.busy.t >= this.busy.total) {
        const b = this.busy;
        this.endBusy();
        b.done();
        this.emitHud();
      }
    }
    this.hitT = Math.max(0, this.hitT - dt);
    if (!dead && !this.sleep && !this.busy && this.hitT <= 0) {
      const anim = this.moveSpeed > 4.4 ? 'Run' : this.moveSpeed > 0.4 ? 'Walk' : 'Idle';
      this.player.play(anim, 0.18, anim === 'Walk' ? Math.max(0.6, this.moveSpeed / 2.6) : 1);
    }
    this.player.group.position.set(this.px, 0, this.pz);
    this.player.group.rotation.y = this.prot;
    this.player.update(dt);

    // 附近可以互動的東西
    this.target = dead || this.sleep || this.busy ? this.target : this.findTarget();
    this.nearDoor = this.target?.kind === 'door' ? this.target.door : null;
  }

  private regrow() {
    const now = this.absHour();
    for (const [id, st] of this.nodeState) {
      if (st.regrowAt > now) continue;
      this.nodeState.delete(id);
      const n = this.wilds.gather[id];
      if (!n) continue;
      n.vis = 1;
      refreshNode(this.wilds, n);
    }
  }

  private isLit() {
    const h = this.hour;
    if (h >= 6 && h < 18.8) return true;
    if (this.nearBurningFire(8)) return true;
    for (const l of this.town.lamps) {
      const p = l.pool.position;
      if (Math.abs(p.x - this.px) < 6 && Math.abs(p.z - this.pz) < 6 && Math.hypot(p.x - this.px, p.z - this.pz) < 6) return true;
    }
    return false;
  }

  private survLitT = 0;
  private survLit = true;
  private updateSurvival(gdt: number) {
    const s = this.surv;
    if (s.dead) return;
    this.survLitT -= gdt;
    if (this.survLitT <= 0) {
      this.survLitT = 0.5;
      this.survLit = this.isLit();
    }
    const inside = !!this.houseAt(this.px, this.pz);
    const ctx = {
      moving: this.moveSpeed > 0.4,
      running: this.moveSpeed > 4.4,
      inside,
      nearFire: !!this.nearBurningFire(4),
      lit: this.survLit,
      hour: this.hour,
      sleep: this.sleep ? this.sleep.quality : 0,
    };
    // 睡覺時一幀可能跳很多秒，切小段算比較準
    let left = gdt;
    while (left > 0) {
      const step = Math.min(0.25, left);
      tickSurvival(s, step, ctx);
      left -= step;
    }
    if (this.sleep) {
      if (s.health < 25) this.wake('痛醒了，傷勢要先處理');
      else if (s.food < 8 || s.water < 8) this.wake('餓醒了／渴醒了');
      else if (s.energy >= 99 && this.hour >= 6 && this.hour < 20) this.wake('睡飽了，精神很好');
    }
    if (s.dead) {
      this.sleep = null;
      this.busy = null;
      this.player.showWeapon(null);
      this.player.play('Death', 0.3);
      clearSave();
      this.onDeath(s.cause, this.day);
      this.emitHud();
    }
  }

  private updateSky() {
    const s = sampleSky(this.hour, this.sky);
    (this.scene.fog as THREE.FogExp2).color.copy(s.fog);
    (this.scene.fog as THREE.FogExp2).density = s.density;
    this.scene.background = s.sky;
    this.sunLight.color.copy(s.sunColor);
    this.sunLight.intensity = s.sun;
    this.hemi.intensity = s.hemi;
    this.sunLight.position.set(this.px + s.dir.x * 60, s.dir.y * 60, this.pz + s.dir.z * 60);
    this.sunLight.target.position.set(this.px, 0, this.pz);
    const lamps = s.lamps;
    for (const l of this.town.lamps) {
      (l.bulb.material as THREE.MeshStandardMaterial).emissiveIntensity = lamps * 2.5;
      (l.pool.material as THREE.MeshBasicMaterial).opacity = lamps * 0.55;
      l.pool.visible = lamps > 0.02;
    }
  }

  private placeCamera(snap: boolean, dt = 0) {
    const tx = this.px;
    const tz = this.pz;
    const want = new THREE.Vector3(tx, 1.2, tz);
    if (snap) this.camTarget.copy(want);
    else this.camTarget.lerp(want, Math.min(1, dt * 8));
    const horiz = Math.cos(this.camPitch) * this.camDist;
    const y = Math.sin(this.camPitch) * this.camDist;
    this.camera.position.set(this.camTarget.x + Math.sin(this.camYaw) * horiz, this.camTarget.y + y, this.camTarget.z + Math.cos(this.camYaw) * horiz);
    this.camera.lookAt(this.camTarget);
  }

  private ray = new THREE.Ray();
  private tmp = new THREE.Vector3();
  private head = new THREE.Vector3();
  private updateCutaway(dt: number) {
    this.head.set(this.px, 1.2, this.pz);
    const dist = this.camera.position.distanceTo(this.head);
    this.ray.origin.copy(this.camera.position);
    this.ray.direction.copy(this.head).sub(this.camera.position).normalize();
    for (const h of this.town.houses) {
      const sp = h.spec;
      const inside = this.playing && Math.abs(this.px - sp.x) < sp.w / 2 && Math.abs(this.pz - sp.z) < sp.d / 2;
      let occl = false;
      if (this.playing && !inside) {
        const hit = this.ray.intersectBox(h.bounds, this.tmp);
        occl = !!hit && this.camera.position.distanceTo(hit) < dist - 0.3;
      }
      const target = inside || occl ? 1 : 0;
      if (h.cut !== target) {
        h.cut += Math.sign(target - h.cut) * Math.min(Math.abs(target - h.cut), dt * 4);
        h.walls.scale.y = 1 - h.cut * 0.72;
        h.roof.visible = h.cut < 0.5;
      }
    }
  }

  private emitHud() {
    const ph = phaseOf(this.hour);
    let place = regionName(this.px, this.pz);
    for (const h of this.town.houses) {
      if (Math.abs(this.px - h.spec.x) < h.spec.w / 2 && Math.abs(this.pz - h.spec.z) < h.spec.d / 2) place = `小鎮・${h.spec.name}`;
    }
    this.onHud({
      day: this.day,
      clock: clockText(this.hour),
      phase: PHASE_LABEL[ph],
      phaseId: ph,
      place,
      action: this.surv.dead || this.sleep || this.busy ? null : this.actionInfo(this.target),
      running: this.moveSpeed > 4.4,
      surv: structuredClone(this.surv),
      statuses: statuses(this.surv),
      busy: this.busy ? { label: this.busy.label, p: Math.min(1, this.busy.t / this.busy.total) } : null,
      sleeping: !!this.sleep,
      stations: { workbench: this.stations().has('workbench'), fire: this.stations().has('fire') },
      camp: this.campInfo(),
    });
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onHidden);
    window.removeEventListener('pagehide', this.onPageHide);
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

export { readSave };
