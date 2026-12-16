// 玩家放在地上的東西：營火、石灶鐵鍋、草蓆

import * as THREE from 'three';
import type { Circle, CollisionWorld } from './collision';

export type StructKind = 'fire' | 'pot' | 'bedroll';

export interface Structure {
  id: number;
  kind: StructKind;
  x: number;
  z: number;
  rot: number;
  /** 營火還能燒幾秒 */
  fuel: number;
  group: THREE.Group;
  flame?: THREE.Group;
  light?: THREE.PointLight;
  embers?: THREE.Mesh;
  collider?: Circle;
}

export interface StructSave {
  id: number;
  kind: StructKind;
  x: number;
  z: number;
  rot: number;
  fuel: number;
}

export const FIRE_MAX = 300;
export const FUEL_VALUE: Record<string, number> = { grass: 25, twig: 35, plank: 70, log: 100 };

const stoneMat = new THREE.MeshStandardMaterial({ color: 0x6b6863, roughness: 1, flatShading: true });
const logMat = new THREE.MeshStandardMaterial({ color: 0x4a3322, roughness: 1 });
const flameMat = new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
const flameCore = new THREE.MeshBasicMaterial({ color: 0xffe28a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
const emberMat = new THREE.MeshStandardMaterial({ color: 0x2a1a12, emissive: 0xff3a10, emissiveIntensity: 0.6, roughness: 1 });
const potMat = new THREE.MeshStandardMaterial({ color: 0x2b2b2e, roughness: 0.5, metalness: 0.6 });
const mattMat = new THREE.MeshStandardMaterial({ color: 0x8a7a45, roughness: 1 });

function buildFire(): { group: THREE.Group; flame: THREE.Group; light: THREE.PointLight; embers: THREE.Mesh } {
  const g = new THREE.Group();
  const stoneGeo = new THREE.DodecahedronGeometry(0.16, 0);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const m = new THREE.Mesh(stoneGeo, stoneMat);
    m.position.set(Math.cos(a) * 0.55, 0.08, Math.sin(a) * 0.55);
    m.rotation.set(i, i * 2, 0);
    m.castShadow = true;
    g.add(m);
  }
  const logGeo = new THREE.CylinderGeometry(0.07, 0.08, 0.8, 6);
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(logGeo, logMat);
    m.rotation.z = Math.PI / 2 - 0.35;
    m.rotation.y = (i / 4) * Math.PI * 2;
    m.position.y = 0.18;
    g.add(m);
  }
  const embers = new THREE.Mesh(new THREE.CircleGeometry(0.4, 12), emberMat);
  embers.rotation.x = -Math.PI / 2;
  embers.position.y = 0.04;
  g.add(embers);
  const flame = new THREE.Group();
  const outer = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.95, 7, 1, true), flameMat);
  outer.position.y = 0.6;
  const inner = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.6, 6, 1, true), flameCore);
  inner.position.y = 0.45;
  flame.add(outer, inner);
  g.add(flame);
  const light = new THREE.PointLight(0xff9a4a, 0, 12, 1.6);
  light.position.y = 1.0;
  g.add(light);
  return { group: g, flame, light, embers };
}

function buildPot(): THREE.Group {
  const g = new THREE.Group();
  const stoneGeo = new THREE.BoxGeometry(0.28, 0.3, 0.28);
  for (const [x, z] of [
    [-0.3, -0.3],
    [0.3, -0.3],
    [-0.3, 0.3],
    [0.3, 0.3],
  ]) {
    const m = new THREE.Mesh(stoneGeo, stoneMat);
    m.position.set(x, 0.15, z);
    m.castShadow = true;
    g.add(m);
  }
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.3, 0.38, 14), potMat);
  pot.position.y = 0.5;
  pot.castShadow = true;
  g.add(pot);
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.39, 0.04, 14), potMat);
  lid.position.y = 0.71;
  g.add(lid);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), logMat);
  knob.position.y = 0.76;
  g.add(knob);
  return g;
}

function buildBedroll(): THREE.Group {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 1.9), mattMat);
  m.position.y = 0.04;
  m.receiveShadow = true;
  g.add(m);
  const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.12, 0.3), new THREE.MeshStandardMaterial({ color: 0x6f6a55, roughness: 1 }));
  pillow.position.set(0, 0.12, -0.75);
  g.add(pillow);
  return g;
}

export class Camp {
  list: Structure[] = [];
  private nextId = 1;
  constructor(
    private scene: THREE.Scene,
    private col: CollisionWorld,
  ) {}

  add(kind: StructKind, x: number, z: number, rot: number, fuel = kind === 'fire' ? 200 : 0, id?: number): Structure {
    let group: THREE.Group;
    const s: Structure = { id: id ?? this.nextId++, kind, x, z, rot, fuel, group: null as unknown as THREE.Group };
    if (id !== undefined) this.nextId = Math.max(this.nextId, id + 1);
    if (kind === 'fire') {
      const f = buildFire();
      group = f.group;
      s.flame = f.flame;
      s.light = f.light;
      s.embers = f.embers;
      s.collider = this.col.addCircle({ x, z, r: 0.55 });
    } else if (kind === 'pot') {
      group = buildPot();
      s.collider = this.col.addCircle({ x, z, r: 0.45 });
    } else {
      group = buildBedroll();
    }
    group.position.set(x, 0, z);
    group.rotation.y = rot;
    this.scene.add(group);
    s.group = group;
    this.list.push(s);
    return s;
  }

  clear() {
    for (const s of this.list) {
      this.scene.remove(s.group);
      if (s.collider) this.col.removeCircle(s.collider);
    }
    this.list = [];
    this.nextId = 1;
  }

  burning(s: Structure) {
    return s.kind === 'fire' && s.fuel > 0;
  }

  update(dt: number, t: number) {
    for (const s of this.list) {
      if (s.kind !== 'fire') continue;
      const on = s.fuel > 0;
      if (on) s.fuel = Math.max(0, s.fuel - dt);
      const k = Math.min(1, s.fuel / 60);
      if (s.flame) {
        s.flame.visible = on;
        const flick = 1 + Math.sin(t * 13 + s.id) * 0.08 + Math.sin(t * 7.3 + s.id * 2) * 0.06;
        s.flame.scale.set(0.6 + k * 0.5, (0.5 + k * 0.6) * flick, 0.6 + k * 0.5);
      }
      if (s.light) s.light.intensity = on ? (9 + Math.sin(t * 11 + s.id) * 1.5) * (0.4 + 0.6 * k) : 0;
      if (s.embers) (s.embers.material as THREE.MeshStandardMaterial).emissiveIntensity = on ? 0.9 : 0.05;
    }
  }

  toSave(): StructSave[] {
    return this.list.map((s) => ({ id: s.id, kind: s.kind, x: Math.round(s.x * 100) / 100, z: Math.round(s.z * 100) / 100, rot: Math.round(s.rot * 100) / 100, fuel: Math.round(s.fuel) }));
  }
}
