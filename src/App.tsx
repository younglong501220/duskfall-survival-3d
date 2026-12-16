import { useEffect, useRef, useState } from 'react';
import { loadAll } from './game/assets';
import { Engine, type HudState } from './game/engine';
import { QUALITY_OPTIONS, qualityStore, type Quality } from './game/quality';
import { clearSave, readSave, type SaveData } from './game/save';
import { clockText } from './game/daynight';
import { UpdateBanner, buildId } from './ui/UpdateBanner';
import { Joystick } from './ui/Joystick';

const isTouch = (() => {
  try {
    return window.matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
})();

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
  const [confirmRestart, setConfirmRestart] = useState(false);
  const [quality, setQuality] = useState<Quality>(qualityStore.get());
  const [hint, setHint] = useState(true);

  useEffect(() => {
    let eng: Engine | null = null;
    let cancelled = false;
    loadAll((d, t) => setProgress(d / t))
      .then(() => {
        if (cancelled || !host.current) return;
        eng = new Engine(host.current);
        eng.onHud = setHud;
        eng.onSaved = () => setToast((n) => n + 1);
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
    if (!hint || mode !== 'play') return;
    const t = window.setTimeout(() => setHint(false), 12000);
    return () => window.clearTimeout(t);
  }, [hint, mode]);

  const startGame = (fresh: boolean) => {
    const eng = engine.current;
    if (!eng) return;
    if (fresh) clearSave();
    eng.start(fresh ? null : readSave());
    setConfirmNew(false);
    setMode('play');
    setHint(true);
  };

  const backToTitle = () => {
    engine.current?.stop();
    setSettings(false);
    setSave(readSave());
    setMode('title');
  };

  return (
    <div className="relative h-full w-full overflow-hidden">
      <div ref={host} className="absolute inset-0" />
      <UpdateBanner />

      {mode === 'title' && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-gradient-to-b from-black/70 via-black/30 to-black/80 px-6 text-center">
          <div className="text-[13px] tracking-[0.4em] text-[#c9b48a]">DUSKFALL 3D</div>
          <h1 className="mt-2 text-5xl font-black tracking-wider text-[#f1e6cc] drop-shadow-[0_4px_12px_rgba(0,0,0,0.8)] max-sm:text-4xl">暮色餘生</h1>
          <p className="mt-3 max-w-md text-sm text-[#d8cfbd]/90">小鎮在中間，松林荒野圍在外圈。白天搜刮、晚上守住屋子，撐過殭屍出沒的每一夜。</p>
          {error ? (
            <p className="mt-8 text-[#ff9a8a]">{error}</p>
          ) : !ready ? (
            <div className="mt-10 w-64">
              <div className="h-2 overflow-hidden rounded-full bg-white/15">
                <div className="h-full rounded-full bg-[#c9a35a] transition-all" style={{ width: `${Math.round(progress * 100)}%` }} />
              </div>
              <div className="mt-2 text-xs text-white/60">載入中 {Math.round(progress * 100)}%</div>
            </div>
          ) : confirmNew ? (
            <div className="panel mt-10 w-72 rounded-2xl p-5">
              <p className="text-sm">開新遊戲會蓋掉目前的存檔（第 {save?.day} 天），確定嗎？</p>
              <div className="mt-4 flex gap-3">
                <button data-testid="confirm-new" className="flex-1 rounded-xl bg-[#a8452f] py-2.5 font-bold" onClick={() => startGame(true)}>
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
                onClick={() => (save ? setConfirmNew(true) : startGame(true))}
              >
                新遊戲
              </button>
            </div>
          )}
          <div className="absolute bottom-4 text-[11px] text-white/45">第一階段試玩版：地圖、角色、操作、晝夜、存檔 · 版本 {buildId}</div>
        </div>
      )}

      {mode === 'play' && hud && (
        <>
          <div className="panel pointer-events-none absolute left-3 top-3 z-20 rounded-2xl px-4 py-2.5" style={{ marginTop: 'env(safe-area-inset-top)' }}>
            <div className="flex items-baseline gap-2">
              <span className="text-lg font-black">第 {hud.day} 天</span>
              <span className="font-mono text-base">{hud.clock}</span>
              <span className="text-sm">
                {PHASE_ICON[hud.phaseId]} {hud.phase}
              </span>
            </div>
            <div data-testid="place" className="mt-0.5 text-xs text-[#d8cfbd]/85">
              📍 {hud.place}
            </div>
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
            <div key={toast} className="toast panel pointer-events-none absolute left-1/2 top-16 z-20 -translate-x-1/2 rounded-full px-4 py-1.5 text-xs">
              💾 已自動存檔
            </div>
          )}

          {isTouch && <Joystick onMove={(x, y) => engine.current && (engine.current.joy = { x, y })} />}

          {hud.door && (
            <button
              data-testid="door-btn"
              className="absolute bottom-8 right-6 z-20 h-20 w-20 rounded-full border-2 border-[#f1e6cc]/70 bg-[#7a5432]/85 text-base font-black shadow-xl"
              style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
              onClick={() => engine.current?.interact()}
            >
              🚪
              <div className="text-sm">{hud.door.label}</div>
              {!isTouch && <div className="text-[10px] opacity-70">F 鍵</div>}
            </button>
          )}

          {hint && (
            <div className="panel pointer-events-none absolute bottom-6 left-1/2 z-10 max-w-[92%] -translate-x-1/2 rounded-2xl px-4 py-2 text-center text-xs leading-relaxed max-sm:bottom-auto max-sm:top-24">
              {isTouch ? '左下按住拖動移動，推到底會跑 · 右邊拖曳轉視角 · 兩指縮放 · 靠近門會出現開門鈕' : 'WASD 移動 · Shift 跑 · Q/E 或滑鼠拖曳轉視角 · 滾輪縮放 · 靠近門按 F 開關'}
            </div>
          )}

          {settings && (
            <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55" onClick={() => setSettings(false)}>
              <div className="panel w-80 max-w-[92%] rounded-2xl p-5" onClick={(e) => e.stopPropagation()}>
                <div className="mb-3 text-lg font-black">設定</div>
                <div className="mb-1 text-xs text-white/60">畫質</div>
                <div className="flex gap-2">
                  {QUALITY_OPTIONS.map((q) => (
                    <button
                      key={q.id}
                      className={`flex-1 rounded-xl py-2 text-xs font-bold ${quality === q.id ? 'bg-[#c9a35a] text-[#20180e]' : 'bg-white/10'}`}
                      onClick={() => qualityStore.set(q.id)}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
                <button
                  className="mt-4 w-full rounded-xl bg-white/12 py-2.5 text-sm"
                  onClick={() => {
                    if (engine.current?.save()) setToast((n) => n + 1);
                    backToTitle();
                  }}
                >
                  存檔並回到標題
                </button>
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
                <div className="mt-4 text-center text-[11px] text-white/45">版本 {buildId} · 人物與殭屍模型：Quaternius（CC0）</div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
