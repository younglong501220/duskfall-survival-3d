import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CollisionWorld } from './collision';
import { HOUSES, TOWN_HALF, WALK_HALF, WORLD_HALF } from './layout';
import { mulberry32 } from './rng';
import { barkTexture, needleTexture, rockTexture } from './textures';

// 荒野：哥德風松樹、枯樹、石頭、莓果叢、草叢（全部 instanced，手機也跑得動）

export type NodeKind = 'tree' | 'deadtree' | 'rock' | 'bush' | 'grass' | 'sapling' | 'flint' | 'flower' | 'mushroom';

export interface ResourceNode {
  kind: NodeKind;
  x: number;
  z: number;
  scale: number;
  /** 在 gather 清單裡的編號（存檔用）*/
  id: number;
  /** 0 = 採光了（樹變樹樁、草不見），1 = 完整 */
  vis: number;
  /** 這個節點畫在哪些 instanced mesh 的第幾個 */
  refs: { mesh: THREE.InstancedMesh; i: number; role: 'trunk' | 'crown' | 'part' | 'fruit' }[];
}

export interface Wilds {
  nodes: ResourceNode[];
  /** 全部可以採集的東西，依 id 排 */
  gather: ResourceNode[];
  /** 擋住鏡頭的樹會縮矮（跟房子切開一樣）*/
  treeLayers: { mesh: THREE.InstancedMesh; list: ResourceNode[] }[];
  treeCut: Map<THREE.InstancedMesh, Float32Array>;
  grass: THREE.InstancedMesh;
  grassMax: number;
  grid: Map<string, ResourceNode[]>;
}

const CELL = 6;
const cellKey = (x: number, z: number) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

/** 找玩家附近最近、還可以採的節點 */
export function nearestNode(w: Wilds, x: number, z: number, maxR: number, ok: (n: ResourceNode) => boolean): ResourceNode | null {
  let best: ResourceNode | null = null;
  let bd = maxR * maxR;
  const cx = Math.floor(x / CELL);
  const cz = Math.floor(z / CELL);
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++) {
      const list = w.grid.get(`${cx + i},${cz + j}`);
      if (!list) continue;
      for (const n of list) {
        const d = (n.x - x) ** 2 + (n.z - z) ** 2;
        if (d < bd && ok(n)) {
          bd = d;
          best = n;
        }
      }
    }
  return best;
}

const tmpM = new THREE.Object3D();
function nodeMatrix(n: ResourceNode, role: string, sy: number, mesh: THREE.InstancedMesh, i: number, base?: { x: number; z: number }) {
  const px = base ? base.x : n.x;
  const pz = base ? base.z : n.z;
  tmpM.position.set(px, 0, pz);
  tmpM.rotation.set(0, (px * 13.1 + pz * 7.7) % (Math.PI * 2), 0);
  let s = n.scale;
  let y = sy;
  if (n.vis < 1) {
    if (n.kind === 'tree' || n.kind === 'deadtree') {
      if (role === 'crown') s = 0;
      else y *= n.kind === 'tree' ? 0.12 : 0.18;
    } else if (n.kind === 'rock') {
      s *= 0.35 + n.vis * 0.65;
    } else if (n.kind === 'sapling') {
      s *= n.vis > 0 ? 1 : 0.35;
    } else if (n.kind === 'bush') {
      if (role === 'fruit') s = 0;
    } else {
      s = 0;
    }
  }
  tmpM.scale.set(s, s * y, s);
  tmpM.updateMatrix();
  mesh.setMatrixAt(i, tmpM.matrix);
}

/** 採集後更新外觀 */
export function refreshNode(w: Wilds, n: ResourceNode) {
  const cutLayer = w.treeLayers.find((l) => n.refs.some((r) => r.mesh === l.mesh));
  for (const r of n.refs) {
    let sy = 1;
    if (cutLayer) {
      const cut = w.treeCut.get(r.mesh);
      if (cut) sy = 1 - cut[r.i] * 0.82;
    }
    const fruit = r.role === 'fruit' ? fruitPos.get(r.mesh)?.[r.i] : undefined;
    nodeMatrix(n, r.role, sy, r.mesh, r.i, fruit);
    r.mesh.instanceMatrix.needsUpdate = true;
  }
}
const fruitPos = new Map<THREE.InstancedMesh, { x: number; z: number }[]>();

function inTownLot(x: number, z: number, pad: number) {
  for (const h of HOUSES) {
    if (Math.abs(x - h.x) < h.w / 2 + pad && Math.abs(z - h.z) < h.d / 2 + pad) return true;
  }
  return false;
}

function onRoad(x: number, z: number) {
  const ax = Math.abs(x);
  const az = Math.abs(z);
  if (ax <= TOWN_HALF && az <= TOWN_HALF) return ax < WALK_HALF + 1 || az < WALK_HALF + 1;
  return ax < 4 || az < 4;
}

function pineGeometry(): { trunk: THREE.BufferGeometry; crown: THREE.BufferGeometry } {
  const trunk = new THREE.CylinderGeometry(0.16, 0.32, 2.4, 7);
  trunk.translate(0, 1.2, 0);
  const layers: THREE.BufferGeometry[] = [];
  const tiers = [
    { r: 2.1, h: 2.6, y: 1.5 },
    { r: 1.6, h: 2.3, y: 2.9 },
    { r: 1.05, h: 2.0, y: 4.2 },
  ];
  for (const t of tiers) {
    const c = new THREE.ConeGeometry(t.r, t.h, 8, 1);
    // 讓邊緣參差不齊（哥德風的尖刺）
    const p = c.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) < -t.h / 2 + 0.01) {
        const k = 1 + (i % 2 ? 0.18 : -0.12);
        p.setX(i, p.getX(i) * k);
        p.setZ(i, p.getZ(i) * k);
        p.setY(i, p.getY(i) - (i % 2 ? 0.25 : 0));
      }
    }
    c.translate(0, t.y + t.h / 2, 0);
    layers.push(c.toNonIndexed());
  }
  const crown = mergeGeometries(layers);
  crown.computeVertexNormals();
  return { trunk, crown };
}

function deadTreeGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const t = new THREE.CylinderGeometry(0.1, 0.28, 4.2, 6);
  t.translate(0, 2.1, 0);
  parts.push(t.toNonIndexed());
  const branches = [
    { y: 2.4, a: 0.6, l: 1.6, r: 0.5 },
    { y: 3.0, a: -0.8, l: 1.3, r: 2.4 },
    { y: 3.5, a: 0.7, l: 1.0, r: 4.1 },
  ];
  for (const b of branches) {
    const c = new THREE.CylinderGeometry(0.03, 0.08, b.l, 5);
    c.translate(0, b.l / 2, 0);
    c.rotateZ(b.a);
    c.rotateY(b.r);
    c.translate(0, b.y, 0);
    parts.push(c.toNonIndexed());
  }
  const g = mergeGeometries(parts);
  g.computeVertexNormals();
  return g;
}

function bushGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const blobs = [
    [0, 0.45, 0, 0.6],
    [0.45, 0.35, 0.15, 0.45],
    [-0.4, 0.35, -0.1, 0.48],
    [0.1, 0.4, -0.42, 0.42],
  ];
  for (const [x, y, z, r] of blobs) {
    const s = new THREE.IcosahedronGeometry(r, 1);
    s.translate(x, y, z);
    parts.push(s.toNonIndexed());
  }
  return mergeGeometries(parts);
}

function grassTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const rnd = mulberry32(42);
  for (let i = 0; i < 14; i++) {
    const x = 8 + rnd() * 48;
    ctx.strokeStyle = ['#6f7a3c', '#55622e', '#8a8044', '#4a5a2a'][i % 4];
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x, 64);
    ctx.quadraticCurveTo(x + (rnd() - 0.5) * 10, 34, x + (rnd() - 0.5) * 18, 8 + rnd() * 20);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildWilds(scene: THREE.Scene, col: CollisionWorld): Wilds {
  const rnd = mulberry32(20261216);
  const nodes: ResourceNode[] = [];
  const taken: { x: number; z: number; r: number }[] = [];
  const free = (x: number, z: number, r: number) => {
    for (const t of taken) if ((t.x - x) ** 2 + (t.z - z) ** 2 < (t.r + r) ** 2) return false;
    return !col.blocked(x, z, r);
  };
  const pick = (wild: boolean, outerRing = false) => {
    for (let tries = 0; tries < 30; tries++) {
      const lim = outerRing ? WORLD_HALF + 28 : WORLD_HALF;
      const x = (rnd() * 2 - 1) * lim;
      const z = (rnd() * 2 - 1) * lim;
      const m = Math.max(Math.abs(x), Math.abs(z));
      if (outerRing && m < WORLD_HALF - 2) continue;
      if (wild && m < TOWN_HALF + 3) continue;
      if (!wild && (m > TOWN_HALF - 3 || inTownLot(x, z, 2.5))) continue;
      if (onRoad(x, z)) continue;
      return { x, z };
    }
    return null;
  };

  const add = (kind: ResourceNode['kind'], count: number, radius: number, wild: boolean, scaleMin: number, scaleMax: number, collide: number, ring = false) => {
    for (let i = 0; i < count; i++) {
      const p = pick(wild, ring);
      if (!p) continue;
      const scale = scaleMin + rnd() * (scaleMax - scaleMin);
      if (!free(p.x, p.z, radius * scale)) continue;
      taken.push({ x: p.x, z: p.z, r: radius * scale });
      nodes.push({ kind, x: p.x, z: p.z, scale, id: -1, vis: 1, refs: [] });
      if (collide > 0 && Math.max(Math.abs(p.x), Math.abs(p.z)) < WORLD_HALF + 2) col.addCircle({ x: p.x, z: p.z, r: collide * scale });
    }
  };

  add('tree', 760, 1.4, true, 0.8, 1.7, 0.35);
  add('tree', 520, 1.2, true, 1.0, 1.9, 0.35, true); // 邊界密林
  add('tree', 22, 1.6, false, 0.8, 1.2, 0.35);
  add('deadtree', 140, 1.0, true, 0.8, 1.4, 0.25);
  add('deadtree', 10, 1.0, false, 0.8, 1.1, 0.25);
  add('rock', 200, 1.1, true, 0.5, 1.5, 0.85);
  add('bush', 170, 0.9, true, 0.7, 1.2, 0);
  add('bush', 20, 0.9, false, 0.6, 1.0, 0);
  add('sapling', 120, 0.5, true, 0.7, 1.1, 0);
  add('flint', 170, 0.4, true, 0.8, 1.2, 0);
  add('flint', 14, 0.4, false, 0.8, 1.1, 0);
  add('flower', 230, 0.5, true, 0.8, 1.2, 0);
  // 松林菇長在松樹旁邊
  const pines = nodes.filter((n) => n.kind === 'tree');
  for (let i = 0; i < 170; i++) {
    const t = pines[Math.floor(rnd() * pines.length)];
    const a = rnd() * Math.PI * 2;
    const x = t.x + Math.cos(a) * (0.9 + rnd() * 0.6) * t.scale;
    const z = t.z + Math.sin(a) * (0.9 + rnd() * 0.6) * t.scale;
    if (Math.max(Math.abs(x), Math.abs(z)) > WORLD_HALF - 1 || col.blocked(x, z, 0.2)) continue;
    nodes.push({ kind: 'mushroom', x, z, scale: 0.8 + rnd() * 0.5, id: -1, vis: 1, refs: [] });
  }

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const make = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    list: ResourceNode[],
    role: 'trunk' | 'crown' | 'part' | 'fruit' = 'part',
    tint?: (c: THREE.Color, n: ResourceNode) => void,
    shadows = true,
  ) => {
    const im = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
    list.forEach((n, i) => {
      dummy.position.set(n.x, 0, n.z);
      dummy.rotation.set(0, (n.x * 13.1 + n.z * 7.7) % (Math.PI * 2), 0);
      dummy.scale.set(n.scale, n.scale, n.scale);
      dummy.updateMatrix();
      im.setMatrixAt(i, dummy.matrix);
      if (tint) {
        tint(color, n);
        im.setColorAt(i, color);
      }
      n.refs.push({ mesh: im, i, role });
    });
    im.count = list.length;
    im.castShadow = shadows;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    scene.add(im);
    return im;
  };

  const trees = nodes.filter((n) => n.kind === 'tree');
  const { trunk, crown } = pineGeometry();
  const barkMat = new THREE.MeshStandardMaterial({ map: barkTexture(), roughness: 1 });
  const needleMat = new THREE.MeshStandardMaterial({ map: needleTexture(), roughness: 1, flatShading: true });
  const trunkMesh = make(trunk, barkMat, trees, 'trunk');
  const crownMesh = make(crown, needleMat, trees, 'crown', (c, n) => c.setHSL(0.36 + ((n.x * 0.37) % 0.05), 0.25, 0.5 + ((n.z * 0.13) % 0.15)));

  const dead = nodes.filter((n) => n.kind === 'deadtree');
  const deadMesh = make(deadTreeGeometry(), new THREE.MeshStandardMaterial({ color: 0x3b2e24, roughness: 1, flatShading: true }), dead, 'trunk');

  const rockGeo = new THREE.IcosahedronGeometry(1, 0);
  const rp = rockGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < rp.count; i++) {
    const y = rp.getY(i);
    rp.setY(i, y > 0 ? y * 0.7 : y * 0.25);
  }
  rockGeo.computeVertexNormals();
  make(rockGeo, new THREE.MeshStandardMaterial({ map: rockTexture(), roughness: 1, flatShading: true }), nodes.filter((n) => n.kind === 'rock'), 'part', (c, n) => c.setScalar(0.75 + ((n.x * 0.71) % 0.3)));

  const bushes = nodes.filter((n) => n.kind === 'bush');
  make(bushGeometry(), new THREE.MeshStandardMaterial({ color: 0x2f4a2a, roughness: 1, flatShading: true }), bushes, 'part', (c, n) => c.setHSL(0.3 + ((n.z * 0.11) % 0.06), 0.35, 0.28));
  // 莓果：每叢 5 顆，摘了就不見，過幾天長回來
  const berryGeo = new THREE.SphereGeometry(0.075, 6, 5);
  berryGeo.translate(0, 0.55, 0);
  const berryCount = bushes.length * 5;
  const berryMesh = new THREE.InstancedMesh(berryGeo, new THREE.MeshStandardMaterial({ color: 0xa3263a, roughness: 0.5 }), berryCount);
  const bpos: { x: number; z: number }[] = [];
  bushes.forEach((b, bi) => {
    for (let k = 0; k < 5; k++) {
      const a = k * 1.25 + bi;
      const p = { x: b.x + Math.cos(a) * 0.55 * b.scale, z: b.z + Math.sin(a) * 0.55 * b.scale };
      const i = bi * 5 + k;
      bpos[i] = p;
      dummy.position.set(p.x, 0, p.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(b.scale);
      dummy.updateMatrix();
      berryMesh.setMatrixAt(i, dummy.matrix);
      b.refs.push({ mesh: berryMesh, i, role: 'fruit' });
    }
  });
  fruitPos.set(berryMesh, bpos);
  berryMesh.computeBoundingSphere();
  scene.add(berryMesh);

  const sapGeo = new THREE.ConeGeometry(0.35, 1.2, 6);
  sapGeo.translate(0, 0.6, 0);
  make(sapGeo, new THREE.MeshStandardMaterial({ color: 0x4a5a2a, roughness: 1, flatShading: true }), nodes.filter((n) => n.kind === 'sapling'));

  // 燧石：地上的小碎石片
  const flintGeo = new THREE.TetrahedronGeometry(0.16, 0);
  flintGeo.translate(0, 0.07, 0);
  make(flintGeo, new THREE.MeshStandardMaterial({ color: 0x5d6b7a, roughness: 0.4, metalness: 0.1, flatShading: true }), nodes.filter((n) => n.kind === 'flint'), 'part', undefined, false);

  // 暮光花：細莖＋黃色花瓣
  const stem = new THREE.CylinderGeometry(0.012, 0.015, 0.35, 4);
  stem.translate(0, 0.175, 0);
  const petal = new THREE.CircleGeometry(0.1, 6);
  petal.rotateX(-Math.PI / 2 + 0.3);
  petal.translate(0, 0.36, 0);
  const center = new THREE.SphereGeometry(0.035, 6, 4);
  center.translate(0, 0.37, 0);
  const flowerGeo = mergeGeometries([stem.toNonIndexed(), petal.toNonIndexed(), center.toNonIndexed()]);
  const flowers = nodes.filter((n) => n.kind === 'flower');
  make(flowerGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide, emissive: 0x332a00 }), flowers, 'part', (c, n) => c.setHSL(0.12 + ((n.x * 0.07) % 0.05), 0.85, 0.55), false);

  // 松林菇：白梗紅傘
  const mStem = new THREE.CylinderGeometry(0.035, 0.045, 0.14, 6);
  mStem.translate(0, 0.07, 0);
  const cap = new THREE.SphereGeometry(0.11, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2);
  cap.scale(1, 0.6, 1);
  cap.translate(0, 0.13, 0);
  const mushGeo = mergeGeometries([mStem.toNonIndexed(), cap.toNonIndexed()]);
  make(mushGeo, new THREE.MeshStandardMaterial({ color: 0xb8553a, roughness: 0.7 }), nodes.filter((n) => n.kind === 'mushroom'), 'part', (c, n) => c.setHSL(0.03 + ((n.z * 0.03) % 0.04), 0.55, 0.45), false);

  // 草叢（交叉的兩片）
  const g1 = new THREE.PlaneGeometry(0.9, 0.7);
  g1.translate(0, 0.35, 0);
  const g2 = g1.clone();
  g2.rotateY(Math.PI / 2);
  const grassGeo = mergeGeometries([g1, g2]);
  const grassMat = new THREE.MeshStandardMaterial({ map: grassTexture(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1 });
  const grassList: ResourceNode[] = [];
  for (let i = 0; i < 2600; i++) {
    const p = pick(i % 5 !== 0);
    if (!p) continue;
    grassList.push({ kind: 'grass', x: p.x, z: p.z, scale: 0.7 + rnd() * 0.7, id: -1, vis: 1, refs: [] });
  }
  const grass = make(grassGeo, grassMat, grassList, 'part', undefined, false);
  const treeLayers = [
    { mesh: trunkMesh, list: trees },
    { mesh: crownMesh, list: trees },
    { mesh: deadMesh, list: dead },
  ];
  const treeCut = new Map<THREE.InstancedMesh, Float32Array>();
  treeLayers.forEach((l) => treeCut.set(l.mesh, new Float32Array(l.list.length)));

  // 可以採集的清單（邊界密林不算）與空間索引
  const gather: ResourceNode[] = [];
  const grid = new Map<string, ResourceNode[]>();
  for (const n of [...nodes, ...grassList]) {
    if (Math.max(Math.abs(n.x), Math.abs(n.z)) > WORLD_HALF - 0.5) continue;
    n.id = gather.length;
    gather.push(n);
    const k = cellKey(n.x, n.z);
    let l = grid.get(k);
    if (!l) grid.set(k, (l = []));
    l.push(n);
  }
  return { nodes, gather, grass, grassMax: grassList.length, treeLayers, treeCut, grid };
}

/** 擋在鏡頭和玩家中間的樹，縮成矮樹樁，玩家才看得到自己 */
export function updateTreeCutaway(w: Wilds, camX: number, camZ: number, px: number, pz: number, dt: number) {
  const dx = px - camX;
  const dz = pz - camZ;
  const len2 = dx * dx + dz * dz || 1;
  for (const layer of w.treeLayers) {
    const cut = w.treeCut.get(layer.mesh)!;
    let dirty = false;
    for (let i = 0; i < layer.list.length; i++) {
      const n = layer.list[i];
      if (Math.abs(n.x - px) > 30 || Math.abs(n.z - pz) > 30) {
        if (cut[i] === 0) continue;
      }
      // 樹離「鏡頭→玩家」這條線多近
      let t = ((n.x - camX) * dx + (n.z - camZ) * dz) / len2;
      t = Math.max(0, Math.min(1.15, t));
      const qx = camX + dx * t - n.x;
      const qz = camZ + dz * t - n.z;
      const near = qx * qx + qz * qz < (2.2 * n.scale) ** 2 && t > 0.15;
      const nearPlayer = (n.x - px) ** 2 + (n.z - pz) ** 2 < 9;
      const target = near || nearPlayer ? 1 : 0;
      if (cut[i] === target) continue;
      cut[i] += Math.sign(target - cut[i]) * Math.min(Math.abs(target - cut[i]), dt * 4);
      const sy = 1 - cut[i] * 0.82;
      const role = layer.mesh === w.treeLayers[1].mesh ? 'crown' : 'trunk';
      nodeMatrix(n, role, sy, layer.mesh, i);
      dirty = true;
      continue;
    }
    if (dirty) layer.mesh.instanceMatrix.needsUpdate = true;
  }
}

