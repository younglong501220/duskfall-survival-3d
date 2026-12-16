import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { cloneProp, type ModelName } from './assets';
import type { Box, CollisionWorld } from './collision';
import { gableRoof, groundPlane, rotatedAabb, worldBox } from './geo';
import { CARS, HOUSES, WATER_TOWER, ROAD_HALF, TOWN_HALF, WALK_HALF, WALL_H, WORLD_HALF, type FurnitureSpec, type HouseSpec, type Side } from './layout';
import { mulberry32 } from './rng';
import {
  asphaltTexture, brickTexture, dirtTexture, floorTexture, lawnTexture, roofTexture, sidewalkTexture, wildGroundTexture, woodSidingTexture,
} from './textures';

const T = 0.25; // 牆厚
const DOOR_W = 1.3;
const DOOR_H = 2.2;
const WIN_W = 1.5;
const SILL = 0.95;
const LINTEL = 2.1;

export interface Door {
  id: string;
  house: House;
  pivot: THREE.Object3D;
  open: boolean;
  angle: number;
  /** 往外開 / 往內開的方向 */
  swing: number;
  collider: Box;
  pos: THREE.Vector3;
  /** 往屋外的方向 */
  out: { x: number; z: number };
  /** 殭屍撞門：耐久、釘了幾塊木板、撞壞了沒 */
  hp: number;
  bar: number;
  /** 最外面那塊木板還剩多少 */
  bhp: number;
  broken: boolean;
  boards: THREE.Group;
}

/** 窗戶：殭屍可以打破玻璃爬進來，玩家可以釘木板 */
export interface Win {
  id: string;
  house: House;
  glass: THREE.Mesh;
  boards: THREE.Group;
  pos: THREE.Vector3;
  out: { x: number; z: number };
  hp: number;
  bar: number;
  bhp: number;
  broken: boolean;
}

export const DOOR_HP = 100;
export const WIN_HP = 25;
export const BOARD_HP = 70;
export const MAX_BOARDS = 3;

export interface House {
  spec: HouseSpec;
  root: THREE.Group;
  walls: THREE.Group;
  roof: THREE.Group;
  bounds: THREE.Box3;
  cut: number; // 0 = 完整，1 = 切開（看得到裡面）
  door: Door;
  windows: Win[];
}

export interface Lamp {
  bulb: THREE.Mesh;
  pool: THREE.Mesh;
}

export interface Town {
  houses: House[];
  doors: Door[];
  windows: Win[];
  lamps: Lamp[];
}

const boardMat = new THREE.MeshStandardMaterial({ color: 0x8a6436, roughness: 0.9 });
/** 釘在開口上的三塊木板（先藏起來）*/
function makeBoards(w: number, y0: number, y1: number, alongX: boolean) {
  const g = new THREE.Group();
  const ys = [y0 + (y1 - y0) * 0.25, y0 + (y1 - y0) * 0.55, y0 + (y1 - y0) * 0.82];
  ys.forEach((y, i) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w + 0.35, 0.2, 0.05), boardMat);
    b.position.y = y;
    b.rotation.z = (i - 1) * 0.12;
    b.castShadow = true;
    b.visible = false;
    g.add(b);
  });
  if (!alongX) g.rotation.y = Math.PI / 2;
  return g;
}

export function showBoards(g: THREE.Group, n: number) {
  g.children.forEach((c, i) => (c.visible = i < n));
}

function sideFrame(h: HouseSpec, side: Side) {
  // 回傳：牆中心、沿牆方向單位向量、牆長
  const hw = h.w / 2;
  const hd = h.d / 2;
  switch (side) {
    case 'N':
      return { cx: 0, cz: -hd, ax: 1, az: 0, len: h.w + T };
    case 'S':
      return { cx: 0, cz: hd, ax: 1, az: 0, len: h.w + T };
    case 'E':
      return { cx: hw, cz: 0, ax: 0, az: 1, len: h.d - T };
    case 'W':
      return { cx: -hw, cz: 0, ax: 0, az: 1, len: h.d - T };
  }
}

function outward(side: Side) {
  return side === 'N' ? { x: 0, z: -1 } : side === 'S' ? { x: 0, z: 1 } : side === 'E' ? { x: 1, z: 0 } : { x: -1, z: 0 };
}

const glassMat = new THREE.MeshStandardMaterial({ color: 0x223038, roughness: 0.15, metalness: 0.3, transparent: true, opacity: 0.55 });
const frameMat = new THREE.MeshStandardMaterial({ color: 0x3a2c20, roughness: 0.9 });
const doorMat = new THREE.MeshStandardMaterial({ color: 0x9a6a3a, roughness: 0.7 });
const frameLight = new THREE.MeshStandardMaterial({ color: 0xd8cdb4, roughness: 0.8 });
const knobMat = new THREE.MeshStandardMaterial({ color: 0xb89a4a, roughness: 0.4, metalness: 0.7 });

function buildHouse(spec: HouseSpec, scene: THREE.Scene, col: CollisionWorld): House {
  const root = new THREE.Group();
  root.position.set(spec.x, 0, spec.z);
  root.name = spec.id;
  const walls = new THREE.Group();
  const roof = new THREE.Group();
  root.add(walls, roof);
  const wallTex = spec.wall === 'wood' ? woodSidingTexture(spec.wallTint) : brickTexture(spec.wallTint);
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95 });

  // 地板
  const floor = new THREE.Mesh(groundPlane(spec.w, spec.d, 2.5), new THREE.MeshStandardMaterial({ map: floorTexture(spec.floor), roughness: 0.9 }));
  floor.position.y = 0.03;
  floor.receiveShadow = true;
  root.add(floor);

  const addWallPiece = (fx: number, fz: number, ax: number, len: number, y0: number, y1: number, collide: boolean) => {
    if (len <= 0.01 || y1 - y0 <= 0.01) return;
    const alongX = ax === 1;
    const g = alongX ? worldBox(len, y1 - y0, T) : worldBox(T, y1 - y0, len);
    const m = new THREE.Mesh(g, wallMat);
    m.position.set(fx, (y0 + y1) / 2, fz);
    m.castShadow = true;
    m.receiveShadow = true;
    walls.add(m);
    if (collide) {
      const ex = alongX ? len / 2 : T / 2;
      const ez = alongX ? T / 2 : len / 2;
      col.addBox({ minX: spec.x + fx - ex, maxX: spec.x + fx + ex, minZ: spec.z + fz - ez, maxZ: spec.z + fz + ez, low: y1 < 1.5 });
    }
  };

  let door: Door | null = null;
  const wins: Win[] = [];
  (['N', 'S', 'E', 'W'] as Side[]).forEach((side) => {
    const f = sideFrame(spec, side);
    const openings: { o: number; w: number; kind: 'door' | 'window' }[] = [];
    if (spec.door.side === side) openings.push({ o: spec.door.offset, w: DOOR_W, kind: 'door' });
    spec.windows.filter((w) => w.side === side).forEach((w) => openings.push({ o: w.offset, w: WIN_W, kind: 'window' }));
    openings.sort((a, b) => a.o - b.o);
    let cursor = -f.len / 2;
    const at = (t: number) => ({ x: f.cx + f.ax * t, z: f.cz + f.az * t });
    const solid = (a: number, b: number) => {
      const mid = at((a + b) / 2);
      addWallPiece(mid.x, mid.z, f.ax, b - a, 0, WALL_H, true);
    };
    for (const op of openings) {
      const a = op.o - op.w / 2;
      const b = op.o + op.w / 2;
      solid(cursor, a);
      const mid = at(op.o);
      if (op.kind === 'window') {
        addWallPiece(mid.x, mid.z, f.ax, op.w, 0, SILL, true); // 窗台下面（擋人）
        addWallPiece(mid.x, mid.z, f.ax, op.w, LINTEL, WALL_H, false);
        const glass = new THREE.Mesh(f.ax === 1 ? new THREE.BoxGeometry(op.w, LINTEL - SILL, 0.04) : new THREE.BoxGeometry(0.04, LINTEL - SILL, op.w), glassMat);
        glass.position.set(mid.x, (SILL + LINTEL) / 2, mid.z);
        walls.add(glass);
        const o = outward(side);
        const boards = makeBoards(op.w, SILL, LINTEL, f.ax === 1);
        boards.position.set(mid.x - o.x * 0.14, 0, mid.z - o.z * 0.14);
        walls.add(boards);
        wins.push({
          id: `${spec.id}-win-${side}${op.o.toFixed(1)}`,
          house: null as unknown as House,
          glass,
          boards,
          pos: new THREE.Vector3(spec.x + mid.x, 1.4, spec.z + mid.z),
          out: o,
          hp: WIN_HP,
          bar: 0,
          bhp: 0,
          broken: false,
        });
        const sill = new THREE.Mesh(f.ax === 1 ? new THREE.BoxGeometry(op.w + 0.2, 0.08, T + 0.16) : new THREE.BoxGeometry(T + 0.16, 0.08, op.w + 0.2), frameMat);
        sill.position.set(mid.x, SILL, mid.z);
        walls.add(sill);
      } else {
        addWallPiece(mid.x, mid.z, f.ax, op.w, DOOR_H, WALL_H, false);
        // 門框（淺色，遠遠就看得到門在哪）
        for (const t of [a, b]) {
          const pp = at(t);
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, DOOR_H + 0.1, T + 0.12), frameLight);
          post.position.set(pp.x, (DOOR_H + 0.1) / 2, pp.z);
          if (f.ax !== 1) post.rotation.y = Math.PI / 2;
          walls.add(post);
        }
        const top = new THREE.Mesh(f.ax === 1 ? new THREE.BoxGeometry(op.w + 0.24, 0.12, T + 0.12) : new THREE.BoxGeometry(T + 0.12, 0.12, op.w + 0.24), frameLight);
        top.position.set(mid.x, DOOR_H + 0.06, mid.z);
        walls.add(top);
        // 門：鉸鍊在開口的一側
        const hinge = at(a);
        const pivot = new THREE.Group();
        pivot.position.set(hinge.x, 0, hinge.z);
        const panel = new THREE.Mesh(new THREE.BoxGeometry(op.w - 0.06, DOOR_H - 0.04, 0.07), doorMat);
        panel.position.set((op.w - 0.06) / 2 + 0.03, DOOR_H / 2, 0);
        panel.castShadow = true;
        const knob = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), knobMat);
        knob.position.set(op.w - 0.22, 1.0, 0.07);
        const knob2 = knob.clone();
        knob2.position.z = -0.07;
        panel.add(knob, knob2);
        panel.position.y = DOOR_H / 2;
        pivot.add(panel);
        knob.position.y = -0.1;
        knob2.position.y = -0.1;
        // 沿牆方向：x 牆的 panel 沿 +x；z 牆要轉 -90 度讓 panel 沿 +z
        const baseRot = f.ax === 1 ? 0 : -Math.PI / 2;
        pivot.rotation.y = baseRot;
        pivot.userData.baseRot = baseRot;
        walls.add(pivot);
        const out = outward(side);
        const ex = f.ax === 1 ? op.w / 2 : T / 2;
        const ez = f.ax === 1 ? T / 2 : op.w / 2;
        const collider = col.addBox({ minX: spec.x + mid.x - ex, maxX: spec.x + mid.x + ex, minZ: spec.z + mid.z - ez, maxZ: spec.z + mid.z + ez });
        // 往屋內開：x 牆 panel 沿 +x，向內（-out.z）需要轉的方向
        const swing = f.ax === 1 ? (out.z > 0 ? 1 : -1) : out.x > 0 ? -1 : 1;
        const boards = makeBoards(op.w, 0.2, DOOR_H - 0.1, f.ax === 1);
        boards.position.set(mid.x - out.x * 0.16, 0, mid.z - out.z * 0.16);
        walls.add(boards);
        door = {
          id: `${spec.id}-door`,
          house: null as unknown as House,
          pivot,
          open: false,
          angle: 0,
          swing,
          collider,
          pos: new THREE.Vector3(spec.x + mid.x, 1, spec.z + mid.z),
          out,
          hp: DOOR_HP,
          bar: 0,
          bhp: 0,
          broken: false,
          boards,
        };
      }
      cursor = b;
    }
    solid(cursor, f.len / 2);
  });

  // 屋頂
  const rise = Math.min(spec.w, spec.d) * 0.22;
  const { slopes, gables } = gableRoof(spec.w, spec.d, rise, 0.45);
  const roofMat = new THREE.MeshStandardMaterial({ map: roofTexture(spec.roofTint), roughness: 0.95, side: THREE.DoubleSide });
  const slopeMesh = new THREE.Mesh(slopes, roofMat);
  slopeMesh.castShadow = true;
  slopeMesh.receiveShadow = true;
  const gableMesh = new THREE.Mesh(gables, new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.95, side: THREE.DoubleSide }));
  gableMesh.castShadow = true;
  roof.add(slopeMesh, gableMesh);
  roof.position.y = WALL_H;

  // 家具
  spec.furniture.forEach((f) => buildFurniture(f, root, spec, col));

  // 門口小徑通往人行道
  const dOut = outward(spec.door.side);
  const fr = sideFrame(spec, spec.door.side);
  const doorX = spec.x + fr.cx + fr.ax * spec.door.offset;
  const doorZ = spec.z + fr.cz + fr.az * spec.door.offset;
  let len = 0;
  if (dOut.z !== 0) len = Math.abs(Math.abs(doorZ) - WALK_HALF);
  else len = Math.abs(Math.abs(doorX) - WALK_HALF);
  const pathGeo = dOut.z !== 0 ? groundPlane(1.6, len, 2) : groundPlane(len, 1.6, 2);
  const path = new THREE.Mesh(pathGeo, new THREE.MeshStandardMaterial({ map: sidewalkTexture(1), roughness: 1 }));
  path.position.set(doorX + (dOut.x * len) / 2, 0.025, doorZ + (dOut.z * len) / 2);
  path.receiveShadow = true;
  scene.add(path);

  scene.add(root);
  const bounds = new THREE.Box3(new THREE.Vector3(spec.x - spec.w / 2 - 0.5, 0, spec.z - spec.d / 2 - 0.5), new THREE.Vector3(spec.x + spec.w / 2 + 0.5, WALL_H + rise + 0.5, spec.z + spec.d / 2 + 0.5));
  const house: House = { spec, root, walls, roof, bounds, cut: 0, door: door!, windows: wins };
  door!.house = house;
  wins.forEach((w) => (w.house = house));
  return house;
}

const furnitureMats = {
  wood: new THREE.MeshStandardMaterial({ color: 0x6b4a30, roughness: 0.85 }),
  darkWood: new THREE.MeshStandardMaterial({ color: 0x3e2a1c, roughness: 0.85 }),
  white: new THREE.MeshStandardMaterial({ color: 0xd8d4c8, roughness: 0.6 }),
  metal: new THREE.MeshStandardMaterial({ color: 0x7c8186, roughness: 0.45, metalness: 0.6 }),
  sheet: new THREE.MeshStandardMaterial({ color: 0x8a9aa6, roughness: 0.95 }),
  black: new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.6 }),
  crate: new THREE.MeshStandardMaterial({ color: 0x8a6a3c, roughness: 0.9 }),
  goods: [0xa8503a, 0x4f7a3a, 0xc8a040, 0x3a5a8a, 0x8a3a6a].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8 })),
};

function boxMesh(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = h / 2, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

const FURN_SIZE: Record<FurnitureSpec['kind'], [number, number]> = {
  bed: [2.0, 1.1],
  table: [1.6, 0.9],
  counter: [1.4, 0.6],
  fridge: [0.85, 0.75],
  shelf: [2.2, 0.55],
  wardrobe: [1.4, 0.6],
  couch: [2.3, 0.95],
  chest: [0.9, 0.7],
  stove: [0.8, 0.65],
  cabinet: [1.0, 0.45],
  crate: [0.9, 0.9],
  barrel: [0.7, 0.7],
  desk: [1.6, 0.8],
};

function buildFurniture(f: FurnitureSpec, root: THREE.Group, h: HouseSpec, col: CollisionWorld) {
  const g = new THREE.Group();
  const rot = f.rot ?? 0;
  g.position.set(f.x, 0.03, f.z);
  g.rotation.y = rot;
  g.userData.name = f.name;
  const M = furnitureMats;
  const rnd = mulberry32(Math.floor((f.x + 50) * 131 + (f.z + 50) * 17));
  switch (f.kind) {
    case 'bed':
      g.add(boxMesh(2.0, 0.35, 1.1, M.darkWood), boxMesh(1.9, 0.18, 1.0, M.sheet, 0, 0.44), boxMesh(0.4, 0.12, 0.8, M.white, -0.7, 0.58), boxMesh(0.08, 0.9, 1.1, M.darkWood, -1.0, 0.45));
      break;
    case 'table':
    case 'desk': {
      const w = f.kind === 'table' ? 1.6 : 1.6;
      const d = f.kind === 'table' ? 0.9 : 0.8;
      g.add(boxMesh(w, 0.06, d, M.wood, 0, 0.75));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(boxMesh(0.07, 0.72, 0.07, M.darkWood, sx * (w / 2 - 0.08), 0.36, sz * (d / 2 - 0.08)));
      if (f.kind === 'desk') g.add(boxMesh(0.5, 0.35, 0.05, M.black, 0.2, 0.96, -0.2));
      break;
    }
    case 'counter':
      g.add(boxMesh(1.4, 0.88, 0.6, M.wood), boxMesh(1.45, 0.05, 0.65, M.white, 0, 0.9));
      break;
    case 'stove':
      g.add(boxMesh(0.8, 0.9, 0.65, M.white), boxMesh(0.75, 0.03, 0.6, M.black, 0, 0.92));
      break;
    case 'fridge':
      g.add(boxMesh(0.85, 1.8, 0.75, M.white), boxMesh(0.04, 0.5, 0.04, M.metal, 0.3, 1.2, 0.39));
      break;
    case 'wardrobe':
      g.add(boxMesh(1.4, 2.0, 0.6, M.darkWood), boxMesh(0.02, 1.8, 0.02, M.black, 0, 1.0, 0.31));
      break;
    case 'cabinet':
      g.add(boxMesh(1.0, 1.8, 0.45, M.white), boxMesh(0.95, 0.02, 0.02, M.metal, 0, 1.2, 0.23));
      break;
    case 'shelf': {
      for (const sx of [-1.08, 1.08]) g.add(boxMesh(0.05, 1.9, 0.55, M.metal, sx, 0.95));
      for (let k = 0; k < 4; k++) {
        const y = 0.15 + k * 0.5;
        g.add(boxMesh(2.2, 0.04, 0.55, M.metal, 0, y));
        for (let n = 0; n < 5; n++) if (rnd() > 0.35) g.add(boxMesh(0.25 + rnd() * 0.15, 0.2 + rnd() * 0.15, 0.3, M.goods[Math.floor(rnd() * M.goods.length)], -0.85 + n * 0.42, y + 0.14, 0));
      }
      break;
    }
    case 'crate':
      g.add(boxMesh(0.9, 0.9, 0.9, M.crate));
      break;
    case 'couch':
    case 'chest':
    case 'barrel': {
      const m = cloneProp(f.kind as ModelName);
      if (f.kind === 'couch') m.scale.setScalar(0.78);
      if (f.kind === 'chest') m.scale.setScalar(1.4);
      g.add(m);
      break;
    }
  }
  root.add(g);
  const [w, d] = FURN_SIZE[f.kind];
  const bb = rotatedAabb(h.x + f.x, h.z + f.z, w, d, rot);
  col.addBox({ ...bb, low: true });
}

/** 地面、馬路、人行道、通往荒野的泥土路 */
function buildGround(scene: THREE.Scene) {
  const big = WORLD_HALF * 2 + 120;
  const wild = new THREE.Mesh(groundPlane(big, big, 12), new THREE.MeshStandardMaterial({ map: wildGroundTexture(1), roughness: 1 }));
  wild.receiveShadow = true;
  scene.add(wild);
  const lawn = new THREE.Mesh(groundPlane(TOWN_HALF * 2, TOWN_HALF * 2, 10), new THREE.MeshStandardMaterial({ map: lawnTexture(1), roughness: 1 }));
  lawn.position.y = 0.006;
  lawn.receiveShadow = true;
  scene.add(lawn);
  const asphalt = new THREE.MeshStandardMaterial({ map: asphaltTexture(1), roughness: 0.95 });
  const L = TOWN_HALF * 2;
  const ew = new THREE.Mesh(groundPlane(L, ROAD_HALF * 2, 8), asphalt);
  ew.position.y = 0.014;
  const ns = new THREE.Mesh(groundPlane(ROAD_HALF * 2, L, 8), asphalt);
  ns.position.y = 0.012;
  ew.receiveShadow = ns.receiveShadow = true;
  scene.add(ew, ns);
  // 中線虛線
  const dashes: THREE.BufferGeometry[] = [];
  for (let t = -TOWN_HALF + 2; t < TOWN_HALF - 2; t += 5) {
    if (Math.abs(t) < ROAD_HALF + 2) continue;
    const a = new THREE.PlaneGeometry(2.2, 0.16);
    a.rotateX(-Math.PI / 2);
    a.translate(t, 0.02, 0);
    dashes.push(a);
    const b = new THREE.PlaneGeometry(0.16, 2.2);
    b.rotateX(-Math.PI / 2);
    b.translate(0, 0.02, t);
    dashes.push(b);
  }
  scene.add(new THREE.Mesh(mergeGeometries(dashes), new THREE.MeshStandardMaterial({ color: 0xc9b04a, roughness: 0.8 })));
  // 人行道
  const walkMat = new THREE.MeshStandardMaterial({ map: sidewalkTexture(1), roughness: 1 });
  const walks: THREE.BufferGeometry[] = [];
  const ww = WALK_HALF - ROAD_HALF;
  const seg = TOWN_HALF - WALK_HALF;
  for (const s of [-1, 1]) {
    for (const side of [-1, 1]) {
      const cxs = side * (WALK_HALF + seg / 2);
      const g1 = groundPlane(seg, ww, 2.2);
      g1.translate(cxs, 0.05, s * (ROAD_HALF + ww / 2));
      const g2 = groundPlane(ww, seg, 2.2);
      g2.translate(s * (ROAD_HALF + ww / 2), 0.05, cxs);
      const g3 = groundPlane(ww, ww, 2.2);
      g3.translate(side * (ROAD_HALF + ww / 2), 0.05, s * (ROAD_HALF + ww / 2));
      walks.push(g1, g2, g3);
    }
  }
  const walkMesh = new THREE.Mesh(mergeGeometries(walks), walkMat);
  walkMesh.receiveShadow = true;
  scene.add(walkMesh);
  // 通往荒野的泥土路
  const dirt = new THREE.MeshStandardMaterial({ map: dirtTexture(1), roughness: 1 });
  const out = WORLD_HALF + 30 - TOWN_HALF;
  const dg: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const a = groundPlane(out, 5, 4);
    a.translate(s * (TOWN_HALF + out / 2), 0.01, 0);
    const b = groundPlane(5, out, 4);
    b.translate(0, 0.01, s * (TOWN_HALF + out / 2));
    dg.push(a, b);
  }
  const dm = new THREE.Mesh(mergeGeometries(dg), dirt);
  dm.receiveShadow = true;
  scene.add(dm);
}

function placeProp(scene: THREE.Scene, col: CollisionWorld, model: ModelName, x: number, z: number, rot: number, coll: { w: number; d: number } | { r: number } | null, scale = 1) {
  const o = cloneProp(model);
  o.position.set(x, 0, z);
  o.rotation.y = rot;
  o.scale.setScalar(scale);
  scene.add(o);
  if (coll && 'r' in coll) col.addCircle({ x, z, r: coll.r });
  else if (coll) col.addBox(rotatedAabb(x, z, coll.w * scale, coll.d * scale, rot));
  return o;
}

const bulbMat = new THREE.MeshStandardMaterial({ color: 0x332e22, emissive: 0xffd98a, emissiveIntensity: 0 });
let poolTex: THREE.CanvasTexture | null = null;
function lightPoolTexture() {
  if (poolTex) return poolTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,214,140,0.9)');
  g.addColorStop(0.5, 'rgba(255,190,110,0.35)');
  g.addColorStop(1, 'rgba(255,170,90,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  poolTex = new THREE.CanvasTexture(c);
  poolTex.colorSpace = THREE.SRGBColorSpace;
  return poolTex;
}

function buildProps(scene: THREE.Scene, col: CollisionWorld): Lamp[] {
  const lamps: Lamp[] = [];
  const poolMat = new THREE.MeshBasicMaterial({ map: lightPoolTexture(), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
  // 路燈：沿兩條大街，每 18 公尺一盞，交錯兩側
  let k = 0;
  for (let t = -TOWN_HALF + 8; t <= TOWN_HALF - 6; t += 18) {
    if (Math.abs(t) < 10) continue;
    k++;
    const sEW = k % 2 ? 1 : -1;
    const spots = [
      { x: t, z: sEW * (WALK_HALF - 0.5), rot: sEW > 0 ? Math.PI : 0 },
      { x: -sEW * (WALK_HALF - 0.5), z: t, rot: sEW > 0 ? Math.PI / 2 : -Math.PI / 2 },
    ];
    for (const sp of spots) {
      placeProp(scene, col, 'streetlights', sp.x, sp.z, sp.rot, { r: 0.25 });
      const ax = Math.sin(sp.rot) * 2.6;
      const az = Math.cos(sp.rot) * 2.6;
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), bulbMat);
      bulb.position.set(sp.x + ax, 6.25, sp.z + az);
      scene.add(bulb);
      const pool = new THREE.Mesh(new THREE.CircleGeometry(5.5, 24), poolMat);
      pool.rotation.x = -Math.PI / 2;
      pool.position.set(sp.x + ax, 0.07, sp.z + az);
      pool.renderOrder = 2;
      scene.add(pool);
      lamps.push({ bulb, pool });
    }
  }
  // 廢棄車輛
  for (const c of CARS) placeProp(scene, col, c.model as ModelName, c.x, c.z, c.rot, { w: 2.3, d: 5.1 });
  // 鎮口檢查哨：路障、三角錐、塑膠拒馬
  const gates = [
    { x: TOWN_HALF - 2, z: 0, along: 'z' },
    { x: -(TOWN_HALF - 2), z: 0, along: 'z' },
    { x: 0, z: TOWN_HALF - 2, along: 'x' },
    { x: 0, z: -(TOWN_HALF - 2), along: 'x' },
  ];
  gates.forEach((g, i) => {
    const rot = g.along === 'z' ? Math.PI / 2 : 0;
    const off = (n: number) => (g.along === 'z' ? { x: g.x, z: g.z + n } : { x: g.x + n, z: g.z });
    const a = off(-2.6);
    const b = off(2.9);
    placeProp(scene, col, i % 2 ? 'trafficbarrier_1' : 'plasticbarrier', a.x, a.z, rot + 0.1, { w: 2.4, d: 0.6 });
    placeProp(scene, col, 'trafficbarrier_2', b.x, b.z, rot - 0.2, { w: 2.0, d: 0.6 });
    const c = off(0.4);
    placeProp(scene, col, 'trafficcone_1', c.x + 1, c.z + 1, i, null);
  });
  placeProp(scene, col, 'townsign', TOWN_HALF + 6, 6.5, Math.PI / 2, { w: 6, d: 1 }, 0.9);
  placeProp(scene, col, 'watertower', WATER_TOWER.x, WATER_TOWER.z, 0.3, { r: 1.5 });
  placeProp(scene, col, 'container_green', 30, -33, 0.05, { w: 5.7, d: 2.6 });
  placeProp(scene, col, 'container_red', 27, 52, Math.PI / 2 - 0.1, { w: 5.7, d: 2.6 });
  placeProp(scene, col, 'wheels_stack', 26, 36, 0, { r: 0.6 });
  placeProp(scene, col, 'wheels_stack', 27.2, 37.6, 0.7, { r: 0.6 });
  placeProp(scene, col, 'pipes', 44, -33, 0.4, { w: 3, d: 1.2 });
  placeProp(scene, col, 'pallet', 23, -28, 0.2, null);
  placeProp(scene, col, 'pallet_broken', 9, -25, 1.2, null);
  placeProp(scene, col, 'cinderblock', 10, -26.5, 0.3, { r: 0.3 });
  // 消防栓、垃圾袋、油桶散落街頭
  const rnd = mulberry32(777);
  for (const [x, z] of [[-9, 5.4], [21, -5.4], [-33, 5.4], [5.4, -40], [-5.4, 33], [40, 5.4]] as const) placeProp(scene, col, 'firehydrant', x, z, rnd() * 6, { r: 0.25 });
  for (let i = 0; i < 16; i++) {
    const h = HOUSES[i % HOUSES.length];
    const x = h.x + (rnd() - 0.5) * (h.w + 3);
    const z = h.z + (h.d / 2 + 1.2) * (rnd() > 0.5 ? 1 : -1);
    if (col.blocked(x, z, 0.6)) continue;
    placeProp(scene, col, rnd() > 0.5 ? 'trashbag_1' : 'trashbag_2', x, z, rnd() * 6, { r: 0.4 });
  }
  for (let i = 0; i < 6; i++) {
    const x = (rnd() - 0.5) * 2 * (TOWN_HALF - 8);
    const z = (rnd() - 0.5) * 2 * (TOWN_HALF - 8);
    if (Math.abs(x) < WALK_HALF + 1 || Math.abs(z) < WALK_HALF + 1 || col.blocked(x, z, 1.2)) continue;
    placeProp(scene, col, 'barrel', x, z, rnd() * 6, { r: 0.4 });
  }
  // 路上的血跡
  for (let i = 0; i < 12; i++) {
    const along = (rnd() - 0.5) * 2 * (TOWN_HALF - 6);
    const across = (rnd() - 0.5) * 2 * (ROAD_HALF - 0.5);
    const [x, z] = rnd() > 0.5 ? [along, across] : [across, along];
    placeProp(scene, col, rnd() > 0.5 ? 'blood_1' : 'blood_2', x, z, rnd() * 6, null, 0.8 + rnd() * 0.6);
  }
  return lamps;
}

export function buildTown(scene: THREE.Scene, col: CollisionWorld): Town {
  buildGround(scene);
  const houses = HOUSES.map((h) => buildHouse(h, scene, col));
  const lamps = buildProps(scene, col);
  return { houses, doors: houses.map((h) => h.door), windows: houses.flatMap((h) => h.windows), lamps };
}

/** 門的動畫（每幀）*/
export function updateDoors(doors: Door[], dt: number) {
  for (const d of doors) {
    const target = d.open ? 1 : 0;
    if (d.angle !== target) {
      d.angle += Math.sign(target - d.angle) * Math.min(Math.abs(target - d.angle), dt * 3.5);
      d.pivot.rotation.y = d.pivot.userData.baseRot + d.swing * d.angle * (Math.PI / 2) * 0.95;
    }
    d.collider.enabled = (!d.open && !d.broken) || d.bar > 0;
  }
}
