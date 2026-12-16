// 碰撞：牆和家具用方塊（AABB），樹和石頭用圓。用格子加速查詢。
export interface Box {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** 關著的門之類，可以暫時關掉 */
  enabled?: boolean;
  /** 矮的東西（窗台、家具）：擋路但不擋視線 */
  low?: boolean;
}
export interface Circle {
  x: number;
  z: number;
  r: number;
}

const CELL = 8;

export class CollisionWorld {
  private boxes: Box[] = [];
  private circles: Circle[] = [];
  private grid = new Map<string, { boxes: Box[]; circles: Circle[] }>();
  constructor(private half: number) {}

  private cell(cx: number, cz: number) {
    const k = `${cx},${cz}`;
    let c = this.grid.get(k);
    if (!c) {
      c = { boxes: [], circles: [] };
      this.grid.set(k, c);
    }
    return c;
  }

  addBox(b: Box): Box {
    if (b.enabled === undefined) b.enabled = true;
    this.boxes.push(b);
    for (let cx = Math.floor(b.minX / CELL); cx <= Math.floor(b.maxX / CELL); cx++)
      for (let cz = Math.floor(b.minZ / CELL); cz <= Math.floor(b.maxZ / CELL); cz++) this.cell(cx, cz).boxes.push(b);
    return b;
  }

  removeCircle(c: Circle) {
    const i = this.circles.indexOf(c);
    if (i >= 0) this.circles.splice(i, 1);
    for (const cell of this.grid.values()) {
      const j = cell.circles.indexOf(c);
      if (j >= 0) cell.circles.splice(j, 1);
    }
  }

  addCircle(c: Circle): Circle {
    this.circles.push(c);
    for (let cx = Math.floor((c.x - c.r) / CELL); cx <= Math.floor((c.x + c.r) / CELL); cx++)
      for (let cz = Math.floor((c.z - c.r) / CELL); cz <= Math.floor((c.z + c.r) / CELL); cz++) this.cell(cx, cz).circles.push(c);
    return c;
  }

  /** 在 (x,z) 附近有沒有東西（拿來避免把樹種在路上）*/
  blocked(x: number, z: number, r: number): boolean {
    const p = { x, z };
    this.resolve(p, r);
    return Math.abs(p.x - x) > 1e-4 || Math.abs(p.z - z) > 1e-4;
  }

  /** 兩點之間有沒有被牆、關著的門擋住（殭屍視線用；樹不擋）*/
  segmentBlocked(x1: number, z1: number, x2: number, z2: number): boolean {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const steps = Math.ceil(len / 0.35);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const x = x1 + (x2 - x1) * t;
      const z = z1 + (z2 - z1) * t;
      const c = this.grid.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`);
      if (!c) continue;
      for (const b of c.boxes) {
        if (!b.enabled || b.low) continue;
        if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ) return true;
      }
    }
    return false;
  }

  /** 把半徑 r 的圓推出所有障礙物，直接改 p */
  resolve(p: { x: number; z: number }, r: number) {
    for (let iter = 0; iter < 3; iter++) {
      const cx0 = Math.floor((p.x - r) / CELL);
      const cx1 = Math.floor((p.x + r) / CELL);
      const cz0 = Math.floor((p.z - r) / CELL);
      const cz1 = Math.floor((p.z + r) / CELL);
      let moved = false;
      for (let cx = cx0; cx <= cx1; cx++)
        for (let cz = cz0; cz <= cz1; cz++) {
          const c = this.grid.get(`${cx},${cz}`);
          if (!c) continue;
          for (const b of c.boxes) {
            if (!b.enabled) continue;
            const nx = Math.max(b.minX, Math.min(p.x, b.maxX));
            const nz = Math.max(b.minZ, Math.min(p.z, b.maxZ));
            const dx = p.x - nx;
            const dz = p.z - nz;
            const d2 = dx * dx + dz * dz;
            if (d2 >= r * r) continue;
            if (d2 > 1e-8) {
              const d = Math.sqrt(d2);
              p.x = nx + (dx / d) * r;
              p.z = nz + (dz / d) * r;
            } else {
              // 中心已經在方塊裡：往最近的邊推出去
              const pushes = [p.x - b.minX + r, b.maxX - p.x + r, p.z - b.minZ + r, b.maxZ - p.z + r];
              const m = Math.min(...pushes);
              if (m === pushes[0]) p.x = b.minX - r;
              else if (m === pushes[1]) p.x = b.maxX + r;
              else if (m === pushes[2]) p.z = b.minZ - r;
              else p.z = b.maxZ + r;
            }
            moved = true;
          }
          for (const o of c.circles) {
            const dx = p.x - o.x;
            const dz = p.z - o.z;
            const rr = r + o.r;
            const d2 = dx * dx + dz * dz;
            if (d2 >= rr * rr || d2 < 1e-8) continue;
            const d = Math.sqrt(d2);
            p.x = o.x + (dx / d) * rr;
            p.z = o.z + (dz / d) * rr;
            moved = true;
          }
        }
      const h = this.half;
      p.x = Math.max(-h, Math.min(h, p.x));
      p.z = Math.max(-h, Math.min(h, p.z));
      if (!moved) break;
    }
  }
}
