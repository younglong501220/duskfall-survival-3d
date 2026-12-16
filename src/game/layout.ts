// 地圖配置：小鎮在正中間，荒野圍在外圈。座標單位是公尺，-z 是北方。

export const WORLD_HALF = 125; // 可以走到的範圍（再外面是密林）
export const TOWN_HALF = 62; // 小鎮範圍
export const ROAD_HALF = 4; // 馬路半寬
export const WALK_HALF = 6.2; // 含人行道
export const WALL_H = 2.8;

export type Side = 'N' | 'S' | 'E' | 'W';
export type WallStyle = 'wood' | 'brick';
export type FloorStyle = 'wood' | 'tile' | 'carpet' | 'concrete';

export interface FurnitureSpec {
  kind: 'bed' | 'table' | 'counter' | 'fridge' | 'shelf' | 'wardrobe' | 'couch' | 'chest' | 'stove' | 'cabinet' | 'crate' | 'barrel' | 'desk';
  /** 相對房子中心 */
  x: number;
  z: number;
  rot?: number;
  name: string;
}

export interface HouseSpec {
  id: string;
  name: string;
  x: number;
  z: number;
  w: number; // x 方向
  d: number; // z 方向
  wall: WallStyle;
  wallTint: string;
  roofTint: string;
  floor: FloorStyle;
  door: { side: Side; offset: number };
  windows: { side: Side; offset: number }[];
  furniture: FurnitureSpec[];
}

export const HOUSES: HouseSpec[] = [
  {
    id: 'starter',
    name: '起點小屋',
    x: -17,
    z: -16,
    w: 12,
    d: 10,
    wall: 'wood',
    wallTint: '#7b6a55',
    roofTint: '#5a3a30',
    floor: 'wood',
    door: { side: 'S', offset: 0 },
    windows: [
      { side: 'S', offset: -3.5 },
      { side: 'S', offset: 3.5 },
      { side: 'W', offset: 0 },
      { side: 'E', offset: 1.5 },
    ],
    furniture: [
      { kind: 'fridge', x: -5, z: -4, name: '廚房冰箱' },
      { kind: 'counter', x: -3.4, z: -4.1, name: '流理台' },
      { kind: 'stove', x: -1.9, z: -4.1, name: '瓦斯爐' },
      { kind: 'table', x: -3, z: -1.2, name: '餐桌' },
      { kind: 'bed', x: 4, z: -2.8, rot: Math.PI / 2, name: '單人床' },
      { kind: 'wardrobe', x: 5.3, z: 1.5, rot: -Math.PI / 2, name: '衣櫃' },
      { kind: 'couch', x: 2.4, z: 3.3, rot: Math.PI, name: '沙發' },
      { kind: 'cabinet', x: -5.3, z: 2.5, rot: Math.PI / 2, name: '浴室藥櫃' },
    ],
  },
  {
    id: 'hardware',
    name: '五金行',
    x: 17,
    z: -17,
    w: 14,
    d: 12,
    wall: 'brick',
    wallTint: '#8a5a44',
    roofTint: '#3d4248',
    floor: 'concrete',
    door: { side: 'S', offset: -2 },
    windows: [
      { side: 'S', offset: 3 },
      { side: 'E', offset: 0 },
      { side: 'N', offset: -3 },
    ],
    furniture: [
      { kind: 'shelf', x: -5, z: -4.6, name: '工具貨架' },
      { kind: 'shelf', x: -1, z: -4.6, name: '五金貨架' },
      { kind: 'shelf', x: 3, z: -4.6, name: '木料架' },
      { kind: 'counter', x: 4, z: 2, name: '收銀台' },
      { kind: 'crate', x: -5.5, z: 3.5, name: '木條箱' },
      { kind: 'crate', x: -4.3, z: 4.2, name: '鐵釘箱' },
      { kind: 'chest', x: 5.6, z: -1, rot: -Math.PI / 2, name: '上鎖的鐵箱' },
    ],
  },
  {
    id: 'clinic',
    name: '社區診所',
    x: 17,
    z: 17,
    w: 14,
    d: 10,
    wall: 'brick',
    wallTint: '#b8b2a4',
    roofTint: '#4d5a5c',
    floor: 'tile',
    door: { side: 'N', offset: 0 },
    windows: [
      { side: 'N', offset: -4 },
      { side: 'N', offset: 4 },
      { side: 'S', offset: 0 },
    ],
    furniture: [
      { kind: 'bed', x: -4.5, z: 2.5, rot: Math.PI / 2, name: '病床' },
      { kind: 'bed', x: -1.5, z: 2.5, rot: Math.PI / 2, name: '病床' },
      { kind: 'cabinet', x: 5.5, z: 2, rot: -Math.PI / 2, name: '藥品櫃' },
      { kind: 'cabinet', x: 5.5, z: -0.5, rot: -Math.PI / 2, name: '醫療櫃' },
      { kind: 'desk', x: 2, z: -2.5, name: '掛號櫃台' },
    ],
  },
  {
    id: 'workshop',
    name: '後院工作坊',
    x: -17,
    z: 17,
    w: 12,
    d: 10,
    wall: 'wood',
    wallTint: '#5e5245',
    roofTint: '#4a3528',
    floor: 'concrete',
    door: { side: 'N', offset: 1 },
    windows: [
      { side: 'N', offset: -3 },
      { side: 'W', offset: 0 },
    ],
    furniture: [
      { kind: 'table', x: -3, z: 3.5, name: '木工台' },
      { kind: 'crate', x: 4.5, z: 3.5, name: '工具箱' },
      { kind: 'barrel', x: 5, z: -3.5, name: '油桶' },
      { kind: 'shelf', x: -1, z: 4.3, rot: Math.PI, name: '零件架' },
    ],
  },
  {
    id: 'grocery',
    name: '街角雜貨店',
    x: 38,
    z: -16,
    w: 13,
    d: 11,
    wall: 'brick',
    wallTint: '#6f7a5a',
    roofTint: '#3a3a3a',
    floor: 'tile',
    door: { side: 'S', offset: 0 },
    windows: [
      { side: 'S', offset: -4 },
      { side: 'S', offset: 4 },
    ],
    furniture: [
      { kind: 'shelf', x: -3.5, z: -1.5, name: '罐頭貨架' },
      { kind: 'shelf', x: 0, z: -1.5, name: '零食貨架' },
      { kind: 'shelf', x: 3.5, z: -1.5, name: '飲料貨架' },
      { kind: 'fridge', x: -5.4, z: -4, name: '冷藏櫃' },
      { kind: 'fridge', x: -4.2, z: -4, name: '冷藏櫃' },
      { kind: 'counter', x: 4, z: 3, name: '收銀台' },
    ],
  },
  {
    id: 'west-house',
    name: '西邊民宅',
    x: -38,
    z: -16,
    w: 10,
    d: 10,
    wall: 'wood',
    wallTint: '#6b7a80',
    roofTint: '#3b3434',
    floor: 'carpet',
    door: { side: 'S', offset: 2 },
    windows: [
      { side: 'S', offset: -2.5 },
      { side: 'N', offset: 0 },
      { side: 'W', offset: 0 },
    ],
    furniture: [
      { kind: 'bed', x: -3, z: -3, rot: Math.PI / 2, name: '雙人床' },
      { kind: 'wardrobe', x: 4.3, z: -3.8, name: '衣櫃' },
      { kind: 'couch', x: 1, z: 2.5, rot: Math.PI, name: '沙發' },
      { kind: 'table', x: -2.5, z: 2, name: '茶几' },
    ],
  },
  {
    id: 'police',
    name: '警察局',
    x: 38,
    z: 18,
    w: 14,
    d: 11,
    wall: 'brick',
    wallTint: '#525c6b',
    roofTint: '#2d3138',
    floor: 'concrete',
    door: { side: 'N', offset: 0 },
    windows: [
      { side: 'N', offset: -4.5 },
      { side: 'N', offset: 4.5 },
      { side: 'E', offset: 0 },
    ],
    furniture: [
      { kind: 'desk', x: -4, z: -2, name: '值班台' },
      { kind: 'desk', x: 0, z: -2, name: '辦公桌' },
      { kind: 'cabinet', x: 6, z: 3, rot: -Math.PI / 2, name: '證物櫃' },
      { kind: 'chest', x: -5.8, z: 3.6, rot: Math.PI / 2, name: '槍械保險箱' },
    ],
  },
  {
    id: 'sw-house',
    name: '南邊民宅',
    x: -38,
    z: 17,
    w: 10,
    d: 10,
    wall: 'wood',
    wallTint: '#8a7b5c',
    roofTint: '#553b2b',
    floor: 'wood',
    door: { side: 'N', offset: -1.5 },
    windows: [
      { side: 'N', offset: 2.5 },
      { side: 'E', offset: 0 },
    ],
    furniture: [
      { kind: 'bed', x: 3, z: 3, rot: -Math.PI / 2, name: '單人床' },
      { kind: 'fridge', x: -4.2, z: 3.8, rot: Math.PI, name: '冰箱' },
      { kind: 'counter', x: -2.8, z: 3.9, rot: Math.PI, name: '流理台' },
      { kind: 'table', x: -2, z: 0, name: '餐桌' },
    ],
  },
  {
    id: 'north-house',
    name: '北邊農舍',
    x: -16,
    z: -40,
    w: 11,
    d: 10,
    wall: 'wood',
    wallTint: '#7a4b3a',
    roofTint: '#3c3328',
    floor: 'wood',
    door: { side: 'E', offset: 0 },
    windows: [
      { side: 'E', offset: -3 },
      { side: 'N', offset: 0 },
    ],
    furniture: [
      { kind: 'bed', x: -3.5, z: -2.5, name: '舊床' },
      { kind: 'stove', x: -4.6, z: 3.5, rot: Math.PI / 2, name: '柴爐' },
      { kind: 'crate', x: 3.5, z: 3.6, name: '穀物箱' },
      { kind: 'barrel', x: 4.3, z: -3.8, name: '雨水桶' },
    ],
  },
  {
    id: 'garage',
    name: '修車廠',
    x: 17,
    z: 40,
    w: 13,
    d: 11,
    wall: 'brick',
    wallTint: '#7c7466',
    roofTint: '#34383d',
    floor: 'concrete',
    door: { side: 'W', offset: 0 },
    windows: [{ side: 'S', offset: 0 }],
    furniture: [
      { kind: 'shelf', x: 1, z: -4.8, name: '零件貨架' },
      { kind: 'barrel', x: 5.4, z: -4.2, name: '機油桶' },
      { kind: 'barrel', x: 5.4, z: -3.2, name: '汽油桶' },
      { kind: 'crate', x: 4.8, z: 4, name: '輪胎工具箱' },
      { kind: 'table', x: -2, z: 3.5, name: '工作台' },
    ],
  },
];

export const START_POS = { x: -17, z: -14.5 };

/** 小鎮外圍的道具配置（車、路障、路燈……）*/
export interface PropSpec {
  model: string;
  x: number;
  z: number;
  rot: number;
  scale?: number;
  /** 碰撞半徑（0 表示不擋路）*/
  r: number;
}

export function regionName(x: number, z: number): string {
  const ax = Math.abs(x);
  const az = Math.abs(z);
  if (ax > TOWN_HALF + 4 || az > TOWN_HALF + 4) {
    if (z < -TOWN_HALF) return '北方松林';
    if (z > TOWN_HALF) return '南方荒原';
    return x > 0 ? '東邊野地' : '西邊野地';
  }
  if (az <= WALK_HALF) return '小鎮・東西大街';
  if (ax <= WALK_HALF) return '小鎮・南北大街';
  return '小鎮';
}

/** 路邊的廢棄車輛（後車廂可以搜）*/
export const CARS = [
  { model: 'car_pickup', x: 12, z: 1.8, rot: Math.PI / 2 + 0.15, name: '小貨卡' },
  { model: 'car_sports', x: -26, z: -2, rot: -Math.PI / 2 - 0.3, name: '跑車' },
  { model: 'car_truck', x: 2, z: 30, rot: 0.08, name: '廂型貨車' },
  { model: 'car_pickup_armored', x: -1.5, z: -27, rot: Math.PI + 0.25, name: '裝甲小貨卡' },
  { model: 'car_sports', x: 47, z: 2.2, rot: Math.PI / 2 - 0.4, name: '跑車' },
  { model: 'car_truck', x: -50, z: -1.6, rot: -Math.PI / 2, name: '廂型貨車' },
  { model: 'car_pickup', x: 24, z: 45, rot: 0.6, name: '小貨卡' },
];

/** 小鎮水塔：可以裝水 */
export const WATER_TOWER = { x: -46, z: -46 };
