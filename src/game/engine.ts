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

export interface HudState {
  day: number;
  clock: string;
  phase: string;
  phaseId: string;
  place: string;
  door: { label: string } | null;
  running: boolean;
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
    } else {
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
    this.playing = true;
    this.placeCamera(true);
    this.save();
  }

  stop() {
    if (this.playing) this.save();
    this.playing = false;
  }

  save(): boolean {
    if (!this.playing) return false;
    const doors: Record<string, boolean> = {};
    this.town.doors.forEach((d) => (doors[d.id] = d.open));
    const ok = writeSave({
      v: 1,
      savedAt: Date.now(),
      day: this.day,
      hour: this.hour,
      player: { x: this.px, z: this.pz, rot: this.prot },
      camYaw: this.camYaw,
      camDist: this.camDist,
      doors,
      zombies: this.zombies.map((z) => ({ kind: z.kind, x: Math.round(z.x * 10) / 10, z: Math.round(z.z * 10) / 10 })),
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
    if ((k === 'f' || k === ' ') && !e.repeat) this.interact();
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
    return { x: this.px, z: this.pz, hour: this.hour, day: this.day, door: this.nearDoor?.id ?? null, zombies: this.zombies.length };
  }

  rotateCamera(delta: number) {
    this.camYaw += delta;
  }

  interact() {
    if (!this.playing || !this.nearDoor) return;
    this.nearDoor.open = !this.nearDoor.open;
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
    if (this.playing) {
      this.hour += dt / SECONDS_PER_HOUR;
      if (this.hour >= 24) {
        this.hour -= 24;
        this.day++;
      }
      this.updatePlayer(dt);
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
    const target = mag > 0 ? (run ? RUN : WALK * Math.max(0.45, mag)) : 0;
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
    const anim = this.moveSpeed > 4.4 ? 'Run' : this.moveSpeed > 0.4 ? 'Walk' : 'Idle';
    this.player.play(anim, 0.18, anim === 'Walk' ? Math.max(0.6, this.moveSpeed / 2.6) : 1);
    this.player.group.position.set(this.px, 0, this.pz);
    this.player.group.rotation.y = this.prot;
    this.player.update(dt);

    // 附近的門
    let best: Door | null = null;
    let bd = 2.3;
    for (const d of this.town.doors) {
      const dist = Math.hypot(d.pos.x - this.px, d.pos.z - this.pz);
      if (dist < bd) {
        bd = dist;
        best = d;
      }
    }
    this.nearDoor = best;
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
      door: this.nearDoor ? { label: this.nearDoor.open ? '關門' : '開門' } : null,
      running: this.moveSpeed > 4.4,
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
