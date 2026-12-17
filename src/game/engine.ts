import * as THREE from 'three';
import { AnimatedCharacter } from './character';
import { CollisionWorld } from './collision';
import { PHASE_LABEL, SECONDS_PER_HOUR, clockText, newSky, phaseOf, sampleSky } from './daynight';
import { START_POS, WORLD_HALF, regionName } from './layout';
import { QUALITY_SPECS, QUALITY_OPTIONS, qualityStore, type Quality } from './quality';
import { prefStore } from './prefs';
import { mulberry32 } from './rng';
import { readSave, writeSave, type SaveData } from './save';
import { BOARD_HP, DOOR_HP, MAX_BOARDS, WIN_HP, buildTown, showBoards, updateDoors, type Door, type House, type Town, type Win } from './town';
import { buildWilds, updateTreeCutaway, type Wilds } from './wilds';
import { Zombie, defaultZombieSpawns, hurtZombie, respawnSpots, updateZombies, type Noise, type Portal, type ZombieWorld } from './zombies';
import { Shade, updateShades, type ShadeWorld } from './shadows';
import { WEAPONS, WEAPON_NAME, weaponOf, type Weapon } from './weapons';
import { Camp, FIRE_MAX, FUEL_VALUE, type StructKind, type Structure } from './camp';
import { RECIPES, ROAST, craft as doCraft, cookResult, type Station } from './crafting';
import { GATHER, gatherReach } from './gather';
import { itemDef } from './items';
import { SPOTS, rollLoot, spotReach, type Spot } from './loot';
import {
  PART_IDS,
  PART_NAME,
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
  rollZombieInfection,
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
  type WoundType,
} from './survival';
import { zombieInfo } from './guide';
import { cleanName, DEFAULT_HERO, heroOf, type HeroId } from './heroes';
import { cleanLook, type Look } from './look';
import { nearestNode, refreshNode, type ResourceNode } from './wilds';
import { clearSave } from './save';
import { Weather, WEATHER_ICON, WEATHER_LABEL, tintSky, type WeatherKind } from './weather';
import { sound, type Sfx, type Track } from '../audio/sound';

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

export interface WeaponHud {
  id: string;
  icon: string;
  name: string;
  gun: boolean;
  mag: number;
  magMax: number;
  reserve: number;
  reloading: number;
}

export interface LightHud {
  kind: 'flashlight' | 'torch';
  on: boolean;
  /** 剩多少（0–1）*/
  pct: number;
}

export interface HudState {
  day: number;
  name: string;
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
  // ---- 第三階段 ----
  weapon: WeaponHud;
  light: LightHud | null;
  /** 第二個按鈕：釘木板 */
  board: ActionInfo | null;
  /** 附近正在追你的殭屍 */
  threat: number;
  /** 被打中的次數（畫面閃紅用）*/
  hits: number;
  /** 暗影怪現形中 */
  shades: number;
  // ---- 第四階段 ----
  weather: WeatherKind;
  weatherLabel: string;
  weatherIcon: string;
  /** 現在放哪一首 */
  music: Track;
}

export type PanelRequest = { kind: 'camp' } | { kind: 'craft' } | { kind: 'body' };

type Target =
  | { kind: 'door'; door: Door }
  | { kind: 'spot'; spot: Spot }
  | { kind: 'node'; node: ResourceNode }
  | { kind: 'struct'; s: Structure }
  | { kind: 'win'; w: Win };

interface Busy {
  label: string;
  t: number;
  total: number;
  done: () => void;
  /** 做到一半時（敲釘子的聲音）*/
  tick?: (t: number) => void;
}

const PART_WEIGHTS: [PartId, number][] = [
  ['l_forearm', 18],
  ['r_forearm', 18],
  ['l_upper_arm', 8],
  ['r_upper_arm', 8],
  ['neck', 7],
  ['head', 4],
  ['torso', 12],
  ['groin', 2],
  ['l_thigh', 5],
  ['r_thigh', 5],
  ['l_shin', 6],
  ['r_shin', 6],
  ['l_foot', 1],
  ['r_foot', 1],
];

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
  private shadeMsgT = -99;
  private hitT = 0;
  onToast: (text: string, tone?: 'good' | 'bad' | 'info', ms?: number) => void = () => {};
  onPanel: (p: PanelRequest) => void = () => {};
  onDeath: (cause: string, day: number) => void = () => {};

  // ---- 第三階段：威脅與光照 ----
  private noises: Noise[] = [];
  private shades: Shade[] = [];
  private atkT = 0;
  private swing: { w: Weapon; t: number } | null = null;
  private reloadT: { id: string; t: number; total: number } | null = null;
  private stepT = 0;
  private spawnDay = 1;
  private hits = 0;
  private warnT = 0;
  private flash = new THREE.SpotLight(0xfff1d6, 0, 30, 0.44, 0.5, 1.1);
  private torchLight = new THREE.PointLight(0xff9a3c, 0, 13, 1.4);
  private torchMesh = new THREE.Group();
  private muzzle = new THREE.PointLight(0xffc070, 0, 14, 1.5);
  private muzzleT = 0;
  private shake = 0;
  private zworld!: ZombieWorld;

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
    this.setHero(DEFAULT_HERO);
    // 手電筒：從胸口往前照
    this.flash.position.set(0, 1.35, 0.25);
    this.flash.target.position.set(0, 0.2, 9);
    this.player.group.add(this.flash, this.flash.target);
    // 火把：拿在右手
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.55, 6), new THREE.MeshStandardMaterial({ color: 0x5a3a20, roughness: 0.9 }));
    const flame = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.22, 8), new THREE.MeshBasicMaterial({ color: 0xffb040 }));
    flame.position.y = 0.36;
    flame.name = 'flame';
    this.torchMesh.add(stick, flame);
    this.torchMesh.position.set(-0.32, 1.05, 0.28);
    this.torchMesh.rotation.x = 0.35;
    this.torchMesh.visible = false;
    this.torchLight.position.set(-0.32, 1.6, 0.3);
    this.player.group.add(this.torchMesh, this.torchLight);
    this.muzzle.position.set(0.15, 1.3, 0.7);
    this.player.group.add(this.muzzle);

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

    this.zworld = this.makeZombieWorld();
    this.weather = new Weather(this.scene, this.rnd);
    this.weather.density = QUALITY_SPECS[qualityStore.get()].particles;
    this.weather.onThunder = (d) => {
      if (this.playing) sound.sfx('thunder', d / 30);
    };
    this.weather.onChange = (k) => {
      if (!this.playing) return;
      const msg: Partial<Record<WeatherKind, string>> = {
        rain: '開始下雨了。雨聲會蓋過腳步聲，但在外面會變冷',
        storm: '暴風雨來了！外面很冷，找地方躲',
        fog: '起霧了，看不遠，殭屍也看不清楚你',
        clear: '天氣放晴了',
      };
      if (msg[k]) this.toast(msg[k]!, k === 'storm' ? 'bad' : 'info');
    };
    this.spawnZombies(defaultZombieSpawns());
    this.placeCamera(true);
    // 測試用：在主控台可以用 __duskfall 看狀態
    (window as unknown as { __duskfall: Engine }).__duskfall = this;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  // ---------- 開始／存檔 ----------
  /** 現在的主角外型和名字 */
  heroId: HeroId = DEFAULT_HERO;
  heroName = heroOf(DEFAULT_HERO).name;
  /** 玩家自己的打扮 */
  heroLook: Look | undefined;

  /** 換主角外型：手電筒、火把這些掛在身上的東西搬到新模型上 */
  setHero(id: HeroId, name?: string, look?: Look) {
    const h = heroOf(id);
    this.heroName = cleanName(name, h);
    const dress = cleanLook(look);
    if (this.player && this.heroId === h.id) {
      if (JSON.stringify(dress ?? {}) !== JSON.stringify(this.heroLook ?? {})) this.player.setLook(dress ?? {}, h.colors);
      this.heroLook = dress;
      return;
    }
    this.heroId = h.id;
    this.heroLook = dress;
    const old = this.player;
    const next = new AnimatedCharacter(h.model, h.height, { body: h.body, look: dress, colors: h.colors });
    if (old) {
      for (const c of [...old.group.children]) if (c !== old.model) next.group.add(c);
      next.group.position.copy(old.group.position);
      next.group.rotation.copy(old.group.rotation);
      this.scene.remove(old.group);
      old.dispose();
    }
    this.player = next;
    this.scene.add(next.group);
    next.play('Idle', 0);
  }

  start(save: SaveData | null, pick?: { id: HeroId; name: string; look?: Look }) {
    if (save) this.setHero(heroOf(save.hero?.id).id, save.hero?.name, save.hero?.look);
    else if (pick) this.setHero(pick.id, pick.name, pick.look);
    if (save) {
      this.day = save.day;
      this.hour = save.hour;
      this.px = save.player.x;
      this.pz = save.player.z;
      this.prot = save.player.rot;
      this.camYaw = save.camYaw;
      this.camDist = Math.min(MAX_DIST, Math.max(MIN_DIST, save.camDist || 15));
      this.resetWorld();
      for (const d of this.town.doors) d.open = !!save.doors[d.id];
      this.spawnZombies(save.zombies.length ? (save.zombies as { kind: Zombie['kind']; x: number; z: number; hp?: number }[]) : defaultZombieSpawns());
      for (const d of this.town.doors) {
        const st = save.doorState?.[d.id];
        if (st) [d.hp, d.bar, d.bhp, d.broken] = st;
        this.refreshPortal({ kind: 'door', d });
      }
      for (const w of this.town.windows) {
        const st = save.winState?.[w.id];
        if (st) [w.hp, w.bar, w.bhp, w.broken] = st;
        this.refreshPortal({ kind: 'win', w });
      }
      this.spawnDay = save.spawnDay ?? save.day;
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
      this.weather.reset(save.weather as { kind: WeatherKind; left: number } | undefined);
    } else {
      this.weather.reset(null);
      this.resetWorld();
      this.surv = newSurvivor();
      this.day = 1;
      this.hour = 7;
      this.px = START_POS.x;
      this.pz = START_POS.z;
      this.prot = Math.PI;
      this.camYaw = 0.35;
      this.camDist = 15;
      this.spawnDay = 1;
      this.spawnZombies(defaultZombieSpawns());
    }
    this.busy = null;
    this.sleep = null;
    this.swing = null;
    this.reloadT = null;
    this.noises = [];
    this.hits = 0;
    for (const sh of this.shades) {
      this.scene.remove(sh.char.group);
      sh.dispose();
    }
    this.shades = [];
    this.playing = true;
    this.player.play('Idle', 0);
    this.placeCamera(true);
    this.save();
    this.emitHud();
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
    for (const d of this.town.doors) {
      d.open = false;
      d.hp = DOOR_HP;
      d.bar = 0;
      d.bhp = 0;
      d.broken = false;
      this.refreshPortal({ kind: 'door', d });
    }
    for (const w of this.town.windows) {
      w.hp = WIN_HP;
      w.bar = 0;
      w.bhp = 0;
      w.broken = false;
      this.refreshPortal({ kind: 'win', w });
    }
  }

  /** 門窗的樣子跟著狀態更新：木板、破玻璃、撞壞的門 */
  private refreshPortal(p: Portal) {
    if (p.kind === 'door') {
      showBoards(p.d.boards, p.d.bar);
      p.d.pivot.visible = !p.d.broken;
    } else {
      showBoards(p.w.boards, p.w.bar);
      p.w.glass.visible = !p.w.broken;
    }
  }

  /** 遊戲開始後經過的小時數（長回來用）*/
  private absHour() {
    return (this.day - 1) * 24 + this.hour;
  }

  /** 停止遊戲；save = false 就不存（回到上次自動存檔） */
  stop(save = true) {
    if (this.playing && save) this.save();
    this.playing = false;
  }

  save(): boolean {
    if (!this.playing) return false;
    const doors: Record<string, boolean> = {};
    this.town.doors.forEach((d) => (doors[d.id] = d.open));
    if (this.surv.dead) return false;
    const containers: Record<string, Slot[]> = {};
    this.containers.forEach((v, k) => (containers[k] = v));
    const doorState: Record<string, [number, number, number, boolean]> = {};
    for (const d of this.town.doors) if (d.hp < DOOR_HP || d.bar || d.broken) doorState[d.id] = [Math.round(d.hp), d.bar, Math.round(d.bhp), d.broken];
    const winState: Record<string, [number, number, number, boolean]> = {};
    for (const w of this.town.windows) if (w.hp < WIN_HP || w.bar || w.broken) winState[w.id] = [Math.round(w.hp), w.bar, Math.round(w.bhp), w.broken];
    const ok = writeSave({
      v: 5,
      hero: { id: this.heroId, name: this.heroName, look: this.heroLook },
      savedAt: Date.now(),
      day: this.day,
      hour: this.hour,
      player: { x: this.px, z: this.pz, rot: this.prot },
      camYaw: this.camYaw,
      camDist: this.camDist,
      doors,
      zombies: this.zombies.filter((z) => z.alive && !z.gone).map((z) => ({ kind: z.kind, x: Math.round(z.x * 10) / 10, z: Math.round(z.z * 10) / 10, hp: Math.round(z.hp) })),
      surv: this.surv,
      nodes: [...this.nodeState.entries()].map(([id, v]) => [id, v.left, Math.round(v.regrowAt * 100) / 100]),
      containers,
      camp: this.camp.toSave(),
      doorState,
      winState,
      spawnDay: this.spawnDay,
      weather: this.weather.toSave(),
    });
    if (ok) this.lastSaveAt = Date.now();
    return ok;
  }

  private spawnZombies(list: { kind: Zombie['kind']; x: number; z: number; hp?: number }[]) {
    for (const z of this.zombies) {
      this.scene.remove(z.char.group);
      z.char.dispose();
    }
    this.zombies = [];
    this.addZombies(list);
  }

  private addZombies(list: { kind: Zombie['kind']; x: number; z: number; hp?: number }[]) {
    for (const s of list) {
      const z = new Zombie(s.kind, s.x, s.z, this.rnd, s.hp);
      this.scene.add(z.char.group);
      this.zombies.push(z);
    }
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
    if (this.weather) this.weather.density = s.particles;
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
    if (k === 'j' && !e.repeat) this.attack();
    if (k === 'r' && !e.repeat) this.reload();
    if (k === 'l' && !e.repeat) this.toggleLight();
    if (k === 'g' && !e.repeat) this.pressBoard();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  };
  private onKeyUp = (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase());
  private onBlur = () => this.keys.clear();
  private click: { id: number; x: number; y: number; t: number } | null = null;
  private onPointerDown = (e: PointerEvent) => {
    this.drag.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // 滑鼠左鍵點一下（沒拖曳）= 攻擊
    if (e.pointerType === 'mouse' && e.button === 0) this.click = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
    this.renderer.domElement.setPointerCapture?.(e.pointerId);
    if (this.drag.size === 2) this.pinchDist = this.pointerSpread();
  };
  private onPointerMove = (e: PointerEvent) => {
    const p = this.drag.get(e.pointerId);
    if (!p) return;
    if (this.drag.size === 1) {
      const k = prefStore.prefs.camSens;
      this.camYaw -= (e.clientX - p.x) * 0.008 * k;
      this.camPitch = Math.min(1.25, Math.max(0.55, this.camPitch + (e.clientY - p.y) * 0.004 * k));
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
    const c = this.click;
    if (c && c.id === e.pointerId && performance.now() - c.t < 280 && Math.hypot(e.clientX - c.x, e.clientY - c.y) < 7) this.attack();
    this.click = null;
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
  /** 上次存檔是幾秒前 */
  get savedAgo() {
    return this.lastSaveAt ? Math.round((Date.now() - this.lastSaveAt) / 1000) : -1;
  }
  private lastSaveAt = 0;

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
  private toast(text: string, tone: 'good' | 'bad' | 'info' = 'info', ms?: number) {
    this.onToast(text, tone, ms);
  }

  // ---------- 殭屍圖鑑：第一次遇到某種殭屍時介紹一下 ----------
  private seenZombies: Set<string> = (() => {
    try {
      return new Set<string>(JSON.parse(localStorage.getItem('duskfall-3d:seen-zombies') || '[]'));
    } catch {
      return new Set<string>();
    }
  })();
  private checkNewZombies() {
    for (const z of this.zombies) {
      if (!z.alive || z.gone || this.seenZombies.has(z.kind)) continue;
      if (Math.hypot(z.x - this.px, z.z - this.pz) > (z.alert ? 16 : 11)) continue;
      const info = zombieInfo(z.kind);
      if (!info) continue;
      this.seenZombies.add(z.kind);
      try {
        localStorage.setItem('duskfall-3d:seen-zombies', JSON.stringify([...this.seenZombies]));
      } catch {
        /* 記不住就下次再介紹 */
      }
      this.toast(`${info.icon} 第一次遇到「${info.name}」：${info.short}`, 'info', 6500);
      return;
    }
  }

  // ---------- 提示建議（玩家在設定打開才有） ----------
  private hintTimer = 25;
  private lastHint = '';
  /** 照現在的情況，給最該做的幾件事 */
  advice(): { key: string; text: string }[] {
    const s = this.surv;
    const out: { key: string; text: string }[] = [];
    if (s.dead) return out;
    const has = (id: string) => hasItem(s, id);
    const owned = (cat: string) => s.inv.find((x) => itemDef(x.id).cat === cat && x.n > 0);
    const st = new Set(statuses(s).map((x) => x.id));
    const ph = phaseOf(this.hour);
    const inside = !!this.houseAt(this.px, this.pz);
    const chasing = this.zombies.some((z) => z.alive && z.alert && Math.hypot(z.x - this.px, z.z - this.pz) < 20);
    if (st.has('bleed'))
      out.push({
        key: 'bleed',
        text: has('rag') || has('bandage') ? '你在流血：打開 🩺 身體，用布條或繃帶包紮流血的部位。' : '你在流血：要布條或繃帶。起點小屋的浴室藥櫃、社區診所找得到；衣服布料也能做布條。',
      });
    if (chasing)
      out.push({ key: 'chase', text: inside ? '殭屍在追你：站在門邊按「關門」，或把門窗釘上木板。' : '殭屍在追你：跑進最近的屋子關門，或拿武器正面打。肋骨怪很快，用走的會被追上。' });
    if (s.water < 30) {
      const d = owned('drink');
      out.push({
        key: 'water',
        text: d ? `口渴了：背包裡有${itemDef(d.id).name}，打開 🎒 喝掉。` : has('bottle') ? '口渴了：帶空瓶去小鎮西北的水塔或北邊農舍的雨水桶裝水，生水最好煮過再喝。' : '口渴了：街角雜貨店、冰箱找得到礦泉水；喝完會留下空瓶，可以拿去裝水。',
      });
    }
    if (s.food < 30) {
      const f = owned('food');
      out.push({ key: 'food', text: f ? `肚子餓了：背包裡有${itemDef(f.id).name}，打開 🎒 吃掉。` : '肚子餓了：街角雜貨店和廚房有罐頭、餅乾；荒野的灌木叢有野莓。' });
    }
    if ((ph === 'dusk' || ph === 'night') && !inside)
      out.push({ key: 'dark', text: ph === 'dusk' ? '天快黑了：回到屋裡關好門，準備手電筒或生一堆營火。' : '晚上在外面很危險：殭屍更快，又看不清楚。打開手電筒，盡快回到屋裡。' });
    else if (ph === 'night' && !s.light && (has('flashlight') || has('torch')))
      out.push({ key: 'light', text: `太暗了：按 ${this.touchHint('🔦', 'L')} 打開照明，理智比較不會掉。` });
    if (st.has('cold')) out.push({ key: 'cold', text: '好冷：躲進屋裡、離開雨，或靠近營火取暖。' });
    if (st.has('energy')) out.push({ key: 'energy', text: '累了：找張床睡覺（起點小屋、診所、民宅都有），睡前把門關好。' });
    if (st.has('sanity')) out.push({ key: 'sanity', text: '理智偏低：吃巧克力、喝安神花茶、待在營火旁，或白天好好睡一覺。' });
    if (st.has('infect')) out.push({ key: 'infect', text: '傷口發炎了：用酒精消毒，嚴重時吃抗生素（社區診所有）。' });
    if (!s.equip && !owned('weapon') && !has('knife') && !has('stone_axe'))
      out.push({ key: 'weapon', text: '手上沒有武器：起點小屋的流理台可能有小刀；也可以撿 2 根細枝和 1 塊燧石做石斧。' });
    if (!out.length) out.push({ key: 'idle', text: '目前沒有急事：打開 🗺️ 全圖，挑一間還沒搜完的房子去找物資。' });
    return out;
  }
  private touchHint(touch: string, key: string) {
    return matchMedia('(pointer: coarse)').matches ? touch : key;
  }
  /** 玩家按 💡：說最該做的事 */
  hintNow() {
    const a = this.advice();
    this.lastHint = a[0]?.key ?? '';
    this.hintTimer = 45;
    this.toast(`💡 ${a[0]?.text ?? ''}`, 'info', 7000);
  }
  private autoHint(dt: number) {
    if (!prefStore.prefs.hints) return;
    this.hintTimer -= dt;
    if (this.hintTimer > 0) return;
    this.hintTimer = 8;
    const a = this.advice().filter((x) => x.key !== 'idle');
    if (!a.length || a[0].key === this.lastHint) return;
    this.lastHint = a[0].key;
    this.hintTimer = 50;
    this.toast(`💡 ${a[0].text}`, 'info', 7000);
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
      // 開著的門：走過去之後回頭，優先給「關門」
      if (dist < 2.3) consider({ kind: 'door', door: d }, d.open && !d.broken && dist < 2 ? dist - 0.6 : dist + 0.25);
    }
    for (const w of this.town.windows) {
      if (Math.abs(w.pos.x - px) > 2.5 || Math.abs(w.pos.z - pz) > 2.5) continue;
      const dist = Math.hypot(w.pos.x - px, w.pos.z - pz);
      if (dist < 1.9) consider({ kind: 'win', w }, dist + 0.6);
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
        if (t.door.bar > 0) return { icon: '🪚', label: `拆木板（${t.door.bar} 塊）`, enabled: true };
        if (t.door.broken) return { icon: '🚪', label: '門被撞壞了', enabled: false };
        return { icon: '🚪', label: t.door.open ? '關門' : '開門', enabled: true };
      case 'win':
        if (t.w.bar > 0) return { icon: '🪚', label: `拆木板（${t.w.bar} 塊）`, enabled: true };
        if (t.w.broken) return { icon: '🪟', label: '爬過破窗', enabled: true };
        return { icon: '🪟', label: '窗戶', enabled: false };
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
        if (sp.kind === 'water') return hasItem(s, 'bottle') ? { icon: '🫙', label: `${sp.name}裝水`, enabled: true } : { icon: '🫙', label: `${sp.name}裝水（要空水瓶）`, enabled: false };
        if (sp.kind === 'bed') return { icon: '🛏️', label: '睡覺', enabled: true };
        if (sp.kind === 'workbench') return { icon: '🔨', label: sp.name, enabled: true };
        if (sp.kind === 'locked') {
          const left = this.containers.get(sp.id);
          if (left) return left.length ? { icon: '🔍', label: `搜${sp.name}`, enabled: true } : { icon: '📦', label: `${sp.name}（空了）`, enabled: false };
          if (hasItem(s, 'crowbar')) return { icon: '🪛', label: `撬開${sp.name}`, enabled: true };
          return { icon: '🔒', label: `${sp.name}（鎖著）`, enabled: false };
        }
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
        if (t.door.bar > 0) return this.unboard({ kind: 'door', d: t.door });
        if (t.door.broken) return;
        t.door.open = !t.door.open;
        if (!t.door.open && !this.closedOnce) {
          this.closedOnce = true;
          this.toast('門關上了：殭屍要撞一陣子才進得來，再按一次就打開', 'info');
        }
        this.play('door');
        this.noise(t.door.pos.x, t.door.pos.z, 4);
        return;
      case 'win':
        if (t.w.bar > 0) return this.unboard({ kind: 'win', w: t.w });
        if (t.w.broken) return this.climbWindow(t.w);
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
          if (!hasItem(s, 'bottle')) return this.toast('要有空水瓶才能裝水：喝完礦泉水會留下空瓶，廚房和車裡也找得到', 'info');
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
        if (sp.kind === 'locked') {
          if (this.containers.has(sp.id)) return this.search(sp);
          if (!hasItem(s, 'crowbar')) return this.toast('箱子鎖住了，要找撬棍才打得開（修車廠、工作坊可能有）', 'info');
          this.prot = Math.atan2(sp.x - this.px, sp.z - this.pz);
          this.noise(sp.x, sp.z, 10);
          this.startBusy(`撬開${sp.name}`, 2.4, 'Duck', () => {
            this.containers.set(sp.id, rollLoot(sp));
            this.noise(sp.x, sp.z, 12);
            this.toast(`撬開了${sp.name}！`, 'good');
            this.search(sp, true);
          });
          return;
        }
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
    if (t.kind === 'spot' && t.spot.kind === 'water') return this.toast('要有空水瓶才能裝水：喝完礦泉水會留下空瓶，廚房和車裡也找得到', 'info');
    if (t.kind === 'spot' && (t.spot.kind === 'container' || (t.spot.kind === 'locked' && this.containers.has(t.spot.id)))) return this.toast('這裡已經搜光了', 'info');
    if (t.kind === 'spot' && t.spot.kind === 'locked') return this.toast('箱子鎖住了，要找撬棍才打得開（修車廠、工作坊可能有）', 'info');
    if (t.kind === 'win') return this.toast('窗戶可以用鐵鎚＋木板＋鐵釘封起來（按 🔨 釘木板）', 'info');
    if (t.kind === 'door' && t.door.broken) return this.toast('門被撞壞了，可以用木板把門口釘起來', 'info');
  }

  pressAction() {
    if (!this.playing) return;
    if (this.sleep || this.busy) return this.interact();
    const info = this.actionInfo(this.target);
    if (this.target && info && !info.enabled) return this.explainDisabled(this.target);
    this.interact();
  }

  private startBusy(label: string, time: number, anim: string, done: () => void, model: string | null = anim === 'Slash' ? 'Axe' : null, tick?: (t: number) => void) {
    this.busy = { label, t: 0, total: time, done, tick };
    this.moveSpeed = 0;
    this.swing = null;
    this.reloadT = null;
    this.player.showWeapon(model);
    this.player.play(anim, 0.15, anim === 'Duck' ? 1.4 : 1);
  }

  private endBusy() {
    this.busy = null;
    this.player.showWeapon(weaponOf(this.surv.equip).model);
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
      this.play(g.tool ? 'chop' : 'pickup');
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

  private search(sp: Spot, now = false) {
    const run = (label: string, t: number, anim: string, done: () => void) => (now ? done() : this.startBusy(label, t, anim, done));
    run(`搜${sp.name}`, sp.id.startsWith('car:') ? 1.2 : 0.8, 'Duck', () => {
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
      this.play('pickup');
      this.toast(`找到 ${got.join('、')}${rest.length ? '（背包滿了，剩下的留著）' : ''}`, 'good');
    });
  }

  private hurt(part: PartId, type: 'scratch' | 'laceration' | 'bite', text: string) {
    inflictWound(this.surv, part, type);
    // 正在揮武器就不打斷，讓玩家能還手
    if (!this.swing) {
      this.hitT = 0.6;
      this.player.playOnce('HitReact', 0.1);
    }
    this.toast(`${text}（打開 🩺 身體處理）`, 'bad');
  }

  // ---------- 第三階段：聲音、殭屍、戰鬥、門窗、照明 ----------

  /** 發出聲音：附近的殭屍會過來看 */
  private noise(x: number, z: number, r: number) {
    this.noises.push({ x, z, r: r * this.weather.hearFactor(), t: 0.6 });
  }

  private isNight() {
    return this.hour >= 19.5 || this.hour < 5.5;
  }

  private makeZombieWorld(): ZombieWorld {
    const eng = this;
    return {
      col: this.col,
      px: 0,
      pz: 0,
      pHouse: null,
      hidden: false,
      sight: 16,
      night: false,
      speedMul: prefStore.prefs.zombieSpeed,
      noises: this.noises,
      houseAt: (x, z) => this.houseAt(x, z),
      rnd: this.rnd,
      hitPlayer: (zb) => eng.zombieHit(zb),
      bang: (zb, p) => eng.zombieBang(zb, p),
      climbed: (_zb, w) => {
        if (Math.hypot(w.pos.x - eng.px, w.pos.z - eng.pz) < 20) eng.toast('有殭屍從破窗爬進來了！', 'bad');
      },
    };
  }

  private pickPart(): PartId {
    let total = 0;
    for (const [, w] of PART_WEIGHTS) total += w;
    let r = this.rnd() * total;
    for (const [p, w] of PART_WEIGHTS) {
      r -= w;
      if (r <= 0) return p;
    }
    return 'torso';
  }

  /** 殭屍的攻擊打到玩家 */
  private zombieHit(zb: Zombie) {
    const s = this.surv;
    if (s.dead) return;
    if (this.sleep) this.wake();
    if (this.busy) this.endBusy();
    // 跑步中比較容易閃開
    const dodge = this.moveSpeed > 4.4 ? 0.4 : 0.18;
    if (this.rnd() < dodge) {
      if (this.warnT <= 0) this.toast('閃開了殭屍的攻擊', 'info');
      this.warnT = 2;
      return;
    }
    this.hits++;
    this.play('hurt');
    this.shake = 0.35;
    s.sanity = Math.max(0, s.sanity - 2.5);
    // 不是每一下都會留下傷口：大多是被推、被打到，有時才會抓傷或咬到
    if (this.rnd() < 0.42) {
      const part = this.pickPart();
      const r = this.rnd();
      const type: WoundType = r < 0.55 ? 'scratch' : r < 0.82 ? 'laceration' : 'bite';
      s.health = Math.max(0, s.health - (type === 'bite' ? 7 : type === 'laceration' ? 5 : 3.5) * zb.dmg);
      rollZombieInfection(s, type, this.rnd);
      const verb = type === 'bite' ? '咬傷' : type === 'laceration' ? '撕開一道傷口' : '抓傷';
      this.hurt(part, type, `${PART_NAME[part]}被殭屍${verb}了！`);
    } else {
      s.health = Math.max(0, s.health - 3 * zb.dmg);
      if (!this.swing) {
        this.hitT = 0.6;
        this.player.playOnce('HitReact', 0.1);
      }
      this.changed();
      if (this.warnT <= 0) {
        this.toast('被殭屍打了一下！', 'bad');
        this.warnT = 5;
      }
    }
    if (s.health <= 0) this.die('被殭屍咬死了');
  }

  /** 殭屍撞門、拍窗 */
  private zombieBang(zb: Zombie, p: Portal) {
    const dmg = 12 * zb.dmg * (0.8 + this.rnd() * 0.4);
    const pos = p.kind === 'door' ? p.d.pos : p.w.pos;
    const near = Math.hypot(pos.x - this.px, pos.z - this.pz) < 22;
    this.noise(pos.x, pos.z, 9);
    this.play('bang', pos.x, pos.z);
    let msg = '';
    if (p.kind === 'win' && !p.w.broken) {
      p.w.hp -= dmg;
      if (p.w.hp <= 0) {
        p.w.broken = true;
        this.play('glass', pos.x, pos.z);
        this.noise(pos.x, pos.z, 16);
        msg = '窗戶玻璃被打破了！';
      }
    } else {
      const o = p.kind === 'door' ? p.d : p.w;
      if (o.bar > 0) {
        o.bhp -= dmg;
        if (o.bhp <= 0) {
          o.bar--;
          o.bhp = o.bar > 0 ? BOARD_HP : 0;
          msg = o.bar > 0 ? `木板被撞斷一塊，還剩 ${o.bar} 塊` : '最後一塊木板也被撞斷了！';
        }
      } else if (p.kind === 'door') {
        p.d.hp -= dmg;
        if (p.d.hp <= 0) {
          p.d.broken = true;
          p.d.open = true;
          this.noise(pos.x, pos.z, 18);
          msg = '門被撞破了！';
        }
      }
    }
    this.refreshPortal(p);
    if (near) {
      if (this.sleep) this.wake('有東西在撞門窗，嚇醒了！');
      if (msg) this.toast(msg, 'bad');
      else if (this.warnT <= 0) {
        this.toast(p.kind === 'door' ? '有殭屍在撞門！' : '有殭屍在拍窗戶！', 'bad');
        this.warnT = 6;
      }
    }
  }

  /** 第二個按鈕：釘木板 */
  private boardTarget(): Portal | null {
    const t = this.target;
    if (!t) return null;
    if (t.kind === 'door' && (!t.door.open || t.door.broken || t.door.bar > 0)) return { kind: 'door', d: t.door };
    if (t.kind === 'win') return { kind: 'win', w: t.w };
    return null;
  }

  private boardInfo(): ActionInfo | null {
    const p = this.boardTarget();
    if (!p) return null;
    const bar = p.kind === 'door' ? p.d.bar : p.w.bar;
    if (bar >= MAX_BOARDS) return { icon: '🔨', label: '已經釘滿了', enabled: false };
    const s = this.surv;
    const ok = hasItem(s, 'hammer') && countItem(s, 'plank') >= 1 && countItem(s, 'nails') >= 1;
    return { icon: '🔨', label: `釘木板 ${bar}/${MAX_BOARDS}`, enabled: ok };
  }

  pressBoard() {
    if (!this.playing || this.surv.dead || this.sleep || this.busy) return;
    const p = this.boardTarget();
    const info = this.boardInfo();
    if (!p || !info) return;
    if (!info.enabled) {
      const s = this.surv;
      if (info.label === '已經釘滿了') return this.toast('最多釘三塊木板', 'info');
      const miss: string[] = [];
      if (!hasItem(s, 'hammer')) miss.push('鐵鎚');
      if (countItem(s, 'plank') < 1) miss.push('木板');
      if (countItem(s, 'nails') < 1) miss.push('鐵釘');
      return this.toast(`釘木板要：${miss.join('、')}（五金行找得到）`, 'info');
    }
    const pos = p.kind === 'door' ? p.d.pos : p.w.pos;
    if (p.kind === 'door' && p.d.open && !p.d.broken) p.d.open = false;
    this.prot = Math.atan2(pos.x - this.px, pos.z - this.pz);
    let hammered = 0;
    this.noise(pos.x, pos.z, 18);
    this.startBusy(
      '釘木板',
      2.6,
      'Slash',
      () => {
        const s = this.surv;
        if (!removeItem(s, 'plank', 1) || !removeItem(s, 'nails', 1)) return;
        const o = p.kind === 'door' ? p.d : p.w;
        o.bar = Math.min(MAX_BOARDS, o.bar + 1);
        o.bhp = BOARD_HP;
        this.play('board');
        this.refreshPortal(p);
        this.toast(`釘好一塊木板（${o.bar}/${MAX_BOARDS}）。敲打聲可能引來殭屍`, 'good');
      },
      null,
      (t) => {
        if (t > 1.2 && hammered === 0) {
          hammered = 1;
          this.play('board');
          this.noise(pos.x, pos.z, 18);
        }
      },
    );
  }

  private unboard(p: Portal) {
    const fast = hasItem(this.surv, 'crowbar');
    const pos = p.kind === 'door' ? p.d.pos : p.w.pos;
    this.prot = Math.atan2(pos.x - this.px, pos.z - this.pz);
    this.startBusy(fast ? '用撬棍拆木板' : '徒手拆木板', fast ? 1.2 : 3.2, 'Duck', () => {
      const o = p.kind === 'door' ? p.d : p.w;
      if (o.bar <= 0) return;
      o.bar--;
      o.bhp = o.bar > 0 ? BOARD_HP : 0;
      this.refreshPortal(p);
      const left = addItem(this.surv, 'plank', 1);
      this.noise(pos.x, pos.z, 6);
      this.toast(left ? '拆下一塊木板（背包滿了，丟在地上）' : '拆下一塊木板', 'info');
    });
  }

  /** 從破窗爬進爬出 */
  private climbWindow(w: Win) {
    const inside = !!this.houseAt(this.px, this.pz);
    const sgn = inside ? 1 : -1;
    this.prot = Math.atan2(-w.out.x * sgn, -w.out.z * sgn) + Math.PI;
    this.startBusy('爬窗', 1.1, 'Duck', () => {
      // 碎玻璃可能割傷
      if (this.rnd() < 0.15) this.hurt(this.rnd() < 0.5 ? 'l_forearm' : 'r_forearm', 'scratch', '爬窗時被碎玻璃刮到');
      this.px = w.pos.x + w.out.x * 1.0 * sgn;
      this.pz = w.pos.z + w.out.z * 1.0 * sgn;
      this.noise(this.px, this.pz, 5);
    });
  }

  // ---- 武器 ----
  equip(id: string | null) {
    const s = this.surv;
    if (id && !hasItem(s, id)) return;
    if (id && s.equip === id) id = null;
    s.equip = id;
    this.reloadT = null;
    this.player.showWeapon(weaponOf(id).model);
    this.toast(id ? `拿起了${WEAPON_NAME[id] ?? itemDef(id).name}` : '收起武器，改用拳頭', 'info');
    // 拿起空槍又有子彈：直接裝彈
    const w = weaponOf(id);
    if (w.kind === 'gun' && (s.mag[w.id] ?? 0) <= 0 && countItem(s, w.ammo!) > 0) this.reload();
    this.changed();
  }

  /** 前方扇形裡最近的殭屍 */
  private aimTarget(range: number, arc: number): Zombie | null {
    let best: Zombie | null = null;
    let bd = Infinity;
    const ph = this.houseAt(this.px, this.pz);
    for (const z of this.zombies) {
      if (!z.alive || z.gone) continue;
      const dx = z.x - this.px;
      const dz = z.z - this.pz;
      const d = Math.hypot(dx, dz);
      if (d > range) continue;
      let diff = Math.atan2(dx, dz) - this.prot;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      if (Math.abs(diff) > arc) continue;
      if (d > 1.2 && this.col.segmentBlocked(this.px, this.pz, z.x, z.z)) continue;
      if (d <= 1.2 && this.houseAt(z.x, z.z) !== ph) continue;
      const score = d + Math.abs(diff) * 2;
      if (score < bd) {
        bd = score;
        best = z;
      }
    }
    return best;
  }

  attack() {
    if (!this.playing || this.surv.dead || this.sleep) return;
    if (this.busy) return;
    if (this.atkT > 0 || this.swing || this.reloadT) return;
    const s = this.surv;
    if (s.equip && !hasItem(s, s.equip)) s.equip = null;
    const w = weaponOf(s.equip);
    if (w.kind === 'gun') return this.shoot(w);
    // 近戰：先轉向附近的殭屍
    const t = this.aimTarget(w.range + 1.2, 1.3) ?? this.aimTarget(w.range + 0.6, Math.PI);
    if (t) this.prot = Math.atan2(t.x - this.px, t.z - this.pz);
    else {
      const sh = this.nearestShade(w.range + 1);
      if (sh) this.prot = Math.atan2(sh.x - this.px, sh.z - this.pz);
    }
    this.swing = { w, t: w.windup };
    this.play('swing');
    this.atkT = w.cd;
    s.energy = Math.max(0, s.energy - 0.25);
    this.player.playOnce(w.anim, 0.06, w.anim === 'Punch' ? 1.5 : 1.35);
    this.hitT = Math.max(this.hitT, w.cd * 0.9);
  }

  private meleeHit(w: Weapon) {
    const s = this.surv;
    let hit = 0;
    let killed = 0;
    const tired = s.energy < 15 ? 0.7 : 1;
    for (const z of this.zombies) {
      if (!z.alive || z.gone) continue;
      const dx = z.x - this.px;
      const dz = z.z - this.pz;
      const d = Math.hypot(dx, dz);
      if (d > w.range + 0.3) continue;
      let diff = Math.atan2(dx, dz) - this.prot;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      if (Math.abs(diff) > w.arc) continue;
      if (this.houseAt(z.x, z.z) !== this.houseAt(this.px, this.pz) && this.col.segmentBlocked(this.px, this.pz, z.x, z.z)) continue;
      hit++;
      if (hurtZombie(z, w.dmg * tired * (0.85 + this.rnd() * 0.3), this.px, this.pz, w.knock ?? 0.3, this.zworld)) killed++;
    }
    for (const sh of this.shades) {
      if (sh.leaving || sh.alpha < 0.3) continue;
      if (Math.hypot(sh.x - this.px, sh.z - this.pz) > w.range + 0.6) continue;
      sh.hp--;
      hit++;
      if (sh.hp <= 0) {
        s.sanity = Math.min(100, s.sanity + 5);
        this.toast('暗影散掉了……', 'info');
      }
    }
    if (hit) {
      this.play('hit');
      this.noise(this.px, this.pz, w.noise);
      if (w.wear) {
        const r = useCharge(s, w.id);
        if (r === 'broke') {
          this.toast(`${itemDef(w.id).name}壞掉了`, 'bad');
          if (!hasItem(s, w.id)) this.equip(null);
        }
      }
    }
    if (killed) {
      this.play('zombieDie');
      this.toast(killed > 1 ? `打倒了 ${killed} 隻殭屍！` : '打倒了一隻殭屍', 'good');
    }
  }

  private shoot(w: Weapon) {
    const s = this.surv;
    const mag = s.mag[w.id] ?? 0;
    if (mag <= 0) {
      if (countItem(s, w.ammo!) > 0) return this.reload();
      this.atkT = 0.4;
      this.play('empty');
      return this.toast(`沒有${itemDef(w.ammo!).name}了`, 'bad');
    }
    s.mag[w.id] = mag - 1;
    this.atkT = w.cd;
    // 前方優先；前面沒有就轉向身邊最近的殭屍（手機上比較好打）
    const t = this.aimTarget(w.range, 0.75) ?? this.aimTarget(Math.min(w.range, 12), Math.PI);
    if (t) this.prot = Math.atan2(t.x - this.px, t.z - this.pz);
    this.player.group.rotation.y = this.prot;
    this.muzzleT = 0.07;
    this.play(w.pellets ? 'shotgun' : 'pistol');
    this.shake = w.pellets ? 0.3 : 0.15;
    this.noise(this.px, this.pz, w.noise);
    let killed = 0;
    if (w.pellets) {
      // 霰彈：前方錐形裡每隻殭屍都可能中好幾顆
      for (const z of this.zombies) {
        if (!z.alive || z.gone) continue;
        const dx = z.x - this.px;
        const dz = z.z - this.pz;
        const d = Math.hypot(dx, dz);
        if (d > w.range) continue;
        let diff = Math.atan2(dx, dz) - this.prot;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        if (Math.abs(diff) > w.arc + 0.25 / Math.max(1, d)) continue;
        if (this.col.segmentBlocked(this.px, this.pz, z.x, z.z)) continue;
        let n = 0;
        for (let i = 0; i < w.pellets; i++) if (this.rnd() < 0.92 - (d / w.range) * 0.7) n++;
        if (n && hurtZombie(z, n * w.dmg, this.px, this.pz, (w.knock ?? 0.5) * (n / w.pellets), this.zworld)) killed++;
      }
    } else if (t) {
      const d = Math.hypot(t.x - this.px, t.z - this.pz);
      if (this.rnd() < 0.96 - (d / w.range) * 0.4) {
        if (hurtZombie(t, w.dmg * (0.9 + this.rnd() * 0.25), this.px, this.pz, 0.25, this.zworld)) killed++;
      }
    }
    // 槍聲會把暗影嚇散
    for (const sh of this.shades) if (Math.hypot(sh.x - this.px, sh.z - this.pz) < 12) sh.hp--;
    if (killed) {
      this.play('zombieDie');
      this.toast(killed > 1 ? `打倒了 ${killed} 隻殭屍！` : '打倒了一隻殭屍', 'good');
    }
    else if (!t && !w.pellets && this.warnT <= 0) {
      this.toast('槍聲傳得很遠……', 'info');
      this.warnT = 4;
    }
    if (s.mag[w.id] === 0 && countItem(s, w.ammo!) > 0) this.reload();
  }

  reload() {
    const s = this.surv;
    const w = weaponOf(s.equip);
    if (w.kind !== 'gun' || this.reloadT || this.busy || s.dead) return;
    const mag = s.mag[w.id] ?? 0;
    if (mag >= w.mag!) return;
    if (countItem(s, w.ammo!) <= 0) return this.toast(`沒有${itemDef(w.ammo!).name}可以裝`, 'bad');
    this.reloadT = { id: w.id, t: 0, total: w.reload! };
    this.play('reload');
  }

  private finishReload() {
    const r = this.reloadT!;
    this.reloadT = null;
    const s = this.surv;
    const w = WEAPONS[r.id];
    if (!w || s.equip !== r.id) return;
    const mag = s.mag[w.id] ?? 0;
    const take = Math.min(w.mag! - mag, countItem(s, w.ammo!));
    if (take <= 0) return;
    removeItem(s, w.ammo!, take);
    s.mag[w.id] = mag + take;
    this.changed();
  }

  private nearestShade(r: number): Shade | null {
    let best: Shade | null = null;
    let bd = r;
    for (const sh of this.shades) {
      if (sh.leaving || sh.alpha < 0.3) continue;
      const d = Math.hypot(sh.x - this.px, sh.z - this.pz);
      if (d < bd) {
        bd = d;
        best = sh;
      }
    }
    return best;
  }

  // ---- 照明 ----
  private lightSlot(kind: 'flashlight' | 'torch') {
    let best: Slot | null = null;
    for (const sl of this.surv.inv) if (sl.id === kind && (!best || (sl.uses ?? 0) > (best.uses ?? 0))) best = sl;
    return best;
  }

  toggleLight(kind?: 'flashlight' | 'torch') {
    const s = this.surv;
    if (!this.playing || s.dead) return;
    if (!kind) {
      if (s.light) kind = s.light;
      else if (this.lightSlot('flashlight')) kind = 'flashlight';
      else if (this.lightSlot('torch')) kind = 'torch';
      else return this.toast('沒有手電筒或火把。火把可以用細枝、布條、乾草做', 'info');
    }
    if (s.light === kind) {
      s.light = null;
      this.toast(kind === 'flashlight' ? '關掉手電筒' : '把火把熄了收起來', 'info');
      return this.changed();
    }
    const sl = this.lightSlot(kind);
    if (!sl) return;
    if (kind === 'flashlight' && (sl.uses ?? 0) <= 0) {
      if (!removeItem(s, 'battery', 1)) return this.toast('手電筒沒電了，要找電池', 'bad');
      sl.uses = itemDef('flashlight').uses;
      this.toast('換上新電池', 'good');
    }
    s.light = kind;
    this.toast(kind === 'flashlight' ? '打開手電筒（殭屍也比較容易看到你）' : '點起火把，暗影怪不敢靠近', 'good');
    this.changed();
  }

  /** 燈的耗電、燒完 */
  private burnLight(dt: number) {
    const s = this.surv;
    if (!s.light) return;
    const sl = this.lightSlot(s.light);
    if (!sl) {
      s.light = null;
      return;
    }
    sl.uses = Math.max(0, (sl.uses ?? 0) - dt);
    if (sl.uses <= 0) {
      if (s.light === 'flashlight') {
        s.light = null;
        if (removeItem(s, 'battery', 1)) {
          sl.uses = itemDef('flashlight').uses;
          s.light = 'flashlight';
          this.toast('手電筒沒電，自動換上新電池', 'info');
        } else this.toast('手電筒沒電了', 'bad');
      } else {
        const i = s.inv.indexOf(sl);
        if (i >= 0) s.inv.splice(i, 1);
        s.light = null;
        this.toast('火把燒完了', 'info');
      }
      this.changed();
    }
  }

  private updateLights(dt: number) {
    const s = this.surv;
    const on = this.playing && !s.dead && !this.sleep;
    const dark = Math.max(0, Math.min(1, this.hour < 6 ? 1 : this.hour < 7 ? 7 - this.hour : this.hour > 19 ? 1 : this.hour > 18 ? this.hour - 18 : 0));
    const fl = on && s.light === 'flashlight';
    this.flash.intensity = fl ? 40 + dark * 80 : 0;
    this.flash.visible = fl;
    const tc = on && s.light === 'torch';
    this.torchMesh.visible = tc;
    this.torchLight.visible = tc;
    if (tc) {
      const f = 0.85 + Math.sin(this.clockT * 17) * 0.08 + Math.sin(this.clockT * 7.3) * 0.07;
      this.torchLight.intensity = (14 + dark * 26) * f;
      const flame = this.torchMesh.getObjectByName('flame')!;
      flame.scale.set(1, f * 1.1, 1);
    }
    this.muzzleT = Math.max(0, this.muzzleT - dt);
    this.muzzle.intensity = this.muzzleT > 0 ? 80 : 0;
    this.muzzle.visible = this.muzzleT > 0;
  }

  // ---- 每幀：殭屍、暗影、聲音 ----
  private updateThreats(dt: number) {
    const s = this.surv;
    const zw = this.zworld;
    zw.px = this.px;
    zw.pz = this.pz;
    zw.pHouse = this.houseAt(this.px, this.pz);
    zw.hidden = !this.playing || s.dead || !!this.sleep;
    const night = this.isNight();
    zw.night = night;
    zw.speedMul = prefStore.prefs.zombieSpeed;
    const lit = this.playing && !!s.light;
    zw.sight = (!night ? 16 : lit ? 22 : this.nearBurningFire(5) ? 15 : 7.5) * this.weather.sightFactor();
    zw.noises = this.noises;
    if (this.playing && !s.dead) {
      // 腳步聲：跑步很吵，走路只有旁邊聽得到
      this.stepT -= dt;
      if (this.stepT <= 0 && this.moveSpeed > 0.4) {
        this.stepT = 0.35;
        this.noise(this.px, this.pz, this.moveSpeed > 4.4 ? 9 : 2.2);
      }
    }
    updateZombies(this.zombies, dt, zw);
    // 殭屍不會跟玩家疊在一起
    for (const zb of this.zombies) {
      if (zb.state === 'dead' || zb.gone) continue;
      const dx = zb.x - this.px;
      const dz = zb.z - this.pz;
      const d = Math.hypot(dx, dz);
      if (d < 0.8 && d > 0.001) {
        zb.x = this.px + (dx / d) * 0.8;
        zb.z = this.pz + (dz / d) * 0.8;
      }
    }
    for (const n of this.noises) n.t -= dt;
    for (let i = this.noises.length - 1; i >= 0; i--) if (this.noises[i].t <= 0) this.noises.splice(i, 1);

    // 睡覺時有殭屍在旁邊追：醒過來
    if (this.sleep) {
      for (const z of this.zombies) {
        if (z.alive && z.alert && Math.hypot(z.x - this.px, z.z - this.pz) < 12) {
          this.wake('聽到旁邊有低吼聲，驚醒了！');
          break;
        }
      }
    }

    // 暗影怪
    const fire = this.nearBurningFire(40);
    const sw: ShadeWorld = {
      px: this.px,
      pz: this.pz,
      prot: this.prot,
      flashlight: lit && s.light === 'flashlight',
      torch: lit && s.light === 'torch',
      fireDist: fire ? Math.hypot(fire.x - this.px, fire.z - this.pz) : 999,
      sanity: s.sanity,
      active: this.playing && !s.dead && !this.sleep && (this.hour >= 20 || this.hour < 5) && s.sanity < 35,
      t: this.clockT,
      rnd: this.rnd,
      touch: () => {
        if (s.dead) return;
        s.health = Math.max(0, s.health - 2);
        s.sanity = Math.max(0, s.sanity - 4);
        this.hits++;
        this.shake = 0.25;
        this.player.playOnce('HitReact', 0.08);
        this.hitT = 0.5;
        if (this.clockT - this.shadeMsgT > 8) {
          this.shadeMsgT = this.clockT;
          this.toast('暗影撲上來了！快找光源（火把、營火、手電筒照牠）', 'bad');
        }
        if (s.health <= 0) this.die('被暗影吞噬了');
      },
    };
    updateShades(this.shades, dt, sw, (x, z) => {
      const sh = new Shade(x, z, this.rnd);
      this.scene.add(sh.char.group);
      this.shades.push(sh);
      if (this.shades.length === 1) {
        this.play('shade');
        this.toast('黑暗裡好像有什麼在看著你……', 'bad');
      }
    });
    for (let i = this.shades.length - 1; i >= 0; i--) {
      const sh = this.shades[i];
      if (!sh.gone) continue;
      this.scene.remove(sh.char.group);
      sh.dispose();
      this.shades.splice(i, 1);
    }

    // 每天早上 6 點補殭屍、清掉倒下的
    if (this.playing && this.day > this.spawnDay && this.hour >= 6) {
      this.spawnDay = this.day;
      for (let i = this.zombies.length - 1; i >= 0; i--) {
        const z = this.zombies[i];
        if (!z.alive || z.gone) {
          this.scene.remove(z.char.group);
          z.char.dispose();
          this.zombies.splice(i, 1);
        }
      }
      const want = 24 + Math.min(8, this.day - 1);
      const n = Math.min(8, want - this.zombies.length);
      if (n > 0) this.addZombies(respawnSpots(n, this.px, this.pz, this.rnd));
    }
    this.warnT = Math.max(0, this.warnT - dt);
  }

  private die(cause: string) {
    const s = this.surv;
    s.dead = true;
    s.cause = s.cause || cause;
    this.sleep = null;
    this.busy = null;
    this.swing = null;
    this.reloadT = null;
    s.light = null;
    this.player.showWeapon(null);
    this.player.playOnce('Death', 0.3);
    clearSave();
    this.onDeath(s.cause, this.day);
    this.emitHud();
  }

  private weaponHud(): WeaponHud {
    const s = this.surv;
    const w = weaponOf(s.equip);
    const id = s.equip && hasItem(s, s.equip) ? s.equip : 'fists';
    return {
      id,
      icon: id === 'fists' ? '👊' : itemDef(id).icon,
      name: WEAPON_NAME[id] ?? itemDef(id).name,
      gun: w.kind === 'gun',
      mag: s.mag[w.id] ?? 0,
      magMax: w.mag ?? 0,
      reserve: w.ammo ? countItem(s, w.ammo) : 0,
      reloading: this.reloadT ? Math.min(1, this.reloadT.t / this.reloadT.total) : 0,
    };
  }

  private lightHud(): LightHud | null {
    const s = this.surv;
    const kind: 'flashlight' | 'torch' | null = s.light ?? (this.lightSlot('flashlight') ? 'flashlight' : this.lightSlot('torch') ? 'torch' : null);
    if (!kind) return null;
    const sl = this.lightSlot(kind);
    const max = itemDef(kind).uses ?? 1;
    return { kind, on: s.light === kind, pct: sl ? Math.max(0, (sl.uses ?? 0) / max) : 0 };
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
      this.play('eat');
      this.toast(r.text, r.sick ? 'bad' : 'good');
    } else if (sl.id === 'painkiller' || sl.id === 'antibiotic' || sl.id === 'stomach_pill') {
      const t = takePill(s, sl.id);
      if (t) this.toast(t, 'good');
    } else if (d.cat === 'medical') {
      this.onPanel({ kind: 'body' });
      return;
    } else if (d.cat === 'place') {
      this.place(sl.id);
    } else if (d.cat === 'weapon' || sl.id === 'knife' || sl.id === 'stone_axe') {
      this.equip(sl.id);
      return;
    } else if (d.cat === 'light') {
      this.toggleLight(sl.id as 'flashlight' | 'torch');
      return;
    } else if (sl.id === 'battery') {
      const fl = this.lightSlot('flashlight');
      if (!fl) return this.toast('沒有手電筒可以換電池', 'info');
      if ((fl.uses ?? 0) > 540) return this.toast('手電筒電還很滿', 'info');
      removeItem(s, 'battery', 1);
      fl.uses = itemDef('flashlight').uses;
      this.toast('手電筒換上新電池', 'good');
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
  debugSteps = 1;
  /** 第一次關門時提示一下 */
  private closedOnce = false;
  /** 暫停的原因（看地圖、說明、設定、切到別的 App）；有任何一個就暫停，遊戲和聲音都停 */
  private pauseWhy = new Set<string>();
  get paused() {
    return this.pauseWhy.size > 0;
  }
  set paused(v: boolean) {
    this.setPause('manual', v);
  }
  setPause(why: string, on: boolean) {
    if (on) this.pauseWhy.add(why);
    else this.pauseWhy.delete(why);
    sound.setPaused(this.pauseWhy.size > 0);
  }
  debugWeather(k: WeatherKind) {
    this.weather.set(k, true);
    return this.weather.kind;
  }
  debugAudio() {
    return { ...sound.debug(), music: this.music, weather: this.weather.kind, rain: +this.weather.rain.toFixed(2), fog: +this.weather.fog.toFixed(2), temp: +this.surv.temp.toFixed(2) };
  }
  weather!: Weather;
  private music: Track = 'wild';
  private chaseHold = 0;
  private groanT = 3;
  private sfxStepT = 0;
  /** 播音效；x,z 給了就依距離變小聲 */
  private play(name: Sfx, x?: number, z?: number) {
    if (!this.playing) return;
    const d = x === undefined ? 0 : Math.hypot(x - this.px, (z ?? 0) - this.pz);
    sound.sfx(name, d);
  }

  /** 全圖用：玩家位置、搜過的地方、營地 */
  mapSnapshot() {
    return {
      px: this.px,
      pz: this.pz,
      rot: this.prot,
      searched: new Map([...this.containers.entries()].map(([id, items]) => [id, items.map((i) => i.id)])),
      camp: this.camp.list.map((c) => ({ kind: c.kind, x: c.x, z: c.z, lit: c.kind === 'fire' && c.fuel > 0 })),
    };
  }
  /** 全圖用：還採得到的荒野資源 */
  mapNodes(kinds: string[]) {
    if (!kinds.length) return [];
    return this.wilds.gather.filter((n) => kinds.includes(n.kind) && this.nodeAvailable(n)).map((n) => ({ kind: n.kind, x: n.x, z: n.z }));
  }
  debugSpawn(kind: Zombie['kind'], x: number, z: number) {
    this.addZombies([{ kind, x, z }]);
  }
  debugZombies() {
    return this.zombies.filter((z) => !z.gone).map((z) => ({ kind: z.kind, x: +z.x.toFixed(1), z: +z.z.toFixed(1), st: z.state, hp: z.hp, d: +Math.hypot(z.x - this.px, z.z - this.pz).toFixed(1) }));
  }
  debugClearZombies() {
    for (const z of this.zombies) z.gone = true;
  }
  debugDoors() {
    return this.town.doors.map((d) => ({ id: d.id, x: +d.pos.x.toFixed(1), z: +d.pos.z.toFixed(1), out: d.out, hp: d.hp, bar: d.bar, broken: d.broken, open: d.open, locked: (d as unknown as { locked?: boolean }).locked }));
  }
  debugWins() {
    return this.town.windows.map((w) => ({ id: w.id, x: +w.pos.x.toFixed(1), z: +w.pos.z.toFixed(1), out: w.out, hp: w.hp, bar: w.bar, broken: w.broken }));
  }
  debugMisc() {
    return { equip: this.surv.equip, light: this.surv.light, mag: this.surv.mag, zinf: this.surv.zinf, shades: this.shades.length, hits: this.hits, health: this.surv.health, sanity: this.surv.sanity };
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
    const raw = (now - this.last) / 1000;
    const dt = Math.min(0.05, raw);
    this.last = now;
    if (document.hidden) return;
    this.watchFps(raw);
    // 測試用：慢的機器上一格多跑幾次，讓遊戲時間跟上真實時間
    if (!this.paused) for (let i = 0; i < this.debugSteps; i++) this.update(dt);
    this.renderer.render(this.scene, this.camera);
  };

  /** 太卡就自動降一級畫質（玩家自己選過畫質就不動） */
  private fps = { t: 0, n: 0, slow: 0, warm: 0 };
  /** 最近一次量到的每秒格數（測試和設定畫面用） */
  lastFps = 0;
  private watchFps(raw: number) {
    const f = this.fps;
    if (!this.playing || this.paused || this.sleep || raw > 0.5) {
      f.t = f.n = 0;
      f.warm = 0;
      return;
    }
    // 剛開始玩的前 6 秒在編譯著色器，不算
    if (f.warm < 6) {
      f.warm += raw;
      return;
    }
    f.t += raw;
    f.n++;
    if (f.t < 5) return;
    this.lastFps = f.n / f.t;
    f.slow = this.lastFps < 24 ? f.slow + 1 : 0;
    f.t = f.n = 0;
    if (f.slow >= 2) {
      f.slow = 0;
      const q = qualityStore.stepDown();
      if (q) {
        const label = QUALITY_OPTIONS.find((o) => o.id === q)?.label ?? q;
        this.toast(`畫面有點卡，自動把畫質調成「${label.replace(/^\S+\s/, '')}」，可以在 ⚙️ 設定改回來`, 'info');
      }
    }
  }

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
      this.weather.update(gdt, dt, SECONDS_PER_HOUR, this.px, this.pz, !!this.houseAt(this.px, this.pz));
      this.updateSurvival(gdt);
      if (!this.sleep) this.burnLight(dt);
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
    this.updateThreats(dt);
    this.updateAudio(dt);
    this.updateLights(dt);
    this.updateSky();
    this.placeCamera(false, dt);
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      const a = this.shake * 0.5;
      this.camera.position.x += (this.rnd() - 0.5) * a;
      this.camera.position.y += (this.rnd() - 0.5) * a;
    }
    this.updateCutaway(dt);
    if (this.playing) updateTreeCutaway(this.wilds, this.camera.position.x, this.camera.position.z, this.px, this.pz, dt);

    this.hudTimer += dt;
    if (this.hudTimer > 0.2) {
      this.checkNewZombies();
      this.autoHint(this.hudTimer);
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
      this.busy.tick?.(this.busy.t);
      if (this.busy.t >= this.busy.total) {
        const b = this.busy;
        this.endBusy();
        b.done();
        this.emitHud();
      }
    }
    this.hitT = Math.max(0, this.hitT - dt);
    this.atkT = Math.max(0, this.atkT - dt);
    if (this.swing) {
      this.swing.t -= dt;
      if (this.swing.t <= 0) {
        const w = this.swing.w;
        this.swing = null;
        if (!dead) this.meleeHit(w);
      }
    }
    if (this.reloadT) {
      this.reloadT.t += dt;
      if (this.reloadT.t >= this.reloadT.total) this.finishReload();
    }
    if (this.surv.equip && !hasItem(this.surv, this.surv.equip)) {
      this.surv.equip = null;
      this.player.showWeapon(null);
    }
    if (!dead && !this.sleep && !this.busy && this.hitT <= 0) {
      const gun = weaponOf(this.surv.equip).kind === 'gun';
      const anim = this.moveSpeed > 4.4 ? (gun ? 'Run_Gun' : 'Run') : this.moveSpeed > 0.4 ? (gun ? 'Walk_Gun' : 'Walk') : gun ? 'Idle_Gun' : 'Idle';
      this.player.play(anim, 0.18, anim.startsWith('Walk') ? Math.max(0.6, this.moveSpeed / 2.6) : 1);
    }
    this.player.group.position.set(this.px, 0, this.pz);
    this.player.group.rotation.y = this.prot;
    this.player.update(dt);

    // 附近可以互動的東西
    this.target = dead || this.sleep || this.busy ? this.target : this.findTarget();
    this.nearDoor = this.target?.kind === 'door' ? this.target.door : null;
  }

  /** 音樂：被追 > 夜晚 > 小鎮 > 白天荒野；也處理雨聲、風聲、殭屍低吼、腳步 */
  private updateAudio(dt: number) {
    if (!this.playing) {
      // 標題畫面放白天荒野
      this.music = 'wild';
      sound.play('wild');
      sound.ambient('rain', 0);
      sound.ambient('wind', 0);
      return;
    }
    const s = this.surv;
    let chasing = false;
    let nearest = 99;
    for (const z of this.zombies) {
      if (!z.alive || z.gone) continue;
      const d = Math.hypot(z.x - this.px, z.z - this.pz);
      if (z.alert && d < 22) chasing = true;
      if (d < nearest) nearest = d;
    }
    if (s.dead) chasing = false;
    // 被追時馬上換；甩掉後再等 8 秒才換回來，不會一直切
    if (chasing) this.chaseHold = 8;
    else this.chaseHold = Math.max(0, this.chaseHold - dt);
    let want: Track;
    if (this.chaseHold > 0) want = 'chase';
    else if (this.isNight() || this.hour < 5.5) want = 'night';
    else if (regionName(this.px, this.pz).startsWith('小鎮')) want = 'town';
    else want = 'wild';
    if (want !== this.music) this.music = want;
    sound.play(this.music);

    const inside = !!this.houseAt(this.px, this.pz);
    const w = this.weather;
    sound.ambient('rain', w.rain * (inside ? 0.45 : 1));
    sound.ambient('wind', Math.max(0, w.wind - 0.15) * (inside ? 0.4 : 1));

    // 附近殭屍偶爾低吼
    this.groanT -= dt;
    if (this.groanT <= 0) {
      this.groanT = 3 + this.rnd() * 5;
      if (nearest < 18 && !s.dead) {
        const z = this.zombies.filter((q) => q.alive && !q.gone).sort((a, b) => Math.hypot(a.x - this.px, a.z - this.pz) - Math.hypot(b.x - this.px, b.z - this.pz))[0];
        if (z) this.play('groan', z.x, z.z);
      }
    }
    // 腳步聲
    if (this.moveSpeed > 0.6 && !s.dead && !this.sleep) {
      this.sfxStepT -= dt * (this.moveSpeed > 4.4 ? 1.6 : 1);
      if (this.sfxStepT <= 0) {
        this.sfxStepT = 0.42;
        this.play('step');
      }
    }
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
    if (this.surv.light) return true;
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
      weather: this.weather.tempOffset(),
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
    if (s.dead) this.die(s.cause);
  }

  private updateSky() {
    const s = sampleSky(this.hour, this.sky);
    if (this.playing) {
      const h = this.hour;
      const nightness = h >= 19.5 || h < 5 ? 1 : h >= 18 ? (h - 18) / 1.5 : h < 6.5 ? 1 - (h - 5) / 1.5 : 0;
      tintSky(this.weather, s, nightness);
    }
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
        // 牆切矮時，門不要跟著縮成一條線：留七成高，才看得出開著還是關著
        if (h.door) h.door.pivot.scale.y = (1 - h.cut * 0.3) / h.walls.scale.y;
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
      name: this.heroName,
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
      weapon: this.weaponHud(),
      light: this.lightHud(),
      board: this.surv.dead || this.sleep || this.busy ? null : this.boardInfo(),
      threat: this.zombies.filter((z) => z.alive && z.alert && Math.hypot(z.x - this.px, z.z - this.pz) < 25).length,
      hits: this.hits,
      shades: this.shades.filter((x) => x.alpha > 0.2).length,
      weather: this.weather.kind,
      weatherLabel: WEATHER_LABEL[this.weather.kind],
      weatherIcon: WEATHER_ICON[this.weather.kind],
      music: this.music,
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
