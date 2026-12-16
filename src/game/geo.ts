import * as THREE from 'three';

/** 方塊，但 UV 依實際尺寸算（材質不會被拉長），tile = 一張材質代表幾公尺 */
export function worldBox(w: number, h: number, d: number, tile = 2.5): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    if (nx > 0.5) uv.setXY(i, z / tile, y / tile);
    else if (ny > 0.5) uv.setXY(i, x / tile, z / tile);
    else uv.setXY(i, x / tile, y / tile);
  }
  uv.needsUpdate = true;
  return g;
}

/** 平面（躺在地上），UV 依尺寸 */
export function groundPlane(w: number, d: number, tile: number): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / tile, pos.getZ(i) / tile);
  return g;
}

/** 人字形屋頂的兩片斜面（沿 x 方向的屋脊），回傳斜面和山牆兩個幾何 */
export function gableRoof(w: number, d: number, rise: number, overhang: number): { slopes: THREE.BufferGeometry; gables: THREE.BufferGeometry } {
  const hw = w / 2 + overhang;
  const hd = d / 2 + overhang;
  const hdIn = d / 2;
  const slopeLen = Math.hypot(hd, rise);
  const tile = 2.5;
  // 兩片斜面
  const sp: number[] = [];
  const su: number[] = [];
  const quad = (a: number[], b: number[], c: number[], e: number[], ua: number[], ub: number[], uc: number[], ue: number[]) => {
    sp.push(...a, ...b, ...c, ...a, ...c, ...e);
    su.push(...ua, ...ub, ...uc, ...ua, ...uc, ...ue);
  };
  const L = (2 * hw) / tile;
  const S = slopeLen / tile;
  // 南面斜面（+z），從屋簷往屋脊
  quad([-hw, 0, hd], [hw, 0, hd], [hw, rise, 0], [-hw, rise, 0], [0, 0], [L, 0], [L, S], [0, S]);
  // 北面斜面（-z）
  quad([hw, 0, -hd], [-hw, 0, -hd], [-hw, rise, 0], [hw, rise, 0], [0, 0], [L, 0], [L, S], [0, S]);
  const slopes = new THREE.BufferGeometry();
  slopes.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
  slopes.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2));
  slopes.computeVertexNormals();
  // 山牆三角形（東西兩端，屋簷高度往上）
  const gp: number[] = [];
  const gu: number[] = [];
  const riseIn = (rise * hdIn) / hd;
  const ex = w / 2;
  gp.push(ex, 0, -hdIn, ex, 0, hdIn, ex, riseIn, 0);
  gp.push(-ex, 0, hdIn, -ex, 0, -hdIn, -ex, riseIn, 0);
  for (let k = 0; k < 2; k++) gu.push(0, 0, (2 * hdIn) / tile, 0, hdIn / tile, riseIn / tile);
  const gables = new THREE.BufferGeometry();
  gables.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3));
  gables.setAttribute('uv', new THREE.Float32BufferAttribute(gu, 2));
  gables.computeVertexNormals();
  return { slopes, gables };
}

/** 旋轉後矩形的外框（給碰撞用）*/
export function rotatedAabb(cx: number, cz: number, w: number, d: number, rot: number) {
  const c = Math.abs(Math.cos(rot));
  const s = Math.abs(Math.sin(rot));
  const ex = (w / 2) * c + (d / 2) * s;
  const ez = (w / 2) * s + (d / 2) * c;
  return { minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez };
}
