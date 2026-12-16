// 武器數值。近戰會打到前方扇形範圍裡的殭屍；槍會自動瞄準前方最近的一隻。

export interface Weapon {
  id: string;
  kind: 'melee' | 'gun';
  dmg: number;
  /** 攻擊距離（公尺）*/
  range: number;
  /** 揮擊扇形半角（弧度）*/
  arc: number;
  /** 兩次攻擊間隔（秒）*/
  cd: number;
  /** 出手到打中（秒）*/
  windup: number;
  anim: string;
  /** 模型上要顯示的武器 */
  model: string | null;
  /** 聲音傳多遠（公尺）*/
  noise: number;
  ammo?: string;
  mag?: number;
  reload?: number;
  pellets?: number;
  /** 打一下用掉一次耐久 */
  wear?: boolean;
  knock?: number;
}

export const FISTS: Weapon = { id: 'fists', kind: 'melee', dmg: 9, range: 1.25, arc: 0.9, cd: 0.6, windup: 0.22, anim: 'Punch', model: null, noise: 5, knock: 0.3 };

export const WEAPONS: Record<string, Weapon> = {
  knife: { id: 'knife', kind: 'melee', dmg: 24, range: 1.3, arc: 0.8, cd: 0.55, windup: 0.2, anim: 'Stab', model: 'Knife', noise: 4, knock: 0.2 },
  stone_axe: { id: 'stone_axe', kind: 'melee', dmg: 34, range: 1.6, arc: 1.0, cd: 0.9, windup: 0.32, anim: 'Slash', model: 'Axe', noise: 6, wear: true, knock: 0.5 },
  spear: { id: 'spear', kind: 'melee', dmg: 30, range: 2.4, arc: 0.45, cd: 0.8, windup: 0.28, anim: 'Stab', model: 'Spear', noise: 4, wear: true, knock: 0.6 },
  nail_bat: { id: 'nail_bat', kind: 'melee', dmg: 42, range: 1.7, arc: 1.1, cd: 0.85, windup: 0.3, anim: 'Slash', model: 'WoodenBat_Barbed', noise: 7, wear: true, knock: 0.9 },
  pistol: { id: 'pistol', kind: 'gun', dmg: 55, range: 18, arc: 0.6, cd: 0.38, windup: 0.05, anim: 'Idle_Gun', model: 'Pistol', noise: 34, ammo: 'ammo_9mm', mag: 8, reload: 1.6 },
  shotgun: { id: 'shotgun', kind: 'gun', dmg: 26, range: 10, arc: 0.35, cd: 0.95, windup: 0.05, anim: 'Idle_Gun', model: 'Shotgun', noise: 46, ammo: 'shells', mag: 2, reload: 2.4, pellets: 6, knock: 1.2 },
};

export function weaponOf(id: string | null | undefined): Weapon {
  return (id && WEAPONS[id]) || FISTS;
}

export const WEAPON_NAME: Record<string, string> = {
  fists: '空手',
  knife: '折疊刀',
  stone_axe: '石斧',
  spear: '削尖木矛',
  nail_bat: '釘刺球棒',
  pistol: '手槍',
  shotgun: '霰彈槍',
};
