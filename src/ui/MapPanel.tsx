// 全圖：主角位置、房子名稱、想找的東西可能在哪裡。打開時遊戲暫停。

import { useEffect, useMemo, useRef, useState } from 'react';
import type { Engine } from '../game/engine';
import { GATHER } from '../game/gather';
import { CAT_LABEL, itemDef } from '../game/items';
import { HOUSES, TOWN_HALF, WALK_HALF, ROAD_HALF, WORLD_HALF } from '../game/layout';
import { SPOTS, type Spot } from '../game/loot';
import { FINDABLE, NODE_WHERE, placeOf, sourcesOf } from '../game/mapinfo';
import type { NodeKind } from '../game/wilds';
import { houseInfo } from '../game/guide';
import { HouseCard } from './HelpPanel';

type View = 'all' | 'town';
type Snap = ReturnType<Engine['mapSnapshot']>;

const NODE_COLOR: Record<string, string> = {
  tree: '#6fcf6f',
  deadtree: '#c9a36b',
  rock: '#b8b8c8',
  bush: '#a070e0',
  grass: '#d8d070',
  sapling: '#8fe08f',
  flint: '#6fb8ff',
  flower: '#ffb0d0',
  mushroom: '#ff8a5a',
};

const DIRS = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];
function dirText(dx: number, dz: number) {
  const a = Math.atan2(dx, -dz); // 0 = 北，順時針
  const i = Math.round(((a + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8;
  return DIRS[i];
}

function spotState(s: Spot, id: string, snap: Snap): 'has' | 'maybe' | 'none' {
  const left = snap.searched.get(s.id);
  if (left) return left.includes(id) ? 'has' : 'none';
  return 'maybe';
}

export function MapPanel({ engine, onClose }: { engine: Engine; onClose: () => void }) {
  const [snap] = useState<Snap>(() => engine.mapSnapshot());
  const inTown = Math.abs(snap.px) < TOWN_HALF + 4 && Math.abs(snap.pz) < TOWN_HALF + 4;
  const [view, setView] = useState<View>(inTown ? 'town' : 'all');
  const [sel, setSel] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [house, setHouse] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState(320);

  // 打開地圖時暫停
  useEffect(() => {
    engine.setPause('map', true);
    return () => {
      engine.setPause('map', false);
    };
  }, [engine]);

  useEffect(() => {
    const fit = () => {
      const el = wrap.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      setSize(Math.max(220, Math.floor(Math.min(r.width, r.height))));
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  const src = useMemo(() => (sel ? sourcesOf(sel) : null), [sel]);
  const nodes = useMemo(() => (src ? engine.mapNodes(src.nodes) : []), [src, engine]);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = size * dpr;
    c.height = size * dpr;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawMap(ctx, size, view, snap, sel, src, nodes, house);
  }, [size, view, snap, sel, src, nodes, house]);

  // 點地圖上的房子：看房屋介紹
  const onMapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const half = view === 'all' ? WORLD_HALF : TOWN_HALF + 6;
    const k = size / (half * 2);
    const x = (e.clientX - r.left) / k - half;
    const z = (e.clientY - r.top) / k - half;
    const pad = view === 'all' ? 3 : 1;
    const h = HOUSES.find((h) => Math.abs(x - h.x) < h.w / 2 + pad && Math.abs(z - h.z) < h.d / 2 + pad);
    setHouse(h ? h.id : null);
    if (h) setPicking(false);
  };
  const hInfo = house ? houseInfo(house) : undefined;

  // 結果清單
  const list = useMemo(() => {
    if (!sel || !src) return null;
    const groups = new Map<string, { place: string; spots: { s: Spot; st: 'has' | 'maybe'; chance: number }[]; d: number; dx: number; dz: number }>();
    for (const s of src.spots) {
      const st = spotState(s, sel, snap);
      if (st === 'none') continue;
      const place = placeOf(s);
      const chance = s.table?.find(([t]) => t === sel)?.[1] ?? 0;
      const dx = s.x - snap.px;
      const dz = s.z - snap.pz;
      const d = Math.hypot(dx, dz);
      const g = groups.get(place) ?? { place, spots: [], d, dx, dz };
      g.spots.push({ s, st, chance });
      if (d < g.d) Object.assign(g, { d, dx, dz });
      groups.set(place, g);
    }
    return [...groups.values()].sort((a, b) => {
      const ha = a.spots.some((x) => x.st === 'has') ? 0 : 1;
      const hb = b.spots.some((x) => x.st === 'has') ? 0 : 1;
      return ha - hb || a.d - b.d;
    });
  }, [sel, src, snap]);

  const nearestNode = useMemo(() => {
    let best: { kind: string; d: number; dx: number; dz: number } | null = null;
    for (const n of nodes) {
      const dx = n.x - snap.px;
      const dz = n.z - snap.pz;
      const d = Math.hypot(dx, dz);
      if (!best || d < best.d) best = { kind: n.kind, d, dx, dz };
    }
    return best;
  }, [nodes, snap]);

  const selDef = sel ? itemDef(sel) : null;

  return (
    <div data-testid="map-panel" className="absolute inset-0 z-40 flex items-center justify-center bg-black/70 p-2 sm:p-4" onPointerDown={(e) => e.stopPropagation()}>
      <div className="panel flex h-full max-h-[760px] w-full max-w-[1080px] flex-col overflow-hidden rounded-2xl sm:flex-row">
        {/* 地圖 */}
        <div className="flex min-h-0 flex-col max-sm:shrink-0 sm:flex-1">
          <div className="flex items-center gap-2 border-b border-white/10 px-3 py-2">
            <div className="text-base font-black">🗺️ 全圖</div>
            <div className="ml-1 flex rounded-full bg-white/10 p-0.5 text-xs font-bold">
              {(
                [
                  ['town', '小鎮'],
                  ['all', '全部'],
                ] as const
              ).map(([v, label]) => (
                <button key={v} data-testid={`map-view-${v}`} className={`rounded-full px-3 py-1 ${view === v ? 'bg-[#c9a35a] text-[#1a1410]' : ''}`} onClick={() => setView(v)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="ml-auto text-[10px] opacity-60 max-sm:hidden">看地圖時遊戲暫停</div>
            <button data-testid="map-close" className="h-9 w-9 rounded-full bg-white/10 text-lg sm:hidden" onClick={onClose} aria-label="關閉">
              ✕
            </button>
          </div>
          <div ref={wrap} className="flex min-h-0 flex-1 items-center justify-center p-2 max-sm:aspect-square max-sm:max-h-[min(52vh,100vw)]">
            <canvas data-testid="map-canvas" ref={canvas} style={{ width: size, height: size }} className="cursor-pointer rounded-xl" onClick={onMapClick} />
          </div>
        </div>

        {/* 找東西 */}
        <div className="flex min-h-0 flex-1 flex-col border-white/10 max-sm:border-t sm:w-[340px] sm:flex-none sm:border-l">
          <div className="flex items-center gap-2 px-3 py-2">
            <div className="text-sm font-black">想找什麼？</div>
            <button
              data-testid="map-pick"
              className="ml-1 flex items-center gap-1 rounded-full bg-white/10 px-3 py-1 text-xs font-bold"
              onClick={() => setPicking((p) => !p)}
            >
              {selDef ? (
                <>
                  <span className="text-base leading-none">{selDef.icon}</span> {selDef.name}
                </>
              ) : (
                '選一樣東西'
              )}
              <span className="opacity-60">{picking ? '▲' : '▼'}</span>
            </button>
            {sel && (
              <button className="rounded-full bg-white/10 px-2 py-1 text-xs" onClick={() => setSel(null)}>
                清除
              </button>
            )}
            <button data-testid="map-close-d" className="ml-auto h-9 w-9 rounded-full bg-white/10 text-lg max-sm:hidden" onClick={onClose} aria-label="關閉">
              ✕
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 text-xs">
            {picking ? (
              <div data-testid="map-items">
                {FINDABLE.map((g) => (
                  <div key={g.cat} className="mb-2">
                    <div className="mb-1 text-[11px] font-bold opacity-60">{CAT_LABEL[g.cat]}</div>
                    <div className="flex flex-wrap gap-1">
                      {g.ids.map((id) => {
                        const d = itemDef(id);
                        return (
                          <button
                            key={id}
                            data-testid={`map-item-${id}`}
                            className={`flex items-center gap-1 rounded-lg px-2 py-1 ${sel === id ? 'bg-[#c9a35a] text-[#1a1410]' : 'bg-white/10'}`}
                            onClick={() => {
                              setSel(id);
                              setHouse(null);
                              setPicking(false);
                            }}
                          >
                            <span className="text-sm leading-none">{d.icon}</span>
                            {d.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : hInfo ? (
              <div data-testid="map-house" className="space-y-2">
                <HouseCard h={hInfo} compact />
                <div className="text-[11px] opacity-70">
                  {(() => {
                    const dx = hInfo.x - snap.px;
                    const dz = hInfo.z - snap.pz;
                    const d = Math.hypot(dx, dz);
                    return d < 8 ? '你就在這附近' : `在你的${dirText(dx, dz)}方 ${Math.round(d)} 公尺`;
                  })()}
                </div>
                <button data-testid="map-house-close" className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold" onClick={() => setHouse(null)}>
                  {sel ? '← 回到找東西' : '← 回到房屋清單'}
                </button>
              </div>
            ) : sel && src && list ? (
              <div data-testid="map-results" className="space-y-1.5">
                {list.length === 0 && !src.nodes.length && !src.water && <div className="rounded-lg bg-white/5 p-2">搜過的地方都沒有了。</div>}
                {list.map((g) => {
                  const has = g.spots.some((x) => x.st === 'has');
                  const high = g.spots.some((x) => x.chance >= 0.7);
                  const locked = g.spots.some((x) => x.s.kind === 'locked');
                  return (
                    <div key={g.place} className={`rounded-lg p-2 ${has ? 'bg-[#2f5a2f]/70' : 'bg-white/5'}`}>
                      <div className="flex items-center gap-1.5">
                        <span className={`inline-block h-2.5 w-2.5 rounded-full ${has ? 'bg-[#7ee07e]' : 'bg-[#ffd35a]'}`} />
                        <span className="font-bold">{g.place}</span>
                        <span className="ml-auto opacity-70">
                          {g.d < 8 ? '就在附近' : `${dirText(g.dx, g.dz)} ${Math.round(g.d)} 公尺`}
                        </span>
                      </div>
                      <div className="mt-0.5 opacity-80">
                        {has ? '確定還有：' : high ? '很可能有：' : '有機會找到：'}
                        {[...new Set(g.spots.map((x) => x.s.name))].join('、')}
                        {locked && '（上鎖，要撬棍）'}
                      </div>
                    </div>
                  );
                })}
                {src.nodes.length > 0 && (
                  <div className="rounded-lg bg-white/5 p-2">
                    <div className="font-bold">🌲 荒野採集</div>
                    {src.nodes.map((k) => {
                      const g = GATHER[k as NodeKind];
                      return (
                        <div key={k} className="mt-0.5 opacity-80">
                          <span style={{ color: NODE_COLOR[k] }}>●</span> {g.icon} {g.name}
                          {g.tool ? `（要${itemDef(g.tool).name}）` : ''} · {NODE_WHERE[k as NodeKind]}
                        </div>
                      );
                    })}
                    <div className="mt-0.5 opacity-70">
                      {nearestNode ? `最近的在${dirText(nearestNode.dx, nearestNode.dz)}方 ${Math.round(nearestNode.d)} 公尺` : '附近的都被採光了，過幾天會長回來'}
                    </div>
                  </div>
                )}
                {src.water && (
                  <div className="rounded-lg bg-white/5 p-2">
                    <div className="font-bold">💧 水源</div>
                    <div className="mt-0.5 opacity-80">小鎮西北的水塔、北邊農舍的雨水桶。要帶空瓶子去裝。</div>
                  </div>
                )}
                {src.craft && <div className="rounded-lg bg-white/5 p-2 opacity-80">🔨 也可以自己做（打開合成）</div>}
              </div>
            ) : (
              <div className="space-y-2 opacity-90">
                <div className="rounded-lg bg-white/5 p-2 leading-relaxed">按「選一樣東西」，地圖會標出它可能在哪裡：綠色是搜過、確定還有；黃色是還沒搜、可能有。</div>
                <div className="grid grid-cols-2 gap-1 text-[11px]">
                  <div>
                    <span className="text-[#ffe066]">▲</span> 你在這裡
                  </div>
                  <div>💧 水源</div>
                  <div>🔨 工作台</div>
                  <div>🔥 你的營火</div>
                  <div>
                    <span className="opacity-60">已搜 2/5</span> 搜了幾處
                  </div>
                  <div>🚗 可以搜的車</div>
                </div>
                <div className="pt-1 text-[11px] font-bold opacity-70">🏠 房屋介紹：點地圖上的房子，或點名字</div>
                <div className="flex flex-wrap gap-1">
                  {HOUSES.map((h) => (
                    <button key={h.id} data-testid={`map-house-${h.id}`} className="rounded-lg bg-white/10 px-2 py-1" onClick={() => setHouse(h.id)}>
                      {h.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------- 畫地圖 ----------

function drawMap(
  ctx: CanvasRenderingContext2D,
  size: number,
  view: View,
  snap: Snap,
  sel: string | null,
  src: ReturnType<typeof sourcesOf> | null,
  nodes: { kind: string; x: number; z: number }[],
  house: string | null = null,
) {
  const half = view === 'all' ? WORLD_HALF : TOWN_HALF + 6;
  const k = size / (half * 2);
  const X = (x: number) => (x + half) * k;
  const Z = (z: number) => (z + half) * k;
  const rect = (x0: number, z0: number, x1: number, z1: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.fillRect(X(x0), Z(z0), (x1 - x0) * k, (z1 - z0) * k);
  };
  const W = WORLD_HALF;
  const T = TOWN_HALF;

  ctx.clearRect(0, 0, size, size);
  // 荒野
  rect(-W, -W, W, W, '#3d4a2e');
  rect(-W, -W, W, -T - 4, '#24381f');
  rect(-W, T + 4, W, W, '#6a5b3c');
  // 小鎮草地
  rect(-T, -T, T, T, '#4f5e3a');
  // 人行道與馬路
  rect(-T, -WALK_HALF, T, WALK_HALF, '#7d7b73');
  rect(-WALK_HALF, -T, WALK_HALF, T, '#7d7b73');
  rect(-T, -ROAD_HALF, T, ROAD_HALF, '#36373a');
  rect(-ROAD_HALF, -T, ROAD_HALF, T, '#36373a');
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 1;
  ctx.strokeRect(X(-T), Z(-T), 2 * T * k, 2 * T * k);

  const fs = Math.max(10, Math.min(13, size / 34));

  // 區域名稱
  if (view === 'all') {
    ctx.font = `bold ${fs + 1}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.fillText('北方松林', X(0), Z(-T - (W - T) / 2));
    ctx.fillText('南方荒原', X(0), Z(T + (W - T) / 2));
    ctx.fillText('西邊野地', X(-T - (W - T) / 2), Z(-30));
    ctx.fillText('東邊野地', X(T + (W - T) / 2), Z(-30));
  }

  // 想找的東西：荒野資源
  if (sel && nodes.length) {
    const r = view === 'all' ? 1.6 : 2.4;
    for (const n of nodes) {
      ctx.fillStyle = NODE_COLOR[n.kind] ?? '#fff';
      ctx.beginPath();
      ctx.arc(X(n.x), Z(n.z), r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 房子
  const spotsBy = new Map<string, Spot[]>();
  const later: (() => void)[] = []; // 名稱最後畫，才不會被標記蓋住
  for (const s of SPOTS) if (s.house) spotsBy.set(s.house, [...(spotsBy.get(s.house) ?? []), s]);
  for (const h of HOUSES) {
    const x0 = h.x - h.w / 2;
    const z0 = h.z - h.d / 2;
    ctx.fillStyle = shade(h.wallTint, 0.75);
    ctx.fillRect(X(x0), Z(z0), h.w * k, h.d * k);
    let hl: 'has' | 'maybe' | null = null;
    if (sel && src) {
      for (const s of src.spots) {
        if (s.house !== h.id) continue;
        const st = spotState(s, sel, snap);
        if (st === 'has') hl = 'has';
        else if (st === 'maybe' && hl !== 'has') hl = 'maybe';
      }
    }
    const picked = h.id === house;
    ctx.lineWidth = hl || picked ? 3 : 1.2;
    ctx.strokeStyle = picked ? '#6fd6ff' : hl === 'has' ? '#7ee07e' : hl === 'maybe' ? '#ffd35a' : 'rgba(240,225,195,0.8)';
    ctx.strokeRect(X(x0), Z(z0), h.w * k, h.d * k);
    // 門
    const { side, offset } = h.door;
    ctx.fillStyle = '#e8c070';
    const dw = 1.6 * k;
    if (side === 'S' || side === 'N') ctx.fillRect(X(h.x + offset) - dw / 2, Z(side === 'S' ? z0 + h.d : z0) - 1.5, dw, 3);
    else ctx.fillRect(X(side === 'E' ? x0 + h.w : x0) - 1.5, Z(h.z + offset) - dw / 2, 3, dw);

    // 名稱與搜刮進度（最後才畫）
    later.push(() => {
    const cont = (spotsBy.get(h.id) ?? []).filter((s) => s.kind === 'container' || s.kind === 'locked');
    const done = cont.filter((s) => snap.searched.has(s.id)).length;
    const small = view === 'all';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${small ? fs - 2 : fs}px sans-serif`;
    label(ctx, h.name, X(h.x), Z(h.z) - (small || !cont.length ? 0 : fs * 0.55), '#fff4dc');
    if (!small && cont.length) {
      ctx.font = `${fs - 2}px sans-serif`;
      label(ctx, done >= cont.length ? '已搜完' : `已搜 ${done}/${cont.length}`, X(h.x), Z(h.z) + fs * 0.6, done >= cont.length ? '#9aa' : '#e0d4b8');
    }
    });
  }

  // 家具小圖示（小鎮畫面才畫）、車、水源
  const icon = (t: string, x: number, z: number, px = fs) => {
    ctx.font = `${px}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(t, X(x), Z(z));
  };
  for (const s of SPOTS) {
    if (s.kind === 'water') icon('💧', s.x, s.z, view === 'all' ? fs : fs + 2);
    else if (view === 'town' && s.kind === 'workbench') icon('🔨', s.x, s.z, fs - 1);
    else if (s.id.startsWith('car:')) icon('🚗', s.x, s.z, view === 'all' ? fs - 3 : fs);
  }

  // 想找的東西：每一個地點
  if (sel && src) {
    for (const s of src.spots) {
      const st = spotState(s, sel, snap);
      if (st === 'none') continue;
      ctx.beginPath();
      ctx.arc(X(s.x), Z(s.z), view === 'all' ? 3 : 4.5, 0, Math.PI * 2);
      ctx.fillStyle = st === 'has' ? '#7ee07e' : '#ffd35a';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#1a1410';
      ctx.stroke();
    }
  }

  for (const f of later) f();

  // 營地
  for (const c of snap.camp) icon(c.kind === 'fire' ? (c.lit ? '🔥' : '🪵') : c.kind === 'pot' ? '🍲' : '🛏️', c.x, c.z, fs);

  // 主角
  const px = X(snap.px);
  const pz = Z(snap.pz);
  ctx.save();
  ctx.translate(px, pz);
  ctx.beginPath();
  ctx.arc(0, 0, 11, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,224,102,0.22)';
  ctx.fill();
  // 面向：(sin, cos) 對應地圖的 (右, 下)
  ctx.rotate(-snap.rot + Math.PI);
  ctx.beginPath();
  ctx.moveTo(0, -9);
  ctx.lineTo(6.5, 7);
  ctx.lineTo(0, 3.5);
  ctx.lineTo(-6.5, 7);
  ctx.closePath();
  ctx.fillStyle = '#ffe066';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#1a1410';
  ctx.stroke();
  ctx.restore();
  ctx.font = `bold ${fs - 1}px sans-serif`;
  ctx.textAlign = 'center';
  label(ctx, '你', px, pz + 18, '#ffe066');

  // 指北
  ctx.font = `bold ${fs}px sans-serif`;
  label(ctx, '▲ 北', size - 26, 14, '#fff');
}

function label(ctx: CanvasRenderingContext2D, t: string, x: number, y: number, color: string) {
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  ctx.strokeText(t, x, y);
  ctx.fillStyle = color;
  ctx.fillText(t, x, y);
}

function shade(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * f);
  const g = Math.round(((n >> 8) & 255) * f);
  const b = Math.round((n & 255) * f);
  return `rgb(${r},${g},${b})`;
}
