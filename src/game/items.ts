// 道具表：名稱都是原創的。數值的單位是「生存數值的點數」（0–100）。

export type ItemCat = 'food' | 'drink' | 'medical' | 'material' | 'tool' | 'place' | 'weapon' | 'ammo' | 'light';

export interface ItemDef {
  id: string;
  name: string;
  icon: string;
  cat: ItemCat;
  /** 一格最多疊幾個 */
  stack: number;
  desc: string;
  /** 吃或喝的效果 */
  food?: number;
  water?: number;
  sanity?: number;
  health?: number;
  energy?: number;
  /** 吃了有機會腸胃不適（0–1）*/
  sick?: number;
  /** 工具或藥品可以用幾次 */
  uses?: number;
}

const I = (d: ItemDef) => d;

export const ITEMS: Record<string, ItemDef> = {
  // ---- 荒野材料 ----
  grass: I({ id: 'grass', name: '乾草', icon: '🌾', cat: 'material', stack: 20, desc: '草叢割下來的乾草，生火和編草蓆用。' }),
  twig: I({ id: 'twig', name: '細枝', icon: '🥢', cat: 'material', stack: 20, desc: '樹苗和枯樹上折下來的細枝。' }),
  flint: I({ id: 'flint', name: '燧石', icon: '🔷', cat: 'material', stack: 20, desc: '邊緣鋒利的石片，可以做成石器。' }),
  stone: I({ id: 'stone', name: '石塊', icon: '🪨', cat: 'material', stack: 20, desc: '用石鎬敲下來的石塊。' }),
  log: I({ id: 'log', name: '木頭', icon: '🪵', cat: 'material', stack: 20, desc: '用斧頭砍下來的木頭，耐燒。' }),
  cloth: I({ id: 'cloth', name: '舊衣物', icon: '👕', cat: 'material', stack: 10, desc: '可以撕成布條。' }),
  plank: I({ id: 'plank', name: '木板', icon: '🟫', cat: 'material', stack: 20, desc: '在木工台把木頭鋸成的木板。' }),
  nails: I({ id: 'nails', name: '一把鐵釘', icon: '📌', cat: 'material', stack: 20, desc: '釘木板用。' }),
  bottle: I({ id: 'bottle', name: '空水瓶', icon: '🧴', cat: 'material', stack: 6, desc: '可以在水塔或雨水桶裝水。喝完礦泉水、煮好的水也會留下空瓶。' }),

  // ---- 食物 ----
  berry: I({ id: 'berry', name: '野莓', icon: '🫐', cat: 'food', stack: 20, desc: '酸酸的野莓。生吃有點傷胃。', food: 8, water: 2, sick: 0.05 }),
  roast_berry: I({ id: 'roast_berry', name: '烤野莓', icon: '🍒', cat: 'food', stack: 20, desc: '營火烤過的野莓，比較好入口。', food: 12, health: 1 }),
  mushroom: I({ id: 'mushroom', name: '松林菇', icon: '🍄', cat: 'food', stack: 20, desc: '松樹底下長的菇。生吃會讓人頭暈。', food: 6, sanity: -8, sick: 0.25 }),
  roast_mushroom: I({ id: 'roast_mushroom', name: '烤松林菇', icon: '🍢', cat: 'food', stack: 20, desc: '烤熟就安全了。', food: 14, sanity: 2 }),
  flower: I({ id: 'flower', name: '暮光花', icon: '🌼', cat: 'food', stack: 20, desc: '只開在荒野的小黃花。聞起來讓人安心。', food: 1, sanity: 6 }),
  beans: I({ id: 'beans', name: '茄汁豆罐頭', icon: '🥫', cat: 'food', stack: 6, desc: '耐放又頂飽。', food: 30, water: -2 }),
  crackers: I({ id: 'crackers', name: '蘇打餅乾', icon: '🍘', cat: 'food', stack: 6, desc: '有點受潮了。', food: 15, water: -4 }),
  apple: I({ id: 'apple', name: '皺皮蘋果', icon: '🍎', cat: 'food', stack: 10, desc: '放久了，但還能吃。', food: 10, water: 6 }),
  jerky: I({ id: 'jerky', name: '牛肉乾', icon: '🥓', cat: 'food', stack: 6, desc: '鹹，吃完會口渴。', food: 22, water: -8, sanity: 3 }),
  chocolate: I({ id: 'chocolate', name: '巧克力棒', icon: '🍫', cat: 'food', stack: 6, desc: '甜的東西讓人心情好一點。', food: 10, sanity: 12, energy: 5 }),
  rice: I({ id: 'rice', name: '一包白米', icon: '🍚', cat: 'food', stack: 4, desc: '要用煮沸的水煮熟才能吃。', food: 4, sick: 0.3 }),

  // ---- 鍋煮料理 ----
  calm_tea: I({ id: 'calm_tea', name: '安神花茶', icon: '🍵', cat: 'drink', stack: 6, desc: '暮光花泡的熱茶，喝了心定下來。', water: 30, sanity: 40, health: 5 }),
  flower_plate: I({ id: 'flower_plate', name: '花瓣莓果盤', icon: '🥗', cat: 'food', stack: 6, desc: '好看又好吃。', food: 22, sanity: 20, health: 10 }),
  berry_stew: I({ id: 'berry_stew', name: '莓果雜燴', icon: '🍲', cat: 'food', stack: 6, desc: '一大碗熱騰騰的莓果。', food: 38, water: 8, health: 6 }),
  bean_stew: I({ id: 'bean_stew', name: '營火燉豆', icon: '🫕', cat: 'food', stack: 6, desc: '豆子加野菜燉成的熱湯。', food: 60, water: 10, health: 15, sanity: 10 }),
  mushroom_skewer: I({ id: 'mushroom_skewer', name: '炭烤菇串', icon: '🍡', cat: 'food', stack: 6, desc: '用細枝串起來烤的松林菇。', food: 40, sanity: 8, health: 4 }),
  rice_porridge: I({ id: 'rice_porridge', name: '野菜粥', icon: '🥣', cat: 'food', stack: 6, desc: '白米加野菜煮的粥，暖胃。', food: 50, water: 15, health: 12, energy: 8 }),
  mush: I({ id: 'mush', name: '焦黑糊糊', icon: '🫗', cat: 'food', stack: 6, desc: '亂煮一通的結果……能吃，但心情很差。', food: 12, sanity: -12 }),

  // ---- 飲料 ----
  raw_water: I({ id: 'raw_water', name: '生水', icon: '🫙', cat: 'drink', stack: 6, desc: '沒煮過的水，可能讓肚子不舒服。', water: 30, sick: 0.35 }),
  boiled_water: I({ id: 'boiled_water', name: '煮沸的水', icon: '💧', cat: 'drink', stack: 6, desc: '營火煮過，可以放心喝。', water: 35 }),
  bottled_water: I({ id: 'bottled_water', name: '礦泉水', icon: '🥤', cat: 'drink', stack: 6, desc: '還沒開封的礦泉水。', water: 40 }),
  soda: I({ id: 'soda', name: '汽水', icon: '🧃', cat: 'drink', stack: 6, desc: '沒氣了，但很甜。', water: 22, sanity: 6, energy: 4 }),
  coffee: I({ id: 'coffee', name: '罐裝咖啡', icon: '☕', cat: 'drink', stack: 6, desc: '提神，但會更口渴。', water: 10, energy: 25 }),

  // ---- 醫療 ----
  rag: I({ id: 'rag', name: '布條', icon: '🩹', cat: 'medical', stack: 10, desc: '撕下來的布條，可以包紮，但不太乾淨。' }),
  bandage: I({ id: 'bandage', name: '消毒繃帶', icon: '🧻', cat: 'medical', stack: 10, desc: '乾淨的繃帶，傷口比較不會感染。' }),
  alcohol: I({ id: 'alcohol', name: '消毒酒精', icon: '🧪', cat: 'medical', stack: 1, desc: '清潔傷口、做消毒繃帶。可以用 4 次。', uses: 4 }),
  suture: I({ id: 'suture', name: '縫合針線', icon: '🪡', cat: 'medical', stack: 1, desc: '縫合撕裂傷。可以用 3 次。', uses: 3 }),
  painkiller: I({ id: 'painkiller', name: '止痛藥', icon: '💊', cat: 'medical', stack: 10, desc: '減輕疼痛一段時間。' }),
  antibiotic: I({ id: 'antibiotic', name: '抗生素', icon: '💉', cat: 'medical', stack: 6, desc: '治療傷口發炎。' }),
  stomach_pill: I({ id: 'stomach_pill', name: '腸胃藥', icon: '🟢', cat: 'medical', stack: 6, desc: '治好肚子不舒服。' }),

  // ---- 工具 ----
  stone_axe: I({ id: 'stone_axe', name: '石斧', icon: '🪓', cat: 'tool', stack: 1, desc: '可以砍樹拿木頭。', uses: 30 }),
  stone_pick: I({ id: 'stone_pick', name: '石鎬', icon: '⛏️', cat: 'tool', stack: 1, desc: '可以敲石頭拿石塊和燧石。', uses: 30 }),
  knife: I({ id: 'knife', name: '折疊刀', icon: '🔪', cat: 'tool', stack: 1, desc: '撕布條更快；割草一次拿兩把。' }),
  saw: I({ id: 'saw', name: '手鋸', icon: '🪚', cat: 'tool', stack: 1, desc: '在木工台把木頭鋸成木板。' }),
  hammer: I({ id: 'hammer', name: '鐵鎚', icon: '🔨', cat: 'tool', stack: 1, desc: '用木板和鐵釘封住門窗。敲打聲會引來殭屍。' }),
  crowbar: I({ id: 'crowbar', name: '撬棍', icon: '🪛', cat: 'tool', stack: 1, desc: '撬開上鎖的箱子，也能拆掉釘上的木板。' }),

  // ---- 武器（拿在手上才會用）----
  spear: I({ id: 'spear', name: '削尖木矛', icon: '🗡️', cat: 'weapon', stack: 1, desc: '攻擊距離長，可以先戳到殭屍。', uses: 40 }),
  nail_bat: I({ id: 'nail_bat', name: '釘刺球棒', icon: '🏏', cat: 'weapon', stack: 1, desc: '球棒釘上鐵釘，打得又重又狠。', uses: 70 }),
  pistol: I({ id: 'pistol', name: '手槍', icon: '🔫', cat: 'weapon', stack: 1, desc: '彈匣 8 發。槍聲很大，附近的殭屍都會聽到。' }),
  shotgun: I({ id: 'shotgun', name: '霰彈槍', icon: '💥', cat: 'weapon', stack: 1, desc: '一次 2 發，近距離一槍能打倒好幾隻。槍聲非常大。' }),
  ammo_9mm: I({ id: 'ammo_9mm', name: '手槍子彈', icon: '🟡', cat: 'ammo', stack: 30, desc: '手槍用的子彈。' }),
  shells: I({ id: 'shells', name: '霰彈', icon: '🔴', cat: 'ammo', stack: 12, desc: '霰彈槍用的子彈。' }),

  // ---- 照明 ----
  flashlight: I({ id: 'flashlight', name: '手電筒', icon: '🔦', cat: 'light', stack: 1, desc: '晚上照得很遠，但殭屍也看得到光。電池用完要換。', uses: 600 }),
  battery: I({ id: 'battery', name: '電池', icon: '🔋', cat: 'material', stack: 6, desc: '手電筒沒電時換上。' }),
  torch: I({ id: 'torch', name: '火把', icon: '🔥', cat: 'light', stack: 1, desc: '照亮四周，暗影怪不敢靠近。大約燒 4 分鐘。', uses: 240 }),

  // ---- 可以放在地上的 ----
  campfire_kit: I({ id: 'campfire_kit', name: '營火', icon: '🔥', cat: 'place', stack: 3, desc: '放在地上生火。可以取暖、烤東西、煮水，晚上也比較不怕。' }),
  pot_kit: I({ id: 'pot_kit', name: '石灶鐵鍋', icon: '🍳', cat: 'place', stack: 1, desc: '放在營火旁邊，放三樣食材煮成料理。' }),
  bedroll: I({ id: 'bedroll', name: '草蓆', icon: '🛏️', cat: 'place', stack: 2, desc: '在荒野也能睡覺，不過睡不太好。' }),
};

export function itemDef(id: string): ItemDef {
  return ITEMS[id] ?? { id, name: id, icon: '❔', cat: 'material', stack: 1, desc: '' };
}

export const CAT_LABEL: Record<ItemCat, string> = {
  food: '食物',
  drink: '飲料',
  medical: '醫療',
  material: '材料',
  tool: '工具',
  place: '擺設',
  weapon: '武器',
  ammo: '彈藥',
  light: '照明',
};
