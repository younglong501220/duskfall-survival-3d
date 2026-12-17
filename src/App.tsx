import { useEffect, useRef, useState } from 'react';
import { loadAll } from './game/assets';
import { Engine, type HudState } from './game/engine';
import { QUALITY_OPTIONS, qualityStore, type Quality } from './game/quality';
import { prefStore, ZOMBIE_SPEEDS, type Prefs } from './game/prefs';
import { clearSave, readSave, type SaveData } from './game/save';
import { clockText } from './game/daynight';
import { UpdateBanner, buildId } from './ui/UpdateBanner';
import { Joystick } from './ui/Joystick';
import { MapPanel } from './ui/MapPanel';
import { HelpPanel } from './ui/HelpPanel';
import { HeroSelect } from './ui/HeroSelect';
import type { HeroId } from './game/heroes';
import type { Look } from './game/look';
import { MUSIC_MODES, sound, TRACK_LABEL, type AudioPrefs } from './audio/sound';
import { BagPanel, BodyPanel, CampPanel, CraftPanel, StatusChips, Vitals, type PanelKind } from './ui/Survival';

const isTouch = (() => {
  try {
    return window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
})();

const APP_VERSION: string = import.meta.env.VITE_APP_VERSION ?? '1.0.0';

const PHASE_ICON: Record<string, string> = { dawn: '🌅', day: '☀️', dusk: '🌇', night: '🌙' };

export default function App() {
  const host = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'title' | 'play'>('title');
  const [save, setSave] = useState<SaveData | null>(() => readSave());
  const [hud, setHud] = useState<HudState | null>(null);
  const [toast, setToast] = useState(0);
  const [settings, setSettings] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);
  const [picking, setPicking] = useState(false);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [quality, setQuality] = useState<Quality>(qualityStore.get());
  const [hint, setHint] = useState(true);
  const [panel, setPanel] = useState<PanelKind>(null);
  const [toasts, setToasts] = useState<{ id: number; text: string; tone: string; ms?: number }[]>([]);
  const [death, setDeath] = useState<{ cause: string; day: number } | null>(null);
  const toastId = useRef(0);
  const [help, setHelp] = useState(false);
  const [audio, setAudio] = useState<AudioPrefs>(sound.prefs);
  useEffect(() => {
    const off = sound.subscribe(setAudio);
    return () => {
      off();
    };
  }, []);
  const [prefs, setPrefs] = useState<Prefs>(prefStore.prefs);
  useEffect(() => prefStore.subscribe(setPrefs), []);
  const [isFull, setIsFull] = useState(false);
  useEffect(() => {
    const on = () => setIsFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  // 切到別的 App、接電話：回來時先暫停，點一下才繼續
  const [away, setAway] = useState(false);
  useEffect(() => {
    if (mode !== 'play') return;
    const onVis = () => {
      if (document.hidden) setAway(true);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [mode]);
  // 電腦關分頁時：先存檔，再讓瀏覽器跳「確定要離開嗎？」（框裡的字由瀏覽器決定）
  useEffect(() => {
    if (mode !== 'play') return;
    const onBefore = (e: BeforeUnloadEvent) => {
      const eng = engine.current;
      if (!eng || death) return;
      eng.save();
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBefore);
    return () => window.removeEventListener('beforeunload', onBefore);
  }, [mode, death]);
  useEffect(() => {
    if (!settings) setLeaving(false);
  }, [settings]);

  // 說明、設定開著，或剛切回來時，遊戲暫停
  useEffect(() => {
    const eng = engine.current;
    if (!eng) return;
    const play = mode === 'play' && !death;
    eng.setPause('help', play && help);
    eng.setPause('settings', play && settings);
    eng.setPause('away', play && away);
  }, [help, settings, away, mode, death]);

  useEffect(() => {
    let eng: Engine | null = null;
    let cancelled = false;
    loadAll((d, t) => setProgress(d / t))
      .then(() => {
        if (cancelled || !host.current) return;
        eng = new Engine(host.current);
        eng.onHud = setHud;
        eng.onSaved = () => setToast((n) => n + 1);
        eng.onToast = (text, tone = 'info', ms = 3200) => {
          const id = ++toastId.current;
          setToasts((t) => [...t.slice(-2), { id, text, tone, ms }]);
          window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), ms);
        };
        eng.onPanel = (p) => setPanel(p.kind === 'camp' ? 'camp' : p.kind === 'craft' ? 'craft' : 'body');
        eng.onDeath = (cause, day) => {
          setPanel(null);
          setDeath({ cause, day });
        };
        engine.current = eng;
        setReady(true);
      })
      .catch((e: unknown) => {
        console.error(e);
        setError('素材載入失敗，請重新整理頁面再試一次。');
      });
    const unsub = qualityStore.subscribe(setQuality);
    return () => {
      cancelled = true;
      unsub();
      eng?.dispose();
    };
  }, []);

  useEffect(() => {
    if (mode !== 'play') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || death) return;
      const k = e.key.toLowerCase();
      const toggle = (p: PanelKind) => setPanel((cur) => (cur === p ? null : p));
      if (k === 'b' || k === 'i' || k === 'tab') {
        e.preventDefault();
        toggle('bag');
      } else if (k === 'c') toggle('craft');
      else if (k === 'h') toggle('body');
      else if (k === 'm') toggle('map');
      else if (k === '?' || k === 'f1') {
        e.preventDefault();
        setHelp((h) => !h);
      } else if (k === 'escape') {
        setPanel(null);
        setHelp(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, death]);

  useEffect(() => {
    if (!hint || mode !== 'play') return;
    const t = window.setTimeout(() => setHint(false), 12000);
    return () => window.clearTimeout(t);
  }, [hint, mode]);

  const startGame = (fresh: boolean, pick?: { id: HeroId; name: string; look?: Look }) => {
    const eng = engine.current;
    if (!eng) return;
    if (fresh) clearSave();
    // 死掉重來：沿用同一個主角
    eng.start(fresh ? null : readSave(), pick ?? { id: eng.heroId, name: eng.heroName, look: eng.heroLook });
    setConfirmNew(false);
    setPicking(false);
    setPanel(null);
    setDeath(null);
    setMode('play');
    setAway(false);
    setHint(true);
    // 第一次開新遊戲，自動打開說明
    if (fresh) {
      try {
        if (!localStorage.getItem('duskfall-3d:help-seen')) {
          localStorage.setItem('duskfall-3d:help-seen', '1');
          setHelp(true);
        }
      } catch {
        /* 沒辦法記就算了 */
      }
    }
  };

  const backToTitle = (save = true) => {
    engine.current?.stop(save);
    setLeaving(false);
    setSettings(false);
    setPanel(null);
    setDeath(null);
    setSave(readSave());
    setMode('title');
  };

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div ref={host} className="absolute inset-0" />
      <UpdateBanner onUpdate={() => engine.current?.save()} />

      {mode === 'title' && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-gradient-to-b from-black/70 via-black/30 to-black/80 px-6 text-center">
          <div className={`text-[13px] tracking-[0.4em] text-[#c9b48a] ${picking ? 'short:hidden' : ''}`}>DUSKFALL 3D</div>
          <h1 className={`mt-2 text-5xl ${picking ? 'max-sm:text-3xl short:hidden' : ''} font-black tracking-wider text-[#f1e6cc] drop-shadow-[0_4px_12px_rgba(0,0,0,0.8)] max-sm:text-4xl`}>暮色餘生</h1>
          <p className={`mt-3 ${picking ? 'hidden' : ''} max-w-md text-sm text-[#d8cfbd]/90`}>小鎮在中間，松林荒野圍在外圈。在荒野採集、在小鎮搜刮，顧好飢餓、口渴、理智和傷口，撐過每一夜。</p>
          {error ? (
            <p className="mt-8 text-[#ff9a8a]">{error}</p>
          ) : !ready ? (
            <div className="mt-10 w-64">
              <div className="h-2 overflow-hidden rounded-full bg-white/15">
                <div className="h-full rounded-full bg-[#c9a35a] transition-all" style={{ width: `${Math.round(progress * 100)}%` }} />
              </div>
              <div className="mt-2 text-xs text-white/60">載入中 {Math.round(progress * 100)}%</div>
            </div>
          ) : picking ? (
            <HeroSelect onStart={(id, name, look) => startGame(true, { id, name, look })} onBack={() => setPicking(false)} />
          ) : confirmNew ? (
            <div className="panel mt-10 w-72 rounded-2xl p-5">
              <p className="text-sm">開新遊戲會蓋掉目前的存檔（第 {save?.day} 天），確定嗎？</p>
              <div className="mt-4 flex gap-3">
                <button data-testid="confirm-new" className="flex-1 rounded-xl bg-[#a8452f] py-2.5 font-bold" onClick={() => {
                    setConfirmNew(false);
                    setPicking(true);
                  }}>
                  重新開始
                </button>
                <button className="flex-1 rounded-xl bg-white/15 py-2.5" onClick={() => setConfirmNew(false)}>
                  取消
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-10 flex w-72 flex-col gap-3">
              {save && (
                <button data-testid="continue" className="rounded-2xl bg-[#c9a35a] py-3.5 text-lg font-black text-[#20180e] shadow-lg" onClick={() => startGame(false)}>
                  繼續遊戲
                  <div className="text-xs font-semibold opacity-75">
                    第 {save.day} 天 {clockText(save.hour)}
                  </div>
                </button>
              )}
              <button
                data-testid="new-game"
                className={`rounded-2xl py-3.5 text-lg font-black shadow-lg ${save ? 'bg-white/15 text-[#f1e6cc]' : 'bg-[#c9a35a] text-[#20180e]'}`}
                onClick={() => (save ? setConfirmNew(true) : setPicking(true))}
              >
                新遊戲
              </button>
              <button data-testid="title-help" className="rounded-2xl bg-white/8 py-2.5 text-sm font-bold text-[#e6dcc6]" onClick={() => setHelp(true)}>
                ❓ 怎麼玩
              </button>
            </div>
          )}
          <div className="absolute bottom-4 text-[11px] text-white/45">版本 {APP_VERSION}（{buildId}）</div>
        </div>
      )}

      {mode === 'play' && hud && (
        <>
          <div className="panel pointer-events-none absolute left-3 top-3 z-20 rounded-2xl px-4 py-2.5 short:left-2 short:top-2 short:px-3 short:py-1.5" style={{ marginTop: 'env(safe-area-inset-top)' }}>
            <div className="flex items-baseline gap-2">
              <span className="text-lg font-black short:text-base">第 {hud.day} 天</span>
              <span className="font-mono text-base">{hud.clock}</span>
              <span className="text-sm">
                {PHASE_ICON[hud.phaseId]} {hud.phase}
              </span>
              {hud.weather !== 'clear' && (
                <span data-testid="weather" className="text-sm">
                  {hud.weatherIcon} {hud.weatherLabel}
                </span>
              )}
            </div>
            <div data-testid="place" className="mt-0.5 text-xs text-[#d8cfbd]/85">
              <span data-testid="hero-name" className="font-bold text-[#f1e6cc]">{hud.name}</span>・📍 {hud.place}
            </div>
            <Vitals hud={hud} />
            <StatusChips hud={hud} />
            {hud.threat > 0 && (
              <div data-testid="threat-m" className="mt-1.5 animate-pulse rounded-full bg-[#8a2a1e]/90 px-2 py-0.5 text-center text-[11px] font-black sm:hidden">
                ⚠️ {hud.threat} 隻殭屍在追你
              </div>
            )}
          </div>

          <button
            data-testid="settings-btn"
            className="panel absolute right-3 top-3 z-20 h-11 w-11 rounded-full text-xl"
            style={{ marginTop: 'env(safe-area-inset-top)' }}
            onClick={() => setSettings(true)}
            aria-label="設定"
          >
            ⚙️
          </button>

          {toast > 0 && (
            <div key={toast} className="toast panel pointer-events-none absolute right-16 top-4 z-20 rounded-full px-3 py-1.5 text-xs" style={{ marginTop: 'env(safe-area-inset-top)' }}>
              💾 已存檔
            </div>
          )}

          <div className="pointer-events-none absolute left-1/2 top-3 z-20 flex w-[min(92%,420px)] -translate-x-1/2 flex-col items-center gap-1.5 max-sm:top-auto max-sm:bottom-[190px] short:top-auto short:bottom-[118px] short:w-[min(46%,360px)]" style={{ marginTop: 'env(safe-area-inset-top)' }}>
            {toasts.map((t) => (
              <div
                key={t.id}
                data-testid="toast"
                style={{ animationDuration: `${t.ms ?? 3200}ms` }}
                className={`toast-long panel rounded-2xl px-3.5 py-1.5 text-center text-xs font-bold ${t.tone === 'bad' ? 'text-[#ffb3a3]' : t.tone === 'good' ? 'text-[#c8eab0]' : ''}`}
              >
                {t.text}
              </div>
            ))}
          </div>

          {hud.busy && (
            <div className="pointer-events-none absolute left-1/2 top-[58%] z-20 w-44 -translate-x-1/2 text-center">
              <div className="mb-1 text-xs font-bold drop-shadow">{hud.busy.label}…</div>
              <div className="h-2 overflow-hidden rounded-full bg-black/50">
                <div data-testid="busy-bar" className="h-full rounded-full bg-[#e9d29a]" style={{ width: `${hud.busy.p * 100}%` }} />
              </div>
            </div>
          )}

          <div className="absolute right-3 top-16 z-20 flex flex-col gap-2 max-sm:top-[64px] short:right-16 short:top-3 short:flex-row" style={{ marginTop: 'env(safe-area-inset-top)' }}>
            {(
              [
                ['bag', '🎒', '背包', 'B'],
                ['craft', '🔨', '合成', 'C'],
                ['body', '🩺', '身體', 'H'],
                ['map', '🗺️', '地圖', 'M'],
              ] as const
            ).map(([k, icon, label, key]) => (
              <button
                key={k}
                data-testid={`open-${k}`}
                className={`panel relative h-12 w-12 rounded-2xl text-xl short:h-11 short:w-11 short:text-lg ${panel === k ? 'ring-2 ring-[#c9a35a]' : ''}`}
                onClick={() => setPanel((p) => (p === k ? null : k))}
                aria-label={label}
              >
                {icon}
                <div className="text-[9px] leading-none">
                  {label}
                  {!isTouch && ` ${key}`}
                </div>
                {k === 'body' && hud.statuses.some((x) => x.id === 'bleed' || x.id === 'infect') && (
                  <span className="absolute -right-1 -top-1 h-3.5 w-3.5 animate-pulse rounded-full bg-[#e0503a]" />
                )}
              </button>
            ))}
            {prefs.hints && (
              <button data-testid="hint-btn" className="panel h-12 w-12 rounded-2xl text-xl short:h-11 short:w-11 short:text-lg" onClick={() => engine.current?.hintNow()} aria-label="提示">
                💡<div className="text-[9px] leading-none">提示</div>
              </button>
            )}
            <button
              data-testid="mute-btn"
              className={`panel h-12 w-12 rounded-2xl text-xl short:h-11 short:w-11 short:text-lg ${audio.muted ? 'ring-2 ring-[#e0503a]/80' : ''}`}
              onClick={() => sound.setPrefs({ muted: !audio.muted })}
              aria-label={audio.muted ? '取消靜音' : '靜音'}
            >
              {audio.muted ? '🔇' : '🔊'}
              <div className="text-[9px] leading-none">{audio.muted ? '已靜音' : '靜音'}</div>
            </button>
            {(hud.camp.fire || hud.camp.pot) && (
              <button data-testid="open-camp" className={`panel h-12 w-12 rounded-2xl text-xl short:h-11 short:w-11 short:text-lg ${panel === 'camp' ? 'ring-2 ring-[#c9a35a]' : ''}`} onClick={() => setPanel((p) => (p === 'camp' ? null : 'camp'))}>
                🔥<div className="text-[9px] leading-none">營地</div>
              </button>
            )}
          </div>

          {isTouch && <Joystick onMove={(x, y) => engine.current && (engine.current.joy = { x, y })} />}

          {/* 被打中：畫面閃紅；理智低、暗影出現：四周變暗 */}
          {hud.hits > 0 && <div key={hud.hits} className="hurt-flash pointer-events-none absolute inset-0 z-10" />}
          {(hud.shades > 0 || (hud.surv.sanity < 35 && hud.phaseId === 'night')) && (
            <div
              data-testid="dread"
              className="dread pointer-events-none absolute inset-0 z-10"
              style={{ opacity: Math.min(1, (35 - Math.min(35, hud.surv.sanity)) / 30 + hud.shades * 0.25) }}
            />
          )}
          {hud.threat > 0 && (
            <div data-testid="threat" className="pointer-events-none absolute bottom-[76px] left-1/2 z-20 -translate-x-1/2 animate-pulse rounded-full bg-[#8a2a1e]/85 px-3 py-1 text-xs font-black max-sm:hidden">
              ⚠️ {hud.threat} 隻殭屍在追你
            </div>
          )}

          {!panel && (
            <div className="absolute bottom-8 right-5 z-20 flex flex-col items-center gap-2" style={{ marginBottom: 'env(safe-area-inset-bottom)' }}>
              {hud.weapon.gun && (hud.weapon.mag < hud.weapon.magMax || hud.weapon.reloading > 0) && (
                <button
                  data-testid="reload-btn"
                  className="panel relative h-11 w-11 overflow-hidden rounded-full text-base"
                  onClick={() => engine.current?.reload()}
                  aria-label="換彈"
                >
                  {hud.weapon.reloading > 0 && <span className="absolute inset-x-0 bottom-0 bg-[#c9a35a]/50" style={{ height: `${hud.weapon.reloading * 100}%` }} />}
                  <span className="relative">🔄</span>
                  <div className="relative text-[8px] leading-none">{isTouch ? '換彈' : 'R'}</div>
                </button>
              )}
              <button
                data-testid="attack-btn"
                className="flex h-[84px] w-[84px] flex-col items-center justify-center rounded-full border-2 border-[#ffcfb8]/60 bg-[#8a3424]/88 text-center shadow-xl active:scale-95"
                onPointerDown={(e) => {
                  e.preventDefault();
                  engine.current?.attack();
                }}
              >
                <span className="text-2xl leading-none">{hud.weapon.icon}</span>
                <span data-testid="weapon-label" className="mt-0.5 text-[10px] font-black leading-tight">
                  {hud.weapon.gun ? `${hud.weapon.mag}/${hud.weapon.magMax} · ${hud.weapon.reserve}` : hud.weapon.name}
                </span>
                {!isTouch && <span className="text-[8px] opacity-70">J／左鍵</span>}
              </button>
            </div>
          )}

          {!panel && (hud.board || hud.light) && (
            <div className="absolute bottom-[136px] right-[112px] z-20 flex gap-2 max-sm:bottom-[134px] max-sm:right-[108px]" style={{ marginBottom: 'env(safe-area-inset-bottom)' }}>
              {hud.light && (
                <button
                  data-testid="light-btn"
                  className={`panel relative h-12 w-12 overflow-hidden rounded-2xl text-lg ${hud.light.on ? 'ring-2 ring-[#ffe08a]' : 'opacity-80'}`}
                  onClick={() => engine.current?.toggleLight()}
                  aria-label="照明"
                >
                  {hud.light.kind === 'flashlight' ? '🔦' : '🔥'}
                  <div className="text-[8px] leading-none">{hud.light.on ? '開' : '關'}{!isTouch && ' L'}</div>
                  <span className="absolute inset-x-1.5 bottom-1 h-1 overflow-hidden rounded bg-black/40">
                    <span className="block h-full bg-[#ffe08a]" style={{ width: `${hud.light.pct * 100}%` }} />
                  </span>
                </button>
              )}
              {hud.board && (
                <button
                  data-testid="board-btn"
                  className={`panel h-12 rounded-2xl px-2 text-lg ${hud.board.enabled ? '' : 'opacity-60'}`}
                  onClick={() => engine.current?.pressBoard()}
                >
                  {hud.board.icon}
                  <div className="text-[9px] font-bold leading-none">
                    {hud.board.label}
                    {!isTouch && ' G'}
                  </div>
                </button>
              )}
            </div>
          )}

          {hud.action && !panel && (
            <button
              data-testid="action-btn"
              className={`absolute bottom-8 right-[112px] z-20 flex h-20 w-20 flex-col items-center justify-center rounded-full border-2 px-1 text-center shadow-xl max-sm:right-[106px] ${
                hud.action.enabled ? 'border-[#f1e6cc]/70 bg-[#7a5432]/88' : 'border-white/25 bg-[#3a3632]/85 text-white/70'
              }`}
              style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
              onClick={() => engine.current?.pressAction()}
            >
              <span className="text-2xl leading-none">{hud.action.icon}</span>
              <span data-testid="action-label" className="mt-0.5 text-[11px] font-black leading-tight">
                {hud.action.label.split('（')[0]}
              </span>
              {hud.action.label.includes('（') && <span className="text-[9px] leading-tight opacity-80">{hud.action.label.split('（')[1].replace('）', '')}</span>}
              {!isTouch && <span className="text-[9px] opacity-70">F 鍵</span>}
            </button>
          )}

          {panel === 'bag' && engine.current && <BagPanel hud={hud} engine={engine.current} onClose={() => setPanel(null)} />}
          {panel === 'craft' && engine.current && <CraftPanel hud={hud} engine={engine.current} onClose={() => setPanel(null)} />}
          {panel === 'body' && engine.current && <BodyPanel hud={hud} engine={engine.current} onClose={() => setPanel(null)} />}
          {panel === 'map' && engine.current && <MapPanel engine={engine.current} onClose={() => setPanel(null)} />}
          {panel === 'camp' && engine.current && <CampPanel hud={hud} engine={engine.current} onClose={() => setPanel(null)} />}

          {hud.sleeping && (
            <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-gradient-to-b from-[#05060c]/80 to-[#0a0a18]/92 text-center">
              <div className="text-4xl">💤</div>
              <div className="mt-2 text-lg font-black">睡覺中…</div>
              <div className="mt-1 text-xs text-white/60">時間過得比較快 · 精力 {Math.round(hud.surv.energy)}</div>
              <button data-testid="wake-btn" className="mt-6 rounded-2xl bg-white/15 px-6 py-3 font-bold" onClick={() => engine.current?.wake('醒過來了')}>
                起床
              </button>
            </div>
          )}

          {death && (
            <div data-testid="death-screen" className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-black/80 px-6 text-center">
              <div className="text-sm tracking-[0.3em] text-[#c9b48a]">你倒下了</div>
              <div className="mt-2 text-3xl font-black text-[#f1e6cc]">撐了 {death.day} 天</div>
              <div className="mt-2 text-sm text-[#ffb3a3]">原因：{death.cause}</div>
              <div className="mt-8 flex w-64 flex-col gap-3">
                <button data-testid="death-restart" className="rounded-2xl bg-[#c9a35a] py-3 text-lg font-black text-[#20180e]" onClick={() => {
                    setConfirmNew(false);
                    setPicking(true);
                  }}>
                  重新開始
                </button>
                <button className="rounded-2xl bg-white/15 py-2.5 text-sm" onClick={() => backToTitle()}>
                  回到標題
                </button>
              </div>
            </div>
          )}

          {hint && !panel && !settings && (
            <div className="panel pointer-events-none absolute bottom-6 left-1/2 z-10 max-w-[92%] -translate-x-1/2 rounded-2xl px-4 py-2 text-center text-xs leading-relaxed max-sm:bottom-auto max-sm:top-[236px]">
              {isTouch
                ? '左下按住拖動移動，推到底會跑 · 右下紅色鈕攻擊 · 靠近東西會出現動作鈕 · 天黑記得開手電筒 · 右上 🗺️ 看全圖 · ⚙️ 裡有說明'
                : 'WASD 移動 · Shift 跑 · 左鍵或 J 攻擊 · F 互動 · L 手電筒 · G 釘木板 · R 換彈 · B 背包 · C 合成 · H 身體 · M 地圖 · ? 說明'}
            </div>
          )}

          {away && !death && !hud.sleeping && (
            <div data-testid="away-screen" className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-black/60 px-6 text-center" onClick={() => setAway(false)}>
              <div className="text-3xl">⏸️</div>
              <div className="mt-2 text-lg font-black">暫停中</div>
              <div className="mt-1 text-xs text-white/65">你剛剛切到別的地方，遊戲先停著等你</div>
              <button data-testid="resume-btn" className="mt-6 rounded-2xl bg-[#c9a35a] px-8 py-3 font-black text-[#20180e]" onClick={() => setAway(false)}>
                繼續玩
              </button>
            </div>
          )}

          {settings && (
            <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55" onClick={() => setSettings(false)}>
              <div data-testid="settings-panel" className="panel max-h-[92%] w-80 max-w-[92%] overflow-y-auto rounded-2xl p-5 short:p-4" onClick={(e) => e.stopPropagation()}>
                <div className="mb-3 flex items-center">
                  <div className="flex-1 text-lg font-black">設定</div>
                  <button data-testid="settings-close" className="h-9 w-9 rounded-full bg-white/10 text-lg" onClick={() => setSettings(false)} aria-label="關閉">
                    ✕
                  </button>
                </div>
                <div className="mb-1 flex text-xs text-white/60">
                  <span>🎵 音樂</span>
                  <span className="flex-1" />
                  <span>{Math.round(audio.music * 100)}%</span>
                </div>
                <input
                  data-testid="music-vol"
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(audio.music * 100)}
                  onChange={(e) => sound.setPrefs({ music: +e.target.value / 100 })}
                  className="mb-1 w-full accent-[#c9a35a]"
                />
                <div className="mb-1 mt-1 text-xs text-white/60">放哪首</div>
                <div className="mb-1 grid grid-cols-3 gap-1.5">
                  {MUSIC_MODES.map((o) => (
                    <button
                      key={o.v}
                      data-testid={`music-mode-${o.v}`}
                      className={`rounded-lg px-1 py-1.5 text-[11px] font-bold ${audio.mode === o.v ? 'bg-[#c9a35a] text-[#20180e]' : 'bg-white/10'}`}
                      onClick={() => sound.setPrefs({ mode: o.v })}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
                <div data-testid="music-now" className="mb-2 text-[11px] text-white/45">
                  {audio.mode === 'off' ? '音樂關掉了，音效照常' : audio.mode === 'auto' ? `自動照情況換，正在播：${TRACK_LABEL[hud.music]}` : `固定播：${TRACK_LABEL[audio.mode]}`}
                </div>
                <button
                  data-testid="mute-toggle"
                  className={`mb-3 w-full rounded-xl py-2 text-sm font-bold ${audio.muted ? 'bg-[#a8452f]' : 'bg-white/10'}`}
                  onClick={() => sound.setPrefs({ muted: !audio.muted })}
                >
                  {audio.muted ? '🔇 現在全部靜音（按一下恢復聲音）' : '🔊 全部靜音'}
                </button>
                <div className="mb-1 flex text-xs text-white/60">
                  <span>🔊 音效</span>
                  <span className="flex-1" />
                  <span>{Math.round(audio.sfx * 100)}%</span>
                </div>
                <input
                  data-testid="sfx-vol"
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(audio.sfx * 100)}
                  onChange={(e) => sound.setPrefs({ sfx: +e.target.value / 100 })}
                  className="mb-4 w-full accent-[#c9a35a]"
                />
                <div className="mb-1 flex text-xs text-white/60">
                  <span>🖐️ 轉鏡頭靈敏度</span>
                  <span className="flex-1" />
                  <span>{prefs.camSens.toFixed(1)} 倍</span>
                </div>
                <input
                  data-testid="cam-sens"
                  type="range"
                  min={4}
                  max={20}
                  value={Math.round(prefs.camSens * 10)}
                  onChange={(e) => prefStore.set({ camSens: +e.target.value / 10 })}
                  className="mb-4 w-full accent-[#c9a35a]"
                />
                <div className="mb-1 text-xs text-white/60">殭屍速度（主角速度不變）</div>
                <div className="flex gap-2">
                  {ZOMBIE_SPEEDS.map((o) => (
                    <button
                      key={o.v}
                      data-testid={`zspeed-${o.v}`}
                      className={`flex-1 rounded-xl py-2 text-xs font-bold ${prefs.zombieSpeed === o.v ? 'bg-[#c9a35a] text-[#20180e]' : 'bg-white/10'}`}
                      onClick={() => prefStore.set({ zombieSpeed: o.v })}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
                <div className="mb-4 mt-1 text-[11px] text-white/45">{ZOMBIE_SPEEDS.find((o) => o.v === prefs.zombieSpeed)?.hint}</div>
                <div className="mb-1 text-xs text-white/60">💡 提示建議</div>
                <button
                  data-testid="hints-toggle"
                  className={`w-full rounded-xl py-2 text-sm font-bold ${prefs.hints ? 'bg-[#c9a35a] text-[#20180e]' : 'bg-white/10'}`}
                  onClick={() => prefStore.set({ hints: !prefs.hints })}
                >
                  {prefs.hints ? '開著：卡關時會跳建議（按一下關掉）' : '關著：自己探索（按一下打開）'}
                </button>
                <div className="mb-4 mt-1 text-[11px] text-white/45">
                  {prefs.hints ? '右上會多一個 💡，按了就告訴你現在最該做什麼；遇到口渴、天黑、流血也會自動提醒。' : '想要提示時再打開，隨時可以關掉。'}
                </div>
                <div className="mb-1 text-xs text-white/60">畫質</div>
                <div className="flex gap-2">
                  {QUALITY_OPTIONS.map((q) => (
                    <button
                      key={q.id}
                      data-testid={`quality-${q.id}`}
                      className={`flex-1 rounded-xl py-2 text-xs font-bold ${quality === q.id ? 'bg-[#c9a35a] text-[#20180e]' : 'bg-white/10'}`}
                      onClick={() => qualityStore.set(q.id)}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
                <div data-testid="quality-hint" className="mt-1 text-[11px] text-white/45">
                  {QUALITY_OPTIONS.find((q) => q.id === quality)?.hint}
                  {qualityStore.isAuto() && '（自動選的，太卡會自己調低）'}
                  {engine.current && engine.current.lastFps > 0 && ` · 約 ${Math.round(engine.current.lastFps)} 格／秒`}
                </div>
                {document.fullscreenEnabled && (
                  <button
                    data-testid="fullscreen-btn"
                    className="mt-4 w-full rounded-xl bg-white/12 py-2.5 text-sm"
                    onClick={() => {
                      if (document.fullscreenElement) void document.exitFullscreen();
                      else void document.documentElement.requestFullscreen?.().catch(() => {});
                    }}
                  >
                    {isFull ? '↙️ 離開全螢幕' : '⛶ 全螢幕'}
                  </button>
                )}
                <button
                  data-testid="settings-help"
                  className="mt-4 w-full rounded-xl bg-white/12 py-2.5 text-sm"
                  onClick={() => {
                    setSettings(false);
                    setHelp(true);
                  }}
                >
                  ❓ 遊戲說明
                </button>
                {leaving ? (
                  <div data-testid="leave-confirm" className="mt-3 rounded-xl bg-white/8 p-3 text-xs">
                    要存檔嗎？
                    <div className="mt-1 text-white/55">
                      {(engine.current?.savedAgo ?? -1) >= 0 ? `上次自動存檔是 ${engine.current!.savedAgo} 秒前。` : ''}
                    </div>
                    <div className="mt-2 flex flex-col gap-2">
                      <button
                        data-testid="leave-save"
                        className="rounded-lg bg-[#c9a35a] py-2 font-black text-[#20180e]"
                        onClick={() => {
                          if (engine.current?.save()) setToast((n) => n + 1);
                          backToTitle(true);
                        }}
                      >
                        💾 存檔後離開
                      </button>
                      <button data-testid="leave-nosave" className="rounded-lg bg-[#a8452f] py-2 font-bold" onClick={() => backToTitle(false)}>
                        不存檔離開（回到上次自動存檔）
                      </button>
                      <button className="rounded-lg bg-white/15 py-2" onClick={() => setLeaving(false)}>
                        取消，繼續玩
                      </button>
                    </div>
                  </div>
                ) : (
                  <button data-testid="leave-btn" className="mt-3 w-full rounded-xl bg-white/12 py-2.5 text-sm" onClick={() => setLeaving(true)}>
                    🚪 離開遊戲
                  </button>
                )}
                {confirmRestart ? (
                  <div className="mt-3 rounded-xl bg-[#a8452f]/30 p-3 text-xs">
                    確定要從第 1 天重新開始？目前進度會消失。
                    <div className="mt-2 flex gap-2">
                      <button
                        className="flex-1 rounded-lg bg-[#a8452f] py-2 font-bold"
                        onClick={() => {
                          setConfirmRestart(false);
                          setSettings(false);
                          clearSave();
                          engine.current?.start(null);
                        }}
                      >
                        重新開始
                      </button>
                      <button className="flex-1 rounded-lg bg-white/15 py-2" onClick={() => setConfirmRestart(false)}>
                        取消
                      </button>
                    </div>
                  </div>
                ) : (
                  <button className="mt-3 w-full rounded-xl bg-white/8 py-2.5 text-sm text-[#ffb9a8]" onClick={() => setConfirmRestart(true)}>
                    重新開始
                  </button>
                )}
                <div className="mt-4 text-center text-[11px] text-white/45">版本 {APP_VERSION}（{buildId}）· 人物與殭屍模型：Quaternius（CC0）</div>
              </div>
            </div>
          )}
        </>
      )}
      {help && <HelpPanel touch={isTouch} onClose={() => setHelp(false)} />}
    </div>
  );
}
