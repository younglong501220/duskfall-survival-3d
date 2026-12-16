// 第二階段的畫面：數值條、狀態、背包、合成、身體（14 個部位）、營火與鐵鍋。

import { useMemo, useState, type ReactNode } from 'react';
import type { Engine, HudState } from '../game/engine';
import { CAT_LABEL, itemDef } from '../game/items';
import { RECIPES, ROAST, POT_INGREDIENTS, POT_RULES, STATION_LABEL, canCraft, type Station } from '../game/crafting';
import { FUEL_VALUE } from '../game/camp';
import { INV_SLOTS, PART_IDS, PART_NAME, WOUND_NAME, canTreat, countItem, isBleeding, type PartId, type SurvivorState, type TreatAction } from '../game/survival';

export type PanelKind = 'bag' | 'craft' | 'body' | 'camp' | 'map' | null;

// ---------- 數值條 ----------

function Bar({ icon, label, v, color, testid }: { icon: string; label: string; v: number; color: string; testid: string }) {
  const low = v < 25;
  return (
    <div className="flex items-center gap-1.5" title={label}>
      <span className="w-4 text-center text-[13px]">{icon}</span>
      <div className="h-2 w-[84px] overflow-hidden rounded-full bg-white/15 max-sm:w-[64px] short:h-1.5 short:w-[52px]">
        <div data-testid={testid} className={`h-full rounded-full ${low ? 'animate-pulse' : ''}`} style={{ width: `${Math.max(0, Math.min(100, v))}%`, background: color }} />
      </div>
      <span className={`w-6 text-right font-mono text-[10px] ${low ? 'text-[#ff9a8a]' : 'text-white/70'}`}>{Math.round(v)}</span>
    </div>
  );
}

export function Vitals({ hud }: { hud: HudState }) {
  const s = hud.surv;
  return (
    <div className="mt-1.5 flex flex-col gap-1 short:mt-1 short:grid short:grid-cols-2 short:gap-x-3 short:gap-y-0.5">
      <Bar icon="❤️" label="生命" v={s.health} color="#d0503c" testid="bar-health" />
      <Bar icon="🍖" label="飽食" v={s.food} color="#d39a48" testid="bar-food" />
      <Bar icon="💧" label="水分" v={s.water} color="#4a9ad8" testid="bar-water" />
      <Bar icon="🧠" label="理智" v={s.sanity} color="#9a7ad8" testid="bar-sanity" />
      <Bar icon="⚡" label="精力" v={s.energy} color="#c9c14a" testid="bar-energy" />
      <div className="flex items-center gap-1.5 text-[11px] text-white/75">
        <span className="w-4 text-center">🌡️</span>
        <span className={s.temp >= 38 ? 'text-[#ffb27a]' : s.temp < 35.8 ? 'text-[#8fc8ff]' : ''}>{s.temp.toFixed(1)}°C</span>
      </div>
    </div>
  );
}

export function StatusChips({ hud }: { hud: HudState }) {
  if (!hud.statuses.length) return null;
  return (
    <div data-testid="statuses" className="mt-1.5 flex max-w-[230px] flex-wrap gap-1">
      {hud.statuses.map((st) => (
        <span
          key={st.id}
          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${st.tone === 'bad' ? 'bg-[#a8452f]/85' : st.tone === 'warn' ? 'bg-[#8a6a2a]/85' : 'bg-[#3d6a3d]/85'}`}
        >
          {st.icon} {st.label}
        </span>
      ))}
    </div>
  );
}

// ---------- 面板外框 ----------

function Sheet({ title, onClose, children, testid }: { title: string; onClose: () => void; children: ReactNode; testid: string }) {
  return (
    <div
      data-testid={testid}
      className="panel absolute z-30 flex flex-col rounded-2xl max-sm:inset-x-2 max-sm:bottom-2 max-sm:max-h-[64%] sm:right-[76px] sm:top-16 sm:max-h-[calc(100%-5rem)] sm:w-[390px]"
      style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-2.5">
        <div className="text-base font-black">{title}</div>
        <button data-testid="panel-close" className="h-9 w-9 rounded-full bg-white/10 text-lg" onClick={onClose} aria-label="關閉">
          ✕
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">{children}</div>
    </div>
  );
}

const btn = 'rounded-lg px-2.5 py-1.5 text-xs font-bold disabled:opacity-35';

// ---------- 背包 ----------

export function BagPanel({ hud, engine, onClose }: { hud: HudState; engine: Engine; onClose: () => void }) {
  const [sel, setSel] = useState<number | null>(null);
  const inv = hud.surv.inv;
  const cur = sel !== null ? inv[sel] : undefined;
  const d = cur ? itemDef(cur.id) : null;
  const isWeapon = !!d && (d.cat === 'weapon' || cur!.id === 'knife' || cur!.id === 'stone_axe');
  const useLabel = d
    ? isWeapon
      ? hud.surv.equip === cur!.id
        ? '收起來'
        : '拿在手上'
      : d.cat === 'light'
        ? hud.surv.light === cur!.id
          ? cur!.id === 'torch'
            ? '熄掉'
            : '關掉'
          : cur!.id === 'torch'
            ? '點起來'
            : (cur!.uses ?? 0) <= 0
              ? '換電池打開'
              : '打開'
        : cur!.id === 'battery'
          ? '換進手電筒'
          : d.cat === 'food'
      ? '吃'
      : d.cat === 'drink'
        ? '喝'
        : d.cat === 'place'
          ? '放在前面'
          : cur!.id === 'painkiller' || cur!.id === 'antibiotic' || cur!.id === 'stomach_pill'
            ? '服用'
            : d.cat === 'medical'
              ? '去包紮'
              : cur!.id === 'cloth'
                ? '撕成布條'
                : '看說明'
    : '';
  const usesText = (id: string, u: number) =>
    id === 'flashlight' ? `電力 ${Math.round((u / 600) * 100)}%` : id === 'torch' ? `還能燒 ${Math.ceil(u / 60)} 分鐘` : `還能用 ${u} 次`;
  const cells = Array.from({ length: INV_SLOTS }, (_, i) => inv[i]);
  return (
    <Sheet title={`🎒 背包 ${inv.length}/${INV_SLOTS}`} onClose={onClose} testid="bag-panel">
      <div className="grid grid-cols-6 gap-1.5">
        {cells.map((sl, i) => {
          const def = sl ? itemDef(sl.id) : null;
          return (
            <button
              key={i}
              data-testid={sl ? `slot-${sl.id}` : undefined}
              className={`relative aspect-square rounded-lg text-2xl ${sel === i && sl ? 'bg-[#c9a35a]/45 ring-2 ring-[#c9a35a]' : 'bg-white/8'}`}
              onClick={() => setSel(sl ? i : null)}
            >
              {def?.icon}
              {sl && sl.n > 1 && <span className="absolute bottom-0 right-1 text-[10px] font-black">{sl.n}</span>}
              {sl && (hud.surv.equip === sl.id || hud.surv.light === sl.id) && (
                <span className="absolute left-0.5 top-0.5 rounded bg-[#c9a35a] px-0.5 text-[8px] font-black leading-tight text-[#20180e]">{hud.surv.light === sl.id ? '開' : '手'}</span>
              )}
              {sl?.uses !== undefined && def?.uses && (
                <span className="absolute inset-x-1 bottom-0.5 h-1 overflow-hidden rounded bg-black/40">
                  <span className="block h-full bg-[#9ad07a]" style={{ width: `${Math.min(100, (sl.uses / def.uses) * 100)}%` }} />
                </span>
              )}
            </button>
          );
        })}
      </div>
      {cur && d ? (
        <div className="mt-3 rounded-xl bg-white/6 p-3">
          <div className="flex items-baseline gap-2">
            <span className="text-xl">{d.icon}</span>
            <span className="font-black">{d.name}</span>
            <span className="text-[10px] text-white/50">{CAT_LABEL[d.cat]}</span>
            {cur.uses !== undefined && <span className="text-[10px] text-white/60">{usesText(cur.id, Math.round(cur.uses))}</span>}
          </div>
          <p className="mt-1 text-xs leading-relaxed text-white/75">{d.desc}</p>
          <Effects id={cur.id} />
          <div className="mt-2 flex gap-2">
            <button
              data-testid="use-item"
              className={`${btn} flex-1 bg-[#c9a35a] text-[#20180e]`}
              onClick={() => {
                engine.useItem(sel!);
                if (d.cat === 'place' || d.cat === 'medical') onClose();
                const after = engine.surv.inv[sel!];
                if (!after || after.id !== cur.id) setSel(null);
              }}
            >
              {useLabel}
            </button>
            <button
              data-testid="drop-item"
              className={`${btn} bg-white/12`}
              onClick={() => {
                engine.dropItem(sel!);
                setSel(null);
              }}
            >
              丟掉
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-3 text-center text-xs text-white/50">點一格看說明、使用或丟掉</p>
      )}
    </Sheet>
  );
}

function Effects({ id }: { id: string }) {
  const d = itemDef(id);
  const parts: string[] = [];
  const f = (v: number | undefined, n: string) => v && parts.push(`${n} ${v > 0 ? '+' : ''}${v}`);
  f(d.food, '飽食');
  f(d.water, '水分');
  f(d.sanity, '理智');
  f(d.health, '生命');
  f(d.energy, '精力');
  if (d.sick) parts.push('可能鬧肚子');
  if (!parts.length) return null;
  return <div className="mt-1 text-[11px] text-[#e9d29a]">{parts.join(' · ')}</div>;
}

// ---------- 合成 ----------

export function CraftPanel({ hud, engine, onClose }: { hud: HudState; engine: Engine; onClose: () => void }) {
  const s = hud.surv;
  const st = new Set<Station>(['none']);
  if (hud.stations.workbench) st.add('workbench');
  if (hud.stations.fire) st.add('fire');
  const groups = ['工具', '武器與照明', '生火與營地', '醫療', '材料'] as const;
  return (
    <Sheet title="🔨 合成" onClose={onClose} testid="craft-panel">
      {groups.map((g) => (
        <div key={g} className="mb-3">
          <div className="mb-1.5 text-[11px] font-bold text-white/55">{g}</div>
          <div className="flex flex-col gap-1.5">
            {RECIPES.filter((r) => r.group === g).map((r) => {
              const ok = canCraft(s, r, st);
              const out = itemDef(r.out);
              return (
                <div key={r.id} className="flex items-center gap-2 rounded-xl bg-white/6 px-2.5 py-2">
                  <span className="text-2xl">{out.icon}</span>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold">
                      {out.name}
                      {r.n > 1 && ` ×${r.n}`}
                    </div>
                    <div className="flex flex-wrap gap-x-2 text-[11px]">
                      {Object.entries(r.cost).map(([id, n]) => {
                        const have = countItem(s, id);
                        return (
                          <span key={id} className={have >= n ? 'text-white/75' : 'text-[#ff9a8a]'}>
                            {itemDef(id).icon}
                            {itemDef(id).name} {have}/{n}
                          </span>
                        );
                      })}
                      {(r.tools ?? []).map((t) => (
                        <span key={t} className={countItem(s, t) ? 'text-white/75' : 'text-[#ff9a8a]'}>
                          要帶{itemDef(t).name}
                        </span>
                      ))}
                      {r.station !== 'none' && <span className={st.has(r.station) ? 'text-white/75' : 'text-[#ff9a8a]'}>{STATION_LABEL[r.station]}</span>}
                    </div>
                  </div>
                  <button data-testid={`craft-${r.id}`} disabled={!ok} className={`${btn} bg-[#c9a35a] text-[#20180e]`} onClick={() => engine.craft(r.id)}>
                    做
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ))}
      <p className="text-[11px] leading-relaxed text-white/50">荒野撿細枝、燧石、割草；小鎮廚房、衣櫃、五金行找材料。木工台在後院工作坊和修車廠。</p>
    </Sheet>
  );
}

// ---------- 身體 ----------

const TREAT: { a: TreatAction; label: string }[] = [
  { a: 'disinfect', label: '酒精消毒' },
  { a: 'stitch', label: '縫合' },
  { a: 'bandage', label: '消毒繃帶' },
  { a: 'rag', label: '布條包紮' },
  { a: 'unwrap', label: '拆繃帶' },
];

function partLine(s: SurvivorState, id: PartId) {
  const p = s.parts[id];
  const bits: string[] = [];
  if (p.wound !== 'none') bits.push(WOUND_NAME[p.wound]);
  if (p.wound === 'laceration') bits.push(p.stitched ? '已縫合' : '要縫合');
  if (p.bandage === 'rag') bits.push('布條');
  if (p.bandage === 'clean') bits.push('消毒繃帶');
  if (p.bandage !== 'none' && p.dirt > 0.6) bits.push('繃帶髒了');
  if (isBleeding(p)) bits.push('流血');
  if (p.infection > 0.5) bits.push('化膿');
  else if (p.infection > 0.05) bits.push('發炎');
  if (p.wound !== 'none' && p.heal > 0) bits.push(`癒合 ${Math.round(p.heal * 100)}%`);
  return bits;
}

export function BodyPanel({ hud, engine, onClose }: { hud: HudState; engine: Engine; onClose: () => void }) {
  const s = hud.surv;
  const hurt = PART_IDS.filter((id) => s.parts[id].wound !== 'none' || s.parts[id].infection > 0.05 || s.parts[id].bandage !== 'none');
  const [showAll, setShowAll] = useState(false);
  const list = showAll ? PART_IDS : hurt;
  const pills = [
    { id: 'painkiller' as const, label: '止痛藥' },
    { id: 'antibiotic' as const, label: '抗生素' },
    { id: 'stomach_pill' as const, label: '腸胃藥' },
  ];
  return (
    <Sheet title="🩺 身體" onClose={onClose} testid="body-panel">
      <div className="mb-2 flex flex-wrap gap-1.5">
        {pills.map((p) => (
          <button key={p.id} data-testid={`pill-${p.id}`} disabled={!countItem(s, p.id)} className={`${btn} bg-white/12`} onClick={() => engine.pill(p.id)}>
            {itemDef(p.id).icon} {p.label} ×{countItem(s, p.id)}
          </button>
        ))}
      </div>
      <div className="mb-2 text-[11px] text-white/55">
        有 🩹布條 {countItem(s, 'rag')} · 🧻消毒繃帶 {countItem(s, 'bandage')} · 🧪酒精 {s.inv.filter((x) => x.id === 'alcohol').reduce((a, b) => a + (b.uses ?? 0), 0)} 次 · 🪡針線{' '}
        {s.inv.filter((x) => x.id === 'suture').reduce((a, b) => a + (b.uses ?? 0), 0)} 次
      </div>
      {!list.length && <p className="py-4 text-center text-sm text-white/60">全身都沒事 👍</p>}
      <div className="flex flex-col gap-1.5">
        {list.map((id) => {
          const bits = partLine(s, id);
          const acts = TREAT.filter((t) => canTreat(s, id, t.a));
          const bad = isBleeding(s.parts[id]) || s.parts[id].infection > 0.05;
          return (
            <div key={id} data-testid={`part-${id}`} className={`rounded-xl px-2.5 py-2 ${bad ? 'bg-[#a8452f]/25' : 'bg-white/6'}`}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-bold">{PART_NAME[id]}</span>
                <span className="text-right text-[11px] text-white/70">{bits.length ? bits.join(' · ') : '沒事'}</span>
              </div>
              {acts.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {acts.map((t) => (
                    <button key={t.a} data-testid={`treat-${id}-${t.a}`} className={`${btn} bg-[#5f7f4f]`} onClick={() => engine.treat(id, t.a)}>
                      {t.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <button className="mt-2 w-full text-center text-[11px] text-white/50 underline" onClick={() => setShowAll((v) => !v)}>
        {showAll ? '只看有傷的部位' : '看全部 14 個部位'}
      </button>
      <p className="mt-2 text-[11px] leading-relaxed text-white/50">
        傷口要包起來才會好；撕裂傷要先縫合。布條容易髒，髒了會發炎：拆掉、用酒精消毒、換乾淨的繃帶。發炎嚴重就要抗生素。
      </p>
    </Sheet>
  );
}

// ---------- 營火與鐵鍋 ----------

export function CampPanel({ hud, engine, onClose }: { hud: HudState; engine: Engine; onClose: () => void }) {
  const s = hud.surv;
  const { fire, pot } = hud.camp;
  const [picks, setPicks] = useState<string[]>([]);
  const fuels = Object.keys(FUEL_VALUE).filter((id) => countItem(s, id) > 0);
  const roastable = Object.keys(ROAST).filter((id) => countItem(s, id) > 0);
  const avail = useMemo(() => POT_INGREDIENTS.filter((id) => countItem(s, id) > 0), [s]);
  const used = (id: string) => picks.filter((x) => x === id).length;
  return (
    <Sheet title="🔥 營地" onClose={onClose} testid="camp-panel">
      {!fire && !pot && <p className="py-4 text-center text-sm text-white/60">走近營火或鐵鍋再打開</p>}
      {fire && (
        <div className="mb-3 rounded-xl bg-white/6 p-3">
          <div className="flex items-center justify-between text-sm font-bold">
            <span>🔥 營火{fire.fuel > 0 ? '' : '（熄了）'}</span>
            <span className="font-mono text-xs text-white/60">{Math.ceil(fire.fuel / 20)} 小時</span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/15">
            <div data-testid="fire-fuel" className="h-full rounded-full bg-[#e08a3a]" style={{ width: `${(fire.fuel / fire.max) * 100}%` }} />
          </div>
          <div className="mt-2 text-[11px] text-white/55">加柴</div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {fuels.length ? (
              fuels.map((id) => (
                <button key={id} data-testid={`fuel-${id}`} className={`${btn} bg-white/12`} onClick={() => engine.fireAdd(id)}>
                  {itemDef(id).icon} {itemDef(id).name} ×{countItem(s, id)}
                </button>
              ))
            ) : (
              <span className="text-[11px] text-white/45">背包裡沒有乾草、細枝、木頭或木板</span>
            )}
          </div>
          <div className="mt-2 text-[11px] text-white/55">烤一下（野莓、松林菇；生水可以煮沸）</div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {roastable.length ? (
              roastable.map((id) => (
                <button key={id} data-testid={`roast-${id}`} disabled={fire.fuel <= 0} className={`${btn} bg-[#8a5a2a]`} onClick={() => engine.roast(id)}>
                  {itemDef(id).icon} {itemDef(id).name} → {itemDef(ROAST[id]).name}
                </button>
              ))
            ) : (
              <span className="text-[11px] text-white/45">沒有可以烤的東西</span>
            )}
          </div>
        </div>
      )}
      {pot && (
        <div className="rounded-xl bg-white/6 p-3">
          <div className="text-sm font-bold">🍳 鐵鍋 {pot.ready ? '' : '（旁邊要有燒著的營火）'}</div>
          <div className="mt-2 flex gap-2">
            {[0, 1, 2].map((i) => (
              <button
                key={i}
                data-testid={`pot-slot-${i}`}
                className="flex h-12 flex-1 items-center justify-center rounded-lg bg-black/30 text-2xl"
                onClick={() => setPicks((p) => p.filter((_, j) => j !== i))}
              >
                {picks[i] ? itemDef(picks[i]).icon : <span className="text-xs text-white/35">空</span>}
              </button>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {avail.map((id) => (
              <button
                key={id}
                data-testid={`pot-add-${id}`}
                disabled={picks.length >= 3 || used(id) >= countItem(s, id)}
                className={`${btn} bg-white/12`}
                onClick={() => setPicks((p) => [...p, id])}
              >
                {itemDef(id).icon} {itemDef(id).name} ×{countItem(s, id) - used(id)}
              </button>
            ))}
            {!avail.length && <span className="text-[11px] text-white/45">背包裡沒有食材</span>}
          </div>
          <button
            data-testid="pot-cook"
            disabled={picks.length !== 3 || !pot.ready || !!hud.busy}
            className={`${btn} mt-2 w-full bg-[#c9a35a] py-2 text-sm text-[#20180e]`}
            onClick={() => {
              engine.cook(picks);
              setPicks([]);
            }}
          >
            放三樣下去煮
          </button>
          <details className="mt-2 text-[11px] text-white/60">
            <summary>食譜筆記</summary>
            <ul className="mt-1 list-disc pl-4 leading-relaxed">
              {POT_RULES.map((r) => (
                <li key={r.out}>
                  {itemDef(r.out).icon}
                  {itemDef(r.out).name}：{r.hint}
                </li>
              ))}
              <li>亂放會煮出焦黑糊糊</li>
            </ul>
          </details>
        </div>
      )}
    </Sheet>
  );
}
