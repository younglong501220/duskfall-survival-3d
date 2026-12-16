// 荒野採集：每種東西要多久、要什麼工具、拿到什麼、多久長回來。

import type { NodeKind, ResourceNode } from './wilds';

export interface GatherDef {
  /** 可以採幾次（石頭可以敲好幾次）*/
  max: number;
  /** 幾個遊戲小時後長回來 */
  regrow: number;
  /** 動作要幾秒 */
  time: number;
  tool?: string;
  verb: string;
  name: string;
  icon: string;
  anim: 'Slash' | 'Duck' | 'Punch';
  /** 拿到什麼 */
  roll: (rnd: () => number, hasKnife: boolean) => [string, number][];
}

export const GATHER: Record<NodeKind, GatherDef> = {
  tree: { max: 1, regrow: 72, time: 2.2, tool: 'stone_axe', verb: '砍樹', name: '松樹', icon: '🌲', anim: 'Slash', roll: (r) => [['log', 2 + (r() < 0.5 ? 1 : 0)]] },
  deadtree: { max: 1, regrow: 36, time: 1.0, verb: '折樹枝', name: '枯樹', icon: '🪾', anim: 'Duck', roll: (r) => [['twig', 2 + (r() < 0.5 ? 1 : 0)]] },
  rock: { max: 3, regrow: 96, time: 1.8, tool: 'stone_pick', verb: '敲石頭', name: '大石頭', icon: '🪨', anim: 'Slash', roll: (r) => (r() < 0.5 ? [['stone', 2], ['flint', 1]] : [['stone', 2]]) },
  bush: { max: 1, regrow: 36, time: 0.7, verb: '摘野莓', name: '莓果叢', icon: '🫐', anim: 'Duck', roll: () => [['berry', 3]] },
  sapling: { max: 1, regrow: 24, time: 0.7, verb: '折樹苗', name: '樹苗', icon: '🌱', anim: 'Duck', roll: () => [['twig', 2]] },
  grass: { max: 1, regrow: 24, time: 0.6, verb: '割草', name: '草叢', icon: '🌾', anim: 'Duck', roll: (_r, knife) => [['grass', knife ? 2 : 1]] },
  flint: { max: 1, regrow: 48, time: 0.6, verb: '撿燧石', name: '燧石', icon: '🔷', anim: 'Duck', roll: () => [['flint', 1]] },
  flower: { max: 1, regrow: 30, time: 0.6, verb: '摘花', name: '暮光花', icon: '🌼', anim: 'Duck', roll: () => [['flower', 1]] },
  mushroom: { max: 1, regrow: 36, time: 0.6, verb: '採菇', name: '松林菇', icon: '🍄', anim: 'Duck', roll: () => [['mushroom', 1]] },
};

/** 站多近才採得到（大東西遠一點）*/
export function gatherReach(n: ResourceNode) {
  if (n.kind === 'tree') return 1.5 + 0.55 * n.scale;
  if (n.kind === 'rock') return 1.4 + 0.9 * n.scale;
  if (n.kind === 'deadtree' || n.kind === 'bush') return 1.9;
  return 1.5;
}
