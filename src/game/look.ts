import * as THREE from 'three';

// 主角打扮：衣服、褲子、鞋子、頭髮、膚色、眼睛換顏色，再加一頂頭飾。
// 模型全身是一整塊，所以「換顏色」是把各部位的點改指到自己的顏色格子，
// 再把那些格子塗成玩家選的顏色。頭飾是另外做的小模型，掛在頭的骨頭上。

export type Slot = 'hat' | 'hair' | 'skin' | 'eyes' | 'top' | 'pants' | 'shoes';
export type HatId = 'none' | 'builtin' | 'cap' | 'beanie' | 'helmet' | 'scarf' | 'band';
export type BaseBody = 'Lis' | 'Sam' | 'Matt' | 'Shaun';

export interface Look {
  /** 各部位的顏色（沒寫就是原本的顏色） */
  c?: Partial<Record<Slot, number>>;
  hat?: HatId;
}

export const SLOT_LABEL: Record<Slot, string> = {
  hat: '頭飾',
  hair: '頭髮',
  skin: '膚色',
  eyes: '眼睛',
  top: '衣服',
  pants: '褲子',
  shoes: '鞋子',
};

export const COLOR_SLOTS: Slot[] = ['hair', 'skin', 'eyes', 'top', 'pants', 'shoes', 'hat'];

const CLOTH = [0x1e1e1e, 0x3c3c4b, 0x8a8f96, 0xe6e6e6, 0x283c6e, 0x2f6fb5, 0x467846, 0x4e694b, 0x6b5a3a, 0x96825a, 0xbd8e30, 0xaf6c1c, 0xb03a2e, 0x96325a];

export const SWATCHES: Record<Slot, number[]> = {
  skin: [0xfde0c5, 0xf1c27d, 0xe0ac69, 0xc09264, 0xa5703c, 0x7c4e26, 0x5c3a1e, 0x3d2614],
  hair: [0x141414, 0x2a2927, 0x4c3a21, 0x6e4628, 0xa5642a, 0xd8b25c, 0x923c12, 0x225385, 0x96325a, 0x3f8f5a, 0xe06aa4, 0xd9d9d9],
  eyes: [0x141414, 0x3b2414, 0x2f5d8c, 0x3f7d4a, 0x7a5a2a, 0x6b6b6b, 0x8a2a2a, 0x6a3d8f],
  top: CLOTH,
  pants: CLOTH,
  shoes: CLOTH,
  hat: [0xd4b21c, 0xe07b1c, ...CLOTH],
};

export const HATS: { id: HatId; label: string; icon: string }[] = [
  { id: 'none', label: '不戴', icon: '🚫' },
  { id: 'builtin', label: '原本的帽子', icon: '⭐' },
  { id: 'cap', label: '鴨舌帽', icon: '🧢' },
  { id: 'beanie', label: '毛帽', icon: '🧶' },
  { id: 'helmet', label: '安全帽', icon: '⛑️' },
  { id: 'scarf', label: '頭巾', icon: '🏴‍☠️' },
  { id: 'band', label: '髮帶', icon: '🎽' },
];

/** 每種頭飾第一次戴上時的顏色 */
const HAT_DEFAULT: Record<HatId, number> = {
  none: 0x888888,
  builtin: 0x888888,
  cap: 0xb03a2e,
  beanie: 0x3c3c4b,
  helmet: 0xd4b21c,
  scarf: 0x96325a,
  band: 0xb03a2e,
};

// 每個部位用哪些顏色、在多高的地方（0 腳底、1 頭頂）。
// 第一條是主要顏色，其他同部位的顏色跟著深淺一起換。
interface Rule {
  slot: Slot;
  color: number;
  lo: number;
  hi: number;
  tag?: 'mohawk';
}

interface BodyInfo {
  rules: Rule[];
  /** 模型原本的範圍，用來把下面的頭部尺寸換算成實際大小 */
  box: [number, number, number, number, number, number];
  /** 頭：眉毛高度、頭頂、頭的中心前後位置、左右半寬、前後半寬 */
  head: { brow: number; top: number; cz: number; rx: number; rz: number };
  hasHat: boolean;
}

export const BODIES: Record<BaseBody, BodyInfo> = {
  Lis: {
    rules: [
      { slot: 'hair', color: 0x225385, lo: 0.7, hi: 1, tag: 'mohawk' },
      { slot: 'hair', color: 0x2a2929, lo: 0.62, hi: 1 },
      { slot: 'skin', color: 0xc09264, lo: 0, hi: 1 },
      { slot: 'eyes', color: 0x141414, lo: 0.64, hi: 1 },
      { slot: 'top', color: 0xbd8e30, lo: 0, hi: 1 },
      { slot: 'pants', color: 0x466469, lo: 0, hi: 1 },
      { slot: 'shoes', color: 0x632125, lo: 0, hi: 1 },
    ],
    box: [-1.0214, -0.0051, -0.4144, 1.0214, 1.7124, 0.2369],
    head: { brow: 1.27, top: 1.46, cz: -0.145, rx: 0.215, rz: 0.245 },
    hasHat: false,
  },
  Sam: {
    rules: [
      { slot: 'hat', color: 0xac741d, lo: 0.7, hi: 1 },
      { slot: 'hat', color: 0xb2b2b2, lo: 0.8, hi: 1 },
      { slot: 'hair', color: 0x4c3a21, lo: 0.55, hi: 1 },
      { slot: 'hair', color: 0x2a2927, lo: 0.8, hi: 1 },
      { slot: 'skin', color: 0x7c4e26, lo: 0, hi: 1 },
      { slot: 'eyes', color: 0x141414, lo: 0.7, hi: 1 },
      { slot: 'top', color: 0x504c43, lo: 0, hi: 1 },
      { slot: 'pants', color: 0x2a2927, lo: 0.2, hi: 0.45 },
      { slot: 'shoes', color: 0x333333, lo: 0, hi: 0.15 },
    ],
    box: [-1.0214, -0.0051, -0.3926, 1.0214, 1.5252, 0.1485],
    head: { brow: 1.255, top: 1.435, cz: -0.11, rx: 0.235, rz: 0.255 },
    hasHat: true,
  },
  Matt: {
    rules: [
      { slot: 'hair', color: 0x312515, lo: 0.6, hi: 1 },
      { slot: 'skin', color: 0x7c4e26, lo: 0, hi: 1 },
      { slot: 'eyes', color: 0x141414, lo: 0.7, hi: 1 },
      { slot: 'top', color: 0xaf6c1c, lo: 0, hi: 1 },
      { slot: 'pants', color: 0x4e694b, lo: 0, hi: 1 },
      { slot: 'shoes', color: 0x2a2927, lo: 0, hi: 0.15 },
    ],
    box: [-1.0042, -0.0051, -0.4123, 1.0042, 1.5026, 0.136],
    head: { brow: 1.29, top: 1.495, cz: -0.11, rx: 0.215, rz: 0.25 },
    hasHat: false,
  },
  Shaun: {
    rules: [
      { slot: 'hat', color: 0x466469, lo: 0.8, hi: 1 },
      { slot: 'hat', color: 0xc0c0c0, lo: 0.8, hi: 1 },
      { slot: 'hair', color: 0x923c12, lo: 0.6, hi: 1 },
      { slot: 'skin', color: 0xc09264, lo: 0, hi: 1 },
      { slot: 'eyes', color: 0x141414, lo: 0.7, hi: 1 },
      { slot: 'top', color: 0x4e694b, lo: 0.3, hi: 0.7 },
      { slot: 'pants', color: 0x466469, lo: 0.1, hi: 0.45 },
      { slot: 'shoes', color: 0x946529, lo: 0, hi: 0.2 },
    ],
    box: [-1.0054, -0.0051, -0.5982, 1.0054, 1.5291, 0.269],
    head: { brow: 1.29, top: 1.47, cz: -0.115, rx: 0.215, rz: 0.25 },
    hasHat: true,
  },
};

/** 這個身體每個部位原本的主要顏色 */
export function baseColors(body: BaseBody): Record<Slot, number> {
  const out = {} as Record<Slot, number>;
  for (const r of BODIES[body].rules) if (out[r.slot] === undefined) out[r.slot] = r.color;
  return out;
}

export function defaultHat(body: BaseBody): HatId {
  return BODIES[body].hasHat ? 'builtin' : 'none';
}

export function hatOptions(body: BaseBody): HatId[] {
  return HATS.map((h) => h.id).filter((id) => id !== 'builtin' || BODIES[body].hasHat);
}

/** 頭飾現在的顏色 */
export function hatColor(body: BaseBody, hat: HatId, look: Look): number {
  if (look.c?.hat !== undefined) return look.c.hat;
  if (hat === 'builtin') return baseColors(body).hat ?? 0x888888;
  return HAT_DEFAULT[hat];
}

const HAT_IDS = new Set<HatId>(HATS.map((h) => h.id));
const SLOT_IDS = new Set<Slot>(COLOR_SLOTS);

/** 從存檔或記錄讀回來時檢查一遍，壞掉的欄位丟掉 */
export function cleanLook(v: unknown): Look | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as { c?: unknown; hat?: unknown };
  const look: Look = {};
  if (typeof o.hat === 'string' && HAT_IDS.has(o.hat as HatId)) look.hat = o.hat as HatId;
  if (o.c && typeof o.c === 'object') {
    const c: Partial<Record<Slot, number>> = {};
    for (const [k, val] of Object.entries(o.c as Record<string, unknown>)) {
      if (SLOT_IDS.has(k as Slot) && typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= 0xffffff) c[k as Slot] = Math.round(val);
    }
    if (Object.keys(c).length) look.c = c;
  }
  return look.c || look.hat ? look : undefined;
}

/** 隨機打扮 */
export function randomLook(body: BaseBody): Look {
  const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
  const hats = hatOptions(body);
  const hat = Math.random() < 0.35 ? defaultHat(body) : pick(hats);
  const c: Partial<Record<Slot, number>> = {};
  for (const s of COLOR_SLOTS) {
    if (s === 'skin' || s === 'eyes') {
      if (Math.random() < 0.5) continue; // 膚色和眼睛常常保留原本的
    }
    c[s] = pick(SWATCHES[s]);
  }
  return { c, hat };
}

// ---------- 套用到模型上 ----------

const COLS = 16;
const CELL = 32;
let atlasData: { w: number; h: number; px: Uint8ClampedArray; img: CanvasImageSource } | null = null;

function readAtlas(tex: THREE.Texture): { w: number; h: number; px: Uint8ClampedArray; img: CanvasImageSource } {
  if (atlasData && atlasData.img === tex.image) return atlasData;
  const img = tex.image as CanvasImageSource & { width: number; height: number };
  const cv = document.createElement('canvas');
  cv.width = img.width;
  cv.height = img.height;
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  atlasData = { w: img.width, h: img.height, px: ctx.getImageData(0, 0, img.width, img.height).data, img };
  return atlasData;
}

const tmpA = { h: 0, s: 0, l: 0 };
const tmpB = { h: 0, s: 0, l: 0 };
const tmpC = { h: 0, s: 0, l: 0 };
const cA = new THREE.Color();
const cB = new THREE.Color();

/** 同部位的次要顏色：用新顏色的色相，深淺照原本差多少就差多少 */
function shade(orig: number, main: number, target: number): number {
  if (target === main) return orig;
  cA.setHex(orig).getHSL(tmpA);
  cB.setHex(main).getHSL(tmpB);
  cB.setHex(target).getHSL(tmpC);
  const s = tmpB.s > 0.05 ? Math.min(1, tmpC.s * Math.min(1.4, Math.max(0.6, tmpA.s / tmpB.s))) : tmpC.s;
  const l = Math.min(0.95, Math.max(0.04, tmpC.l + (tmpA.l - tmpB.l)));
  return cA.setHSL(tmpC.h, s, l).getHex();
}

/**
 * 一個主角身上的打扮：自己的一份模型資料和貼圖。
 * 換顏色只要重畫貼圖；換頭飾就換掛在頭上的小模型。
 */
export class BodyLook {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private groups: { rule: Rule; cell: number }[] = [];
  private fullIndex: THREE.BufferAttribute | null;
  private hidden = new Map<string, THREE.BufferAttribute>();
  private hatObj: THREE.Object3D | null = null;
  private tagOf: Int8Array; // 每個點：0 一般、1 龐克頭、2 原本的帽子
  private toLocal: (x: number, y: number, z: number) => THREE.Vector3;

  constructor(
    readonly body: BaseBody,
    private mesh: THREE.SkinnedMesh,
    private headBone: THREE.Object3D | null,
  ) {
    const info = BODIES[body];
    const geo = mesh.geometry.clone();
    mesh.geometry = geo;
    const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
    mesh.material = mat;
    const atlas = readAtlas(mat.map!);

    // 新貼圖：左半邊是原本的調色盤，右半邊放各部位自己的格子
    this.canvas = document.createElement('canvas');
    this.canvas.width = atlas.w * 2;
    this.canvas.height = atlas.h;
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.drawImage(atlas.img, 0, 0);
    const tex = new THREE.CanvasTexture(this.canvas);
    const src = mat.map!;
    tex.flipY = src.flipY;
    tex.colorSpace = src.colorSpace;
    tex.magFilter = THREE.NearestFilter;
    tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    this.tex = tex;
    mat.map = tex;

    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    geo.computeBoundingBox();
    const bb = geo.boundingBox!;
    const [x0, y0, z0, x1, y1, z1] = info.box;
    this.toLocal = (x, y, z) =>
      new THREE.Vector3(
        bb.min.x + ((x - x0) / (x1 - x0)) * (bb.max.x - bb.min.x),
        bb.min.y + ((y - y0) / (y1 - y0)) * (bb.max.y - bb.min.y),
        bb.min.z + ((z - z0) / (z1 - z0)) * (bb.max.z - bb.min.z),
      );

    this.groups = info.rules.map((rule, i) => ({ rule, cell: i }));
    const n = pos.count;
    this.tagOf = new Int8Array(n);
    const ySpan = bb.max.y - bb.min.y || 1;
    for (let v = 0; v < n; v++) {
      const u = uv.getX(v);
      const t = uv.getY(v);
      const px = Math.min(atlas.w - 1, Math.max(0, Math.floor(u * atlas.w)));
      const py = Math.min(atlas.h - 1, Math.max(0, Math.floor(t * atlas.h)));
      const k = (py * atlas.w + px) * 4;
      const col = (atlas.px[k] << 16) | (atlas.px[k + 1] << 8) | atlas.px[k + 2];
      const yn = (pos.getY(v) - bb.min.y) / ySpan;
      let hit = -1;
      for (let g = 0; g < this.groups.length; g++) {
        const r = this.groups[g].rule;
        if (r.color === col && yn >= r.lo - 0.001 && yn <= r.hi + 0.001) {
          hit = g;
          break;
        }
      }
      if (hit < 0) {
        uv.setX(v, u * 0.5);
        continue;
      }
      const r = this.groups[hit].rule;
      if (r.tag === 'mohawk') this.tagOf[v] = 1;
      else if (r.slot === 'hat') this.tagOf[v] = 2;
      const cell = this.groups[hit].cell;
      const cx = atlas.w + (cell % COLS) * CELL + CELL / 2;
      const cy = Math.floor(cell / COLS) * CELL + CELL / 2;
      uv.setXY(v, cx / (atlas.w * 2), cy / atlas.h);
    }
    uv.needsUpdate = true;
    this.fullIndex = geo.getIndex();
  }

  /** 換打扮 */
  apply(look: Look, defaults: Partial<Record<Slot, number>> = {}) {
    const info = BODIES[this.body];
    const base = baseColors(this.body);
    const hat = look.hat ?? defaultHat(this.body);
    const targets: Partial<Record<Slot, number>> = { ...defaults, ...(look.c ?? {}) };
    const ctx = this.ctx;
    const aw = this.canvas.width / 2;
    for (const g of this.groups) {
      const main = base[g.rule.slot];
      const target = targets[g.rule.slot] ?? main;
      const col = shade(g.rule.color, main, target);
      ctx.fillStyle = `#${col.toString(16).padStart(6, '0')}`;
      ctx.fillRect(aw + (g.cell % COLS) * CELL, Math.floor(g.cell / COLS) * CELL, CELL, CELL);
    }
    this.tex.needsUpdate = true;

    // 藏起來的部分：戴別的帽子就拿掉原本的帽子，戴住頭頂的帽子就把龐克頭收起來
    const hideHat = info.hasHat && hat !== 'builtin';
    const hideMohawk = hat === 'cap' || hat === 'beanie' || hat === 'helmet' || hat === 'scarf';
    this.setHidden((hideHat ? 2 : 0) | (hideMohawk ? 1 : 0));

    // 頭飾
    if (this.hatObj) {
      this.hatObj.removeFromParent();
      this.hatObj.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.geometry.dispose();
      });
      this.hatObj = null;
    }
    if (hat !== 'none' && hat !== 'builtin' && this.headBone) {
      const obj = buildHat(hat, hatColor(this.body, hat, look));
      const h = info.head;
      // 帽子先放在模型自己的座標，再搬到頭的骨頭底下，跟著頭動
      const o = this.toLocal(0, h.brow, h.cz);
      const ex = this.toLocal(h.rx, h.top, h.cz + h.rz).sub(o);
      // 帽子放在模型「綁骨架時」的姿勢上，換算成頭骨頭自己的座標，之後就跟著頭動
      const bones = this.mesh.skeleton.bones;
      const bi = bones.indexOf(this.headBone as THREE.Bone);
      const toBone = new THREE.Matrix4();
      if (bi >= 0) toBone.copy(this.mesh.skeleton.boneInverses[bi]).multiply(this.mesh.bindMatrix);
      const place = toBone
        .multiply(new THREE.Matrix4().makeTranslation(o.x, o.y, o.z))
        .multiply(new THREE.Matrix4().makeScale(Math.abs(ex.x), Math.abs(ex.y), Math.abs(ex.z)));
      obj.traverse((c) => {
        const m = c as THREE.Mesh;
        if (!m.isMesh) return;
        m.updateMatrix();
        m.geometry.applyMatrix4(new THREE.Matrix4().copy(place).multiply(m.matrix));
        m.position.set(0, 0, 0);
        m.rotation.set(0, 0, 0);
        m.scale.set(1, 1, 1);
      });
      this.headBone.add(obj);
      this.hatObj = obj;
    }
  }

  private setHidden(mask: number) {
    const geo = this.mesh.geometry;
    if (!this.fullIndex) return;
    if (!mask) {
      geo.setIndex(this.fullIndex);
      return;
    }
    const key = String(mask);
    let idx = this.hidden.get(key);
    if (!idx) {
      const src = this.fullIndex.array as ArrayLike<number>;
      const keep: number[] = [];
      for (let i = 0; i < src.length; i += 3) {
        const a = src[i];
        const b = src[i + 1];
        const c = src[i + 2];
        const ta = this.tagOf[a] & mask ? this.tagOf[a] : 0;
        const tb = this.tagOf[b] & mask ? this.tagOf[b] : 0;
        const tc = this.tagOf[c] & mask ? this.tagOf[c] : 0;
        if (ta && tb && tc) continue;
        keep.push(a, b, c);
      }
      idx = new THREE.BufferAttribute(this.fullIndex.count > 65535 ? new Uint32Array(keep) : new Uint16Array(keep), 1);
      this.hidden.set(key, idx);
    }
    geo.setIndex(idx);
  }

  dispose() {
    this.tex.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

// ---------- 頭飾模型（以頭為單位大小：寬 1、高 1、深 1）----------

function hatMat(color: number) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, flatShading: true });
}

function dome(sx: number, sy: number, sz: number, y = 0) {
  const g = new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  g.scale(sx, sy, sz);
  g.translate(0, y, 0);
  return g;
}

function ring(r: number, h: number, y: number) {
  const g = new THREE.CylinderGeometry(r, r * 1.02, h, 14, 1, true);
  g.translate(0, y, 0);
  return g;
}

export function buildHat(id: HatId, color: number): THREE.Object3D {
  const grp = new THREE.Group();
  grp.name = 'hat';
  const main = hatMat(color);
  const dark = hatMat(new THREE.Color(color).multiplyScalar(0.72).getHex());
  const add = (g: THREE.BufferGeometry, m: THREE.Material) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = true;
    grp.add(mesh);
    return mesh;
  };
  if (id === 'cap') {
    add(dome(1.2, 1.16, 1.2, -0.02), main);
    const brim = new THREE.CylinderGeometry(1, 1, 0.07, 12, 1, false, -Math.PI / 2, Math.PI);
    brim.scale(0.95, 1, 0.8);
    brim.translate(0, 0, 0.8);
    const m = add(brim, dark);
    m.rotation.x = 0.12;
    add(dome(0.1, 0.08, 0.1, 1.12), dark);
  } else if (id === 'beanie') {
    add(dome(1.2, 1.32, 1.2, 0), main);
    const cuff = new THREE.CylinderGeometry(1.24, 1.26, 0.3, 14, 1, true);
    cuff.translate(0, 0.08, 0);
    add(cuff, dark);
    add(new THREE.IcosahedronGeometry(0.2, 0).translate(0, 1.34, 0), dark);
  } else if (id === 'helmet') {
    add(dome(1.26, 1.22, 1.26, 0), main);
    const rim = new THREE.CylinderGeometry(1.46, 1.46, 0.07, 16);
    rim.scale(1, 1, 1.05);
    rim.translate(0, 0.02, 0.06);
    add(rim, main);
    const ridge = new THREE.BoxGeometry(0.16, 0.14, 2.1);
    ridge.translate(0, 1.18, 0);
    add(ridge, dark);
  } else if (id === 'scarf') {
    add(dome(1.24, 1.2, 1.26, -0.06), main);
    add(new THREE.IcosahedronGeometry(0.2, 0).translate(0, 0.08, -1.28), dark);
    const tail1 = new THREE.BoxGeometry(0.18, 0.55, 0.06);
    tail1.translate(0.1, -0.22, -1.28);
    const t1 = add(tail1, main);
    t1.rotation.z = 0.12;
    const tail2 = new THREE.BoxGeometry(0.18, 0.45, 0.06);
    tail2.translate(-0.14, -0.18, -1.26);
    const t2 = add(tail2, main);
    t2.rotation.z = -0.15;
  } else if (id === 'band') {
    add(ring(1.12, 0.24, 0.16), main);
    add(new THREE.IcosahedronGeometry(0.14, 0).translate(1.0, 0.16, -0.55), dark);
  }
  grp.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) (m.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  });
  return grp;
}
